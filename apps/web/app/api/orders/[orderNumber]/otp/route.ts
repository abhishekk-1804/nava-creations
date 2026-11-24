import { NextRequest, NextResponse } from 'next/server';
import { OrderService } from '@/lib/order-service';
import { issueHashedOtp, verifyHashedOtp } from '@/lib/otp-service';
import { attachScopedOrderViewCookies } from '@/lib/order-access';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';
import { compareIndianPhones } from '@/lib/format-utils';

function getOrderContactTargets(order: {
  shippingAddress: { phone?: string; email?: string | null };
  billingAddress: { phone?: string; email?: string | null };
}) {
  const phone = (order.shippingAddress?.phone || order.billingAddress?.phone || '').trim();
  const email = (order.shippingAddress?.email || order.billingAddress?.email || '').trim().toLowerCase();
  return { phone, email };
}

function contactMatchesOrder(
  contact: string,
  order: {
    shippingAddress: { phone?: string; email?: string | null };
    billingAddress: { phone?: string; email?: string | null };
  }
): boolean {
  const clean = contact.trim();
  if (!clean) return false;
  const { phone, email } = getOrderContactTargets(order);
  if (clean.includes('@')) {
    return Boolean(email && clean.toLowerCase() === email);
  }
  return Boolean(phone && compareIndianPhones(clean, phone));
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const { orderNumber } = await params;
    const cleanOrderNumber = (orderNumber || '').trim();
    const clientIp = resolveClientIp(request).clientIp;

    const rateCheck = await authRateLimiter.checkDistributed(`order-otp:${clientIp}`, 12, 900);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: 'Too many verification attempts. Please wait a few minutes.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const action = body.action === 'verify' ? 'verify' : 'send';
    const contact = String(body.contact || body.email || body.phone || '').trim();
    const code = String(body.otp || body.code || '').trim();

    if (!cleanOrderNumber || !contact) {
      return NextResponse.json(
        { error: 'Order number and verification email or phone are required.' },
        { status: 400 }
      );
    }

    const order = await OrderService.getOrder(cleanOrderNumber);
    const identifierKey = `${cleanOrderNumber}:${contact.toLowerCase()}`;

    if (action === 'send') {
      // Uniform anti-enumeration response even if order does not exist or contact mismatches
      if (order && contactMatchesOrder(contact, order)) {
        const issued = await issueHashedOtp({
          identifier: identifierKey,
          purpose: 'ORDER_ACCESS',
          orderId: order.id,
          ipAddress: clientIp,
        });
        if (issued.rateLimited) {
          return NextResponse.json(
            { error: 'Too many code requests. Please wait a few minutes.' },
            { status: 429 }
          );
        }
      }

      return NextResponse.json({
        success: true,
        message: 'If the order number and contact match our records, a 6-digit verification code has been sent.',
      });
    }

    // Verify OTP
    if (!order || !contactMatchesOrder(contact, order)) {
      await authRateLimiter.recordFailure(`order-otp:${clientIp}`, 900);
      return NextResponse.json(
        { error: 'Invalid or expired verification code.' },
        { status: 401 }
      );
    }

    const verification = await verifyHashedOtp({
      identifier: identifierKey,
      purpose: 'ORDER_ACCESS',
      orderId: order.id,
      code,
    });

    if (!verification.valid) {
      await authRateLimiter.recordFailure(`order-otp:${clientIp}`, 900);
      const status = verification.reason === 'rate_limited' ? 429 : 401;
      const msg =
        verification.reason === 'rate_limited'
          ? 'Too many failed attempts. Please request a new verification code.'
          : 'Invalid or expired verification code.';
      return NextResponse.json({ error: msg }, { status });
    }

    const response = NextResponse.json({
      success: true,
      message: 'Order access verified.',
    });
    attachScopedOrderViewCookies(response, order.orderNumber, 1800);
    return response;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Verification failed';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
