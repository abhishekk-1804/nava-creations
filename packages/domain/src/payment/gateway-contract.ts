/**
 * NAVA CREATIONS — Future Payment Gateway Readiness Contract
 *
 * Typed provider abstraction WITHOUT activating or faking any live gateway
 * (Razorpay / Cashfree / PhonePe PG) in the current Direct-UPI release.
 *
 * Mandatory invariants enforced by contract and helpers:
 * 1. Provider order creation uses server-authoritative integer paise and INR only.
 * 2. Webhook verification operates on the exact raw HTTP body bytes/string + HMAC.
 * 3. Timestamp skew window rejects stale/replayed webhook payloads.
 * 4. Every webhook event carries an idempotency key for duplicate-delivery safety.
 * 5. Exact orderNumber, currency, and integer-paise amount reconciliation precede PAID transition.
 * 6. Browser redirects / frontend callbacks NEVER confirm payment.
 */

export type GatewayProviderName = 'RAZORPAY' | 'CASHFREE' | 'PHONEPE_PG' | 'MANUAL_UPI';

export type GuestCapabilityScope = 'FULL' | 'TRACK_READ';

export interface GuestCapabilityRecordLike {
  expiresAt: Date | string;
  revokedAt?: Date | string | null;
}

export function isGuestCapabilityActive(
  record: GuestCapabilityRecordLike | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!record) return false;
  if (record.revokedAt) return false;
  const expiresMs =
    record.expiresAt instanceof Date ? record.expiresAt.getTime() : new Date(record.expiresAt).getTime();
  if (!Number.isFinite(expiresMs)) return false;
  return expiresMs > nowMs;
}

export interface CreateGatewayOrderInput {
  orderNumber: string;
  amountPaise: number;
  currency: 'INR';
  idempotencyKey: string;
  customerRef?: string;
}

export interface CreateGatewayOrderResult {
  provider: GatewayProviderName;
  providerOrderId: string;
  amountPaise: number;
  currency: 'INR';
  idempotencyKey: string;
  createdAtIso: string;
}

export interface GatewayWebhookVerificationInput {
  rawBody: string;
  signatureHex: string;
  computedHmacHex: string;
  timestampEpochSeconds: number;
  nowEpochSeconds?: number;
  maxSkewSeconds?: number;
}

export interface ParsedGatewayWebhookEvent {
  provider: GatewayProviderName;
  eventId: string;
  providerOrderId: string;
  providerPaymentId: string;
  orderNumber: string;
  amountPaise: number;
  currency: string;
  status: 'CAPTURED' | 'FAILED' | 'REFUNDED';
  occurredAtIso: string;
}

export interface GatewayReconciliationExpectation {
  orderNumber: string;
  amountPaise: number;
  currency: 'INR';
}

export type GatewayReconciliationReason =
  | 'NON_INTEGER_AMOUNT'
  | 'AMOUNT_MISMATCH'
  | 'CURRENCY_MISMATCH'
  | 'ORDER_MISMATCH'
  | 'STATUS_NOT_CAPTURED';

export interface GatewayReconciliationResult {
  ok: boolean;
  reason?: GatewayReconciliationReason;
}

export interface PaymentGatewayProvider {
  readonly provider: GatewayProviderName;
  /** Security contract: frontend redirects / client callbacks MUST NEVER confirm payment. */
  readonly trustFrontendRedirect: false;
  createProviderOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderResult>;
  verifyWebhookSignature(rawBody: string, signature: string, timestampEpochSeconds: number): boolean;
  parseWebhookEvent(rawBody: string): ParsedGatewayWebhookEvent;
}

export function assertServerAuthoritativeOrderInput(input: CreateGatewayOrderInput): void {
  if (!input.orderNumber || !input.orderNumber.trim()) {
    throw new Error('Gateway order creation requires a canonical server orderNumber.');
  }
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('Gateway order amount must be a positive integer in paise.');
  }
  if (input.currency !== 'INR') {
    throw new Error('Gateway order currency must be INR.');
  }
  if (!input.idempotencyKey || input.idempotencyKey.trim().length < 8) {
    throw new Error('Gateway order creation requires an explicit idempotency key.');
  }
}

export function verifyWebhookTimestamp(
  timestampEpochSeconds: number,
  nowEpochSeconds: number = Math.floor(Date.now() / 1000),
  maxSkewSeconds: number = 300
): boolean {
  if (!Number.isFinite(timestampEpochSeconds) || !Number.isFinite(nowEpochSeconds) || maxSkewSeconds <= 0) {
    return false;
  }
  return Math.abs(nowEpochSeconds - timestampEpochSeconds) <= maxSkewSeconds;
}

/**
 * Constant-time hex string equality usable in both Node and pure domain tests.
 */
export function constantTimeHexEqual(aHex: string, bHex: string): boolean {
  const normA = (aHex || '').trim().toLowerCase();
  const normB = (bHex || '').trim().toLowerCase();
  if (!normA || !normB || normA.length !== normB.length || !/^[0-9a-f]+$/.test(normA) || !/^[0-9a-f]+$/.test(normB)) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < normA.length; i += 1) {
    diff |= normA.charCodeAt(i) ^ normB.charCodeAt(i);
  }
  return diff === 0;
}

export function verifyGatewayWebhookContract(input: GatewayWebhookVerificationInput): {
  valid: boolean;
  reason?: 'EMPTY_RAW_BODY' | 'STALE_TIMESTAMP' | 'INVALID_SIGNATURE';
} {
  if (!input.rawBody || input.rawBody.length === 0) {
    return { valid: false, reason: 'EMPTY_RAW_BODY' };
  }
  if (
    !verifyWebhookTimestamp(
      input.timestampEpochSeconds,
      input.nowEpochSeconds ?? Math.floor(Date.now() / 1000),
      input.maxSkewSeconds ?? 300
    )
  ) {
    return { valid: false, reason: 'STALE_TIMESTAMP' };
  }
  if (!constantTimeHexEqual(input.signatureHex, input.computedHmacHex)) {
    return { valid: false, reason: 'INVALID_SIGNATURE' };
  }
  return { valid: true };
}

export function buildGatewayWebhookIdempotencyKey(provider: GatewayProviderName, eventId: string): string {
  const cleanId = (eventId || '').trim();
  if (!cleanId) {
    throw new Error('Webhook eventId is required for idempotency tracking.');
  }
  return `GW:${provider}:${cleanId}`;
}

export function reconcileGatewayPaidEvent(
  expected: GatewayReconciliationExpectation,
  event: ParsedGatewayWebhookEvent
): GatewayReconciliationResult {
  if (event.status !== 'CAPTURED') {
    return { ok: false, reason: 'STATUS_NOT_CAPTURED' };
  }
  if (event.orderNumber.trim().toUpperCase() !== expected.orderNumber.trim().toUpperCase()) {
    return { ok: false, reason: 'ORDER_MISMATCH' };
  }
  if (event.currency.trim().toUpperCase() !== expected.currency) {
    return { ok: false, reason: 'CURRENCY_MISMATCH' };
  }
  if (!Number.isInteger(event.amountPaise) || event.amountPaise <= 0) {
    return { ok: false, reason: 'NON_INTEGER_AMOUNT' };
  }
  if (event.amountPaise !== expected.amountPaise) {
    return { ok: false, reason: 'AMOUNT_MISMATCH' };
  }
  return { ok: true };
}
