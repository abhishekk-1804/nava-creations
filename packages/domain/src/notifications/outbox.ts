import {
  normalizeNotificationEventType,
  type NotificationLifecycleEvent,
} from './templates.js';

export const OUTBOX_BACKOFF_MINUTES = [2, 10, 30] as const;

export const OUTBOX_DEFAULT_MAX_ATTEMPTS = 3;

export const CUSTOMER_MEANINGFUL_MILESTONES: ReadonlySet<NotificationLifecycleEvent> = new Set([
  'ORDER_CREATED_UPI_PENDING',
  'ORDER_CREATED_COD_CONFIRMED',
  'PAYMENT_UTR_SUBMITTED',
  'PAYMENT_VERIFIED_CONFIRMED',
  'PAYMENT_REJECTED',
  'ORDER_DISPATCHED',
  'ORDER_DELIVERED',
  'ORDER_CANCELLED',
  'CANCELLATION_REQUESTED',
]);

/**
 * Exponential retry delay schedule for transient outbox errors:
 * Attempt 1 failure -> 2 minutes
 * Attempt 2 failure -> 10 minutes
 * Attempt 3+ failure -> 30 minutes
 */
export function computeOutboxRetryDelayMs(failedAttemptCount: number): number {
  const idx = Math.max(0, Math.min(OUTBOX_BACKOFF_MINUTES.length - 1, Math.floor(failedAttemptCount) - 1));
  const minutes = OUTBOX_BACKOFF_MINUTES[idx] ?? 30;
  return minutes * 60 * 1000;
}

/**
 * Strict final-bill PDF email attachment eligibility rules (Part A + Part B):
 * - UPI / Bank Transfer: attach ONLY on PAYMENT_VERIFIED_CONFIRMED (never on pending/UTR submitted).
 * - COD: attach ONLY on ORDER_DISPATCHED or ORDER_DELIVERED (never on COD confirmation before dispatch).
 */
export function shouldAttachReceiptPdf(
  rawEventType: NotificationLifecycleEvent | string,
  paymentMethod?: string | null
): boolean {
  const eventType = normalizeNotificationEventType(rawEventType);
  const method = String(paymentMethod || '').trim().toUpperCase();
  if (method === 'COD') {
    return eventType === 'ORDER_DISPATCHED' || eventType === 'ORDER_DELIVERED';
  }
  return eventType === 'PAYMENT_VERIFIED_CONFIRMED';
}

export interface LiveOrderStateForSuppression {
  status?: string | null;
  paymentState?: string | null;
  paymentStatus?: string | null;
}

/**
 * Mandatory pre-send staleness guard:
 * Prevents sending superseded notifications when an order progressed or was cancelled
 * while a delivery sat in PENDING or RETRY_PENDING.
 */
export function evaluateStaleSuppression(
  rawEventType: NotificationLifecycleEvent | string,
  liveOrder: LiveOrderStateForSuppression
): { suppressed: boolean; reason?: string } {
  const eventType = normalizeNotificationEventType(rawEventType);
  const status = String(liveOrder.status || '').trim().toUpperCase();
  const paymentState = String(liveOrder.paymentState || '').trim().toLowerCase();
  const paymentStatus = String(liveOrder.paymentStatus || '').trim().toUpperCase();

  const isPaid =
    paymentStatus === 'VERIFIED' ||
    ['paid', 'confirmed', 'packed', 'shipped', 'delivered'].includes(paymentState) ||
    ['PAYMENT_CONFIRMED', 'PROCESSING', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'CLOSED'].includes(status);

  const isCancelledOrFailed =
    status === 'CANCELLED' ||
    status === 'RTO_DELIVERED' ||
    paymentState === 'failed' ||
    paymentState === 'refunded';

  const isRefundPendingOrRefunded =
    paymentState === 'refund_pending' || paymentState === 'refunded';

  switch (eventType) {
    case 'ORDER_CREATED_UPI_PENDING':
      if (isCancelledOrFailed) {
        return { suppressed: true, reason: `Order is already ${status || paymentState}` };
      }
      if (isPaid) {
        return { suppressed: true, reason: 'Order payment is already verified' };
      }
      if (paymentState === 'under_review' || paymentStatus === 'AWAITING_VERIFICATION') {
        return { suppressed: true, reason: 'Order already progressed to payment review' };
      }
      if (paymentState === 'expired') {
        return { suppressed: true, reason: 'Order reservation has already expired' };
      }
      return { suppressed: false };

    case 'ORDER_CREATED_COD_CONFIRMED':
      if (isCancelledOrFailed || isRefundPendingOrRefunded) {
        return { suppressed: true, reason: `Order is already ${status || paymentState}` };
      }
      if (['DELIVERED', 'CLOSED'].includes(status)) {
        return { suppressed: true, reason: 'Order is already delivered' };
      }
      return { suppressed: false };

    case 'PAYMENT_UTR_SUBMITTED':
      if (isCancelledOrFailed || isRefundPendingOrRefunded) {
        return { suppressed: true, reason: `Order is already ${status || paymentState}` };
      }
      if (isPaid) {
        return { suppressed: true, reason: 'Payment has already been verified' };
      }
      return { suppressed: false };

    case 'PAYMENT_VERIFIED_CONFIRMED':
      if (isCancelledOrFailed || isRefundPendingOrRefunded) {
        return { suppressed: true, reason: `Order has been cancelled or refunded (${status || paymentState})` };
      }
      return { suppressed: false };

    case 'ORDER_DISPATCHED':
      if (status === 'CANCELLED' || paymentState === 'refunded') {
        return { suppressed: true, reason: 'Order has been cancelled or refunded' };
      }
      return { suppressed: false };

    case 'ORDER_DELIVERED':
    case 'DELIVERY_CARE_REVIEW':
      if (status === 'CANCELLED') {
        return { suppressed: true, reason: 'Order is cancelled' };
      }
      return { suppressed: false };

    case 'PAYMENT_REJECTED':
    case 'ORDER_CANCELLED':
    case 'CANCELLATION_REQUESTED':
    default:
      return { suppressed: false };
  }
}

/**
 * Strips CR, LF, NUL, and control chars from email headers/subjects to eliminate header injection.
 */
export function sanitizeEmailHeader(raw: string, maxLength = 180): string {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLength) return cleaned;
  return cleaned.slice(0, maxLength).trimEnd();
}

const EMAIL_DOMAIN_TYPOS: Readonly<Record<string, string>> = {
  'gmial.com': 'gmail.com',
  'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com',
  'gmaill.com': 'gmail.com',
  'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com',
  'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com',
  'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com',
  'yahoo.con': 'yahoo.com',
  'yahoo.cm': 'yahoo.com',
  'yhoo.com': 'yahoo.com',
  'outlok.com': 'outlook.com',
  'outllok.com': 'outlook.com',
  'outlook.con': 'outlook.com',
  'hotmial.com': 'hotmail.com',
  'hotmal.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com',
  'iclould.com': 'icloud.com',
  'icoud.com': 'icloud.com',
  'rediffmial.com': 'rediffmail.com',
  'rediffmal.com': 'rediffmail.com',
  'protomail.com': 'protonmail.com',
};

/**
 * Suggests a corrected email address when a common domain typo is detected (non-blocking UX hint).
 */
export function suggestEmailTypoCorrection(rawEmail: string): string | null {
  const clean = String(rawEmail || '').trim();
  if (!clean) return null;
  const atIdx = clean.lastIndexOf('@');
  if (atIdx <= 0 || atIdx === clean.length - 1) return null;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1).toLowerCase();
  const correction = EMAIL_DOMAIN_TYPOS[domain];
  if (!correction) return null;
  return `${local}@${correction}`;
}

export function extractEmailDomain(rawEmail: string): string | null {
  const clean = String(rawEmail || '').trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx <= 0 || atIdx === clean.length - 1) return null;
  return clean.slice(atIdx + 1);
}
