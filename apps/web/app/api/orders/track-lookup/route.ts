import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { OrderService, type OrderDto } from '@/lib/order-service';
import { NotificationService } from '@/lib/notification-service';
import { hashOtpCode, issueHashedOtp, verifyHashedOtp } from '@/lib/otp-service';
import {
  attachScopedOrderViewCookies,
  authorizeOrderApiRequest,
  issueDbGuestOrderCapability,
} from '@/lib/order-access';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';
import { compareIndianPhones, normalizeIndianPhone } from '@/lib/format-utils';

function buildRedactedTrackOrder(
  order: OrderDto,
  rawNotifications: Awaited<ReturnType<typeof NotificationService.getOrderNotificationLogs>>
) {
  let currentStage = 0;
  if (order.status === 'DELIVERED') {
    currentStage = 5;
  } else if (order.status === 'SHIPPED' || order.status === 'OUT_FOR_DELIVERY') {
    currentStage = 4;
  } else if (order.status === 'PROCESSING') {
    currentStage = 2;
  } else if (order.status === 'PAYMENT_CONFIRMED' || order.payment?.status === 'VERIFIED') {
    currentStage = 1;
  }

  const courierAwb = order.courierAwb || order.payment?.courierAwb || null;
  const courierName = order.courierName || (courierAwb ? 'BlueDart Express' : null);
  const trackingUrl =
    order.trackingUrl ||
    (courierAwb ? `https://www.bluedart.com/tracking?awb=${encodeURIComponent(courierAwb)}` : null);
  const totalFormatted = `₹${((order.totalPaise || 0) / 100).toLocaleString('en-IN')}`;

  // Strip phone/email/recipient/whatsapp URLs so zero PII leaks through tracking notifications
  const notifications = rawNotifications.map((n) => ({
    channel: n.channel,
    eventType: n.eventType,
    status: n.status,
    sentAt:
      n.sentAt && typeof n.sentAt === 'object' && 'toISOString' in n.sentAt
        ? (n.sentAt as Date).toISOString()
        : n.sentAt || null,
  }));

  return {
    orderNumber: order.orderNumber,
    status: order.status,
    paymentState: order.paymentState || null,
    totalPaise: order.totalPaise,
    totalFormatted,
    paymentMethod: order.paymentMethod,
    createdAt: order.createdAt instanceof Date ? order.createdAt.toISOString() : order.createdAt,
    items: (order.items || []).map((item) => ({
      title: item.title,
      sku: item.sku,
      quantity: item.quantity,
    })),
    // Strict anti-PII boundary: city & state only (never addressLine1, addressLine2, postalCode, phone, email, claimedUtr, or verifiedTransactionId)
    destinationSummary: {
      city: order.shippingAddress?.city || '',
      stateName: order.shippingAddress?.stateName || '',
    },
    payment: order.payment
      ? {
          status: order.payment.status,
          courierAwb,
        }
      : null,
    currentStage,
    courierName,
    trackingNumber: courierAwb,
    trackingUrl,
    notifications,
  };
}

function identifierMatchesOrder(order: OrderDto, identifier: string): boolean {
  const clean = identifier.trim();
  if (!clean) return false;
  const orderPhone = order.shippingAddress?.phone || order.billingAddress?.phone || '';
  const orderEmail = (order.shippingAddress?.email || order.billingAddress?.email || '').trim().toLowerCase();
  if (clean.includes('@')) {
    return Boolean(orderEmail && clean.toLowerCase() === orderEmail);
  }
  return Boolean(orderPhone && compareIndianPhones(clean, orderPhone));
}

export async function GET(request: NextRequest) {
  const orderNumber = (request.nextUrl.searchParams.get('orderNumber') || '').trim().toUpperCase();
  if (!orderNumber) {
    return NextResponse.json({ error: 'Unauthorized', message: 'Authentication required.' }, { status: 401 });
  }

  const order = await OrderService.getOrder(orderNumber);
  if (!order) {
    return NextResponse.json({ error: 'Unauthorized', message: 'Authentication required.' }, { status: 401 });
  }

  const access = await authorizeOrderApiRequest(request, order, {
    requiredScope: 'TRACK_READ',
    isMutation: false,
  });
  if (!access.authorized) {
    return NextResponse.json(
      { error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized', message: 'Verification required.' },
      { status: access.statusCode }
    );
  }

  const logs = await NotificationService.getOrderNotificationLogs(order.orderNumber);
  const redacted = buildRedactedTrackOrder(order, logs);
  return NextResponse.json(
    { success: true, order: redacted, notifications: redacted.notifications },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request: NextRequest) {
  try {
    const clientIp = resolveClientIp(request).clientIp;
    const ipLimit = await authRateLimiter.checkDistributed(`track-lookup-ip:${clientIp}`, 25, 900);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded', message: 'Too many tracking requests. Please wait a few minutes.' },
        { status: 429, headers: { 'Retry-After': String(ipLimit.resetInSeconds) } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const orderNumber = String(body.orderNumber || '').trim().toUpperCase();
    const identifier = String(body.identifier || body.contact || '').trim();
    const rawCode = String(body.otp || body.code || '').trim();
    const action = body.action === 'send' ? 'send' : body.action === 'verify' || rawCode ? 'verify' : 'require_otp';

    if (!orderNumber || !identifier) {
      return NextResponse.json(
        { error: 'Bad Request', message: 'Order Number and mobile number or email are required.' },
        { status: 400 }
      );
    }

    if (action === 'require_otp') {
      return NextResponse.json(
        { error: 'OTP_REQUIRED', message: 'A 6-digit verification code (OTP) is required to view tracking status.' },
        { status: 401 }
      );
    }

    const order = await OrderService.getOrder(orderNumber);
    const identifierKey = `${orderNumber}:${identifier.toLowerCase()}`;
    const normalizedContact = identifier.includes('@')
      ? identifier.toLowerCase()
      : normalizeIndianPhone(identifier) || identifier.toLowerCase();

    if (action === 'send') {
      const orderSendKey = `track-otp-send:order:${orderNumber.toLowerCase()}`;
      const contactSendKey = `track-otp-send:contact:${normalizedContact}`;
      const [orderSendLimit, contactSendLimit] = await Promise.all([
        authRateLimiter.checkDistributed(orderSendKey, 5, 900),
        authRateLimiter.checkDistributed(contactSendKey, 5, 900),
      ]);

      if (!orderSendLimit.allowed || !contactSendLimit.allowed) {
        return NextResponse.json(
          { error: 'Rate limit exceeded', message: 'Too many code requests. Please wait a few minutes.' },
          { status: 429, headers: { 'Retry-After': String(Math.max(orderSendLimit.resetInSeconds, contactSendLimit.resetInSeconds)) } }
        );
      }

      await Promise.all([
        authRateLimiter.recordFailure(orderSendKey, 900),
        authRateLimiter.recordFailure(contactSendKey, 900),
      ]);

      if (order && identifierMatchesOrder(order, identifier)) {
        const issued = await issueHashedOtp({
          identifier: identifierKey,
          purpose: 'ORDER_TRACK',
          orderId: order.id,
          orderNumber: order.orderNumber,
          fallbackEmail: order.shippingAddress?.email || order.billingAddress?.email || null,
          ipAddress: clientIp,
        });
        if (issued.rateLimited) {
          return NextResponse.json(
            { error: 'Rate limit exceeded', message: 'Too many code requests. Please wait a few minutes.' },
            { status: 429, headers: { 'Retry-After': '900' } }
          );
        }
      } else {
        // Uniform work/timing parity to prevent order existence enumeration
        hashOtpCode(identifierKey, 'ORDER_TRACK', '000000');
        await prisma.otpVerification
          .count({ where: { identifier: identifierKey.toLowerCase(), purpose: 'ORDER_TRACK' } })
          .catch(() => 0);
      }

      return NextResponse.json(
        {
          success: true,
          otpSent: true,
          message: 'If the order number and contact match our records, a 6-digit verification code has been sent.',
        },
        { status: 200 }
      );
    }

    // Step 2: Verify 6-digit ORDER_TRACK OTP
    if (!/^\d{6}$/.test(rawCode) || !order || !identifierMatchesOrder(order, identifier)) {
      await authRateLimiter.recordFailure(`track-lookup-ip:${clientIp}`, 900);
      hashOtpCode(identifierKey, 'ORDER_TRACK', '000000');
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Invalid or expired verification code.' },
        { status: 401 }
      );
    }

    const verification = await verifyHashedOtp({
      identifier: identifierKey,
      purpose: 'ORDER_TRACK',
      orderId: order.id,
      code: rawCode,
    });

    if (!verification.valid) {
      await authRateLimiter.recordFailure(`track-lookup-ip:${clientIp}`, 900);
      const status = verification.reason === 'rate_limited' ? 429 : 401;
      const message =
        verification.reason === 'rate_limited'
          ? 'Too many failed attempts. Please request a new verification code.'
          : 'Invalid or expired verification code.';
      return NextResponse.json(
        { error: verification.reason === 'rate_limited' ? 'Rate limit exceeded' : 'Unauthorized', message },
        { status, headers: status === 429 ? { 'Retry-After': '900' } : undefined }
      );
    }

    const [{ rawToken }, logs] = await Promise.all([
      issueDbGuestOrderCapability({
        orderId: order.id,
        scope: 'TRACK_READ',
        ttlSeconds: 1800,
      }),
      NotificationService.getOrderNotificationLogs(order.orderNumber),
    ]);

    const redactedOrder = buildRedactedTrackOrder(order, logs);
    const response = NextResponse.json(
      {
        success: true,
        order: redactedOrder,
        notifications: redactedOrder.notifications,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );

    attachScopedOrderViewCookies(response, order.orderNumber, 1800, rawToken, 'TRACK_READ', request);
    return response;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Lookup failed.';
    return NextResponse.json({ error: 'Internal Server Error', message }, { status: 500 });
  }
}
