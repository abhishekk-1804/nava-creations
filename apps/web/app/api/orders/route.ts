import { NextRequest, NextResponse } from 'next/server';
import { OrderService, TooManyActiveHoldsError } from '@/lib/order-service';
import { MemoryRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';
import { ValidationError, NotFoundError } from '@nava/shared';
import { assertProductionSecrets } from '@/lib/env-validator';
import { verifyCustomerSession } from '@/lib/customer-auth';
import {
  attachCheckoutSessionCookie,
  attachScopedOrderViewCookies,
  buildCheckoutSessionActorKey,
  getOrMintCheckoutSessionId,
} from '@/lib/order-access';
import { SettingsService } from '@/lib/settings-service';

const orderRateLimiter = new MemoryRateLimiter();

export async function POST(request: NextRequest) {
  try {
    // SECURITY: Ensure production environment secrets are strictly configured before order operations
    assertProductionSecrets();

    const settings = await SettingsService.getSettings();
    if (settings.storeStatus === 'PAUSED') {
      return NextResponse.json(
        {
          error: 'STORE_PAUSED',
          message: settings.storePausedMessage,
          storeResumeDate: settings.storeResumeDate,
        },
        { status: 503 }
      );
    }

    // Generous IP burst ceiling for shared Indian Wi-Fi / carrier NAT while session-first hold limits protect inventory
    const clientIp = resolveClientIp(request).clientIp;
    const rateCheck = orderRateLimiter.check(`order-create:${clientIp}`, 120, 15 * 60 * 1000);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: 'Rate limit exceeded',
          message: 'Too many order attempts. Please wait a few minutes before trying again.',
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateCheck.resetInSeconds) },
        }
      );
    }

    const body = await request.json();
    const customerSession = await verifyCustomerSession(request);
    const { sid: checkoutSid } = getOrMintCheckoutSessionId(request);
    const idempotencyKey =
      request.headers.get('idempotency-key') ||
      request.headers.get('x-idempotency-key') ||
      body.idempotencyKey;

    const order = await OrderService.createOrder({
      items: body.items,
      customer: body.customer,
      shippingAddress: body.shippingAddress,
      paymentMethod: body.paymentMethod || 'UPI_MERCHANT_QR',
      customerNotes: body.customerNotes,
      couponCode: body.couponCode,
      userId: customerSession?.userId,
      checkoutSessionKey: buildCheckoutSessionActorKey(checkoutSid),
      channel: body.channel || 'WEB',
      idempotencyKey: idempotencyKey || undefined,
      walletDeductionPaise: typeof body.walletDeductionPaise === 'number' ? body.walletDeductionPaise : undefined,
      giftWrap: Boolean(body.giftWrap),
      giftMessage: typeof body.giftMessage === 'string' ? body.giftMessage : undefined,
      hidePriceOnPackingSlip: Boolean(body.hidePriceOnPackingSlip),
      companyName: typeof body.companyName === 'string' ? body.companyName : undefined,
      gstin: typeof body.gstin === 'string' ? body.gstin : undefined,
      firstTouchUtm: body.firstTouchUtm,
      lastTouchUtm: body.lastTouchUtm,
    });

    // SECURITY (DPDP Act 2023 & Token Leakage Defense):
    // Never disclose raw authorization tokens in response payload.
    // Issue short-TTL (1 hour) HttpOnly, Secure, SameSite=Lax cookies strictly scoped to this order.
    const { guestAccessToken: rawCapabilityToken, ...sanitizedOrder } = order;

    const response = NextResponse.json(
      {
        success: true,
        order: sanitizedOrder,
        message: 'Order created successfully.',
      },
      { status: 201 }
    );

    attachCheckoutSessionCookie(response, checkoutSid, request);
    if (rawCapabilityToken) {
      attachScopedOrderViewCookies(response, order.orderNumber, 3600, rawCapabilityToken, 'FULL', request);
    }

    return response;
  } catch (err: unknown) {
    if (err instanceof TooManyActiveHoldsError) {
      return NextResponse.json(
        { error: 'TOO_MANY_ACTIVE_HOLDS', message: err.message },
        { status: 429, headers: { 'Retry-After': String(err.retryAfterSeconds) } }
      );
    }
    if (err instanceof ValidationError) {
      return NextResponse.json(
        { error: 'Validation failed', message: err.message },
        { status: 422 }
      );
    }
    if (err instanceof NotFoundError) {
      return NextResponse.json(
        { error: 'Item not found', message: err.message },
        { status: 404 }
      );
    }
    const message = err instanceof Error ? err.message : 'Failed to process order';
    return NextResponse.json(
      { error: 'Order processing failed', message },
      { status: 400 }
    );
  }
}
