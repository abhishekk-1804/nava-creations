import { describe, it, expect } from 'vitest';
import {
  assertServerAuthoritativeOrderInput,
  buildGatewayWebhookIdempotencyKey,
  constantTimeHexEqual,
  isGuestCapabilityActive,
  reconcileGatewayPaidEvent,
  verifyGatewayWebhookContract,
  verifyWebhookTimestamp,
} from '../src/payment/gateway-contract.js';

describe('Payment Gateway Contract & Capability Helpers', () => {
  it('enforces server-authoritative positive integer paise INR order creation', () => {
    expect(() =>
      assertServerAuthoritativeOrderInput({
        orderNumber: 'NAV-261214-0001',
        amountPaise: 349900,
        currency: 'INR',
        idempotencyKey: 'gw_order_nav_261214_0001',
      })
    ).not.toThrow();

    expect(() =>
      assertServerAuthoritativeOrderInput({
        orderNumber: 'NAV-261214-0001',
        amountPaise: 3499.5,
        currency: 'INR',
        idempotencyKey: 'gw_order_nav_261214_0001',
      })
    ).toThrow(/positive integer/i);

    expect(() =>
      assertServerAuthoritativeOrderInput({
        orderNumber: 'NAV-261214-0001',
        amountPaise: 0,
        currency: 'INR',
        idempotencyKey: 'gw_order_nav_261214_0001',
      })
    ).toThrow(/positive integer/i);
  });

  it('rejects empty body, stale replay timestamps, and mismatched webhook HMAC signatures', () => {
    const now = 1_765_000_000;
    expect(verifyWebhookTimestamp(now - 60, now, 300)).toBe(true);
    expect(verifyWebhookTimestamp(now - 900, now, 300)).toBe(false);

    expect(
      verifyGatewayWebhookContract({
        rawBody: '',
        signatureHex: 'abcd',
        computedHmacHex: 'abcd',
        timestampEpochSeconds: now,
        nowEpochSeconds: now,
      })
    ).toEqual({ valid: false, reason: 'EMPTY_RAW_BODY' });

    expect(
      verifyGatewayWebhookContract({
        rawBody: '{"event":"payment.captured"}',
        signatureHex: 'deadbeef',
        computedHmacHex: 'deadbeef',
        timestampEpochSeconds: now - 400,
        nowEpochSeconds: now,
        maxSkewSeconds: 300,
      })
    ).toEqual({ valid: false, reason: 'STALE_TIMESTAMP' });

    expect(
      verifyGatewayWebhookContract({
        rawBody: '{"event":"payment.captured"}',
        signatureHex: 'aaaaaaaaaaaaaaaa',
        computedHmacHex: 'aaaaaaaaaaaaaaab',
        timestampEpochSeconds: now - 10,
        nowEpochSeconds: now,
      })
    ).toEqual({ valid: false, reason: 'INVALID_SIGNATURE' });

    expect(
      verifyGatewayWebhookContract({
        rawBody: '{"event":"payment.captured"}',
        signatureHex: '0123456789ABCDEF',
        computedHmacHex: '0123456789abcdef',
        timestampEpochSeconds: now - 10,
        nowEpochSeconds: now,
      })
    ).toEqual({ valid: true });

    expect(constantTimeHexEqual('zz', 'zz')).toBe(false);
  });

  it('reconciles exact order number, INR currency, and integer paise before confirming payment', () => {
    const key = buildGatewayWebhookIdempotencyKey('RAZORPAY', 'evt_123');
    expect(key).toBe('GW:RAZORPAY:evt_123');

    const baseEvent = {
      provider: 'RAZORPAY' as const,
      eventId: 'evt_123',
      providerOrderId: 'order_rzp_1',
      providerPaymentId: 'pay_rzp_1',
      orderNumber: 'NAV-261214-0001',
      amountPaise: 349900,
      currency: 'INR',
      status: 'CAPTURED' as const,
      occurredAtIso: new Date().toISOString(),
    };

    expect(
      reconcileGatewayPaidEvent({ orderNumber: 'NAV-261214-0001', amountPaise: 349900, currency: 'INR' }, baseEvent)
    ).toEqual({ ok: true });

    expect(
      reconcileGatewayPaidEvent(
        { orderNumber: 'NAV-261214-0001', amountPaise: 349900, currency: 'INR' },
        { ...baseEvent, amountPaise: 100 }
      )
    ).toEqual({ ok: false, reason: 'AMOUNT_MISMATCH' });

    expect(
      reconcileGatewayPaidEvent(
        { orderNumber: 'NAV-OTHER', amountPaise: 349900, currency: 'INR' },
        baseEvent
      )
    ).toEqual({ ok: false, reason: 'ORDER_MISMATCH' });
  });

  it('evaluates guest capability expiry and revocation accurately', () => {
    const now = 1_765_000_000_000;
    expect(isGuestCapabilityActive({ expiresAt: new Date(now + 60_000), revokedAt: null }, now)).toBe(true);
    expect(isGuestCapabilityActive({ expiresAt: new Date(now - 1000), revokedAt: null }, now)).toBe(false);
    expect(
      isGuestCapabilityActive({ expiresAt: new Date(now + 60_000), revokedAt: new Date(now - 500) }, now)
    ).toBe(false);
    expect(isGuestCapabilityActive(null, now)).toBe(false);
  });
});
