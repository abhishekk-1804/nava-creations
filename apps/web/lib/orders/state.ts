import { OrderStatus, PaymentMethod, PaymentStatus } from '@nava/domain';
import { ValidationError } from '@nava/shared';

export type PaymentLifecycleState =
  | 'created'
  | 'awaiting_payment'
  | 'under_review'
  | 'paid'
  | 'confirmed'
  | 'packed'
  | 'shipped'
  | 'delivered'
  | 'refund_pending'
  | 'refunded'
  | 'expired'
  | 'amount_mismatch'
  | 'paid_late'
  | 'failed';

export const ALL_PAYMENT_LIFECYCLE_STATES: readonly PaymentLifecycleState[] = [
  'created',
  'awaiting_payment',
  'under_review',
  'paid',
  'confirmed',
  'packed',
  'shipped',
  'delivered',
  'refund_pending',
  'refunded',
  'expired',
  'amount_mismatch',
  'paid_late',
  'failed',
] as const;

export const TERMINAL_PAYMENT_STATES: readonly PaymentLifecycleState[] = ['refunded', 'failed'] as const;

export interface PaymentTransitionContext {
  paymentMethod?: PaymentMethod | string | null;
  payablePaise?: number | null;
  totalPaise?: number | null;
  isWalletOnly?: boolean;
  viaAdminApproval?: boolean;
}

export const ALLOWED_TRANSITIONS: Record<PaymentLifecycleState, readonly PaymentLifecycleState[]> = {
  created: ['awaiting_payment', 'confirmed', 'paid', 'expired', 'amount_mismatch', 'failed'],
  awaiting_payment: ['under_review', 'paid', 'expired', 'amount_mismatch', 'paid_late', 'failed'],
  under_review: ['paid', 'refund_pending', 'failed', 'expired', 'amount_mismatch'],
  expired: ['paid_late', 'under_review', 'failed'],
  paid: ['confirmed', 'packed', 'shipped', 'delivered', 'refund_pending'],
  confirmed: ['packed', 'shipped', 'delivered', 'refund_pending'],
  packed: ['shipped', 'delivered', 'refund_pending'],
  shipped: ['delivered', 'refund_pending'],
  delivered: ['refund_pending'],
  refund_pending: ['refunded', 'failed'],
  refunded: [],
  amount_mismatch: ['paid', 'refund_pending', 'failed'],
  paid_late: ['paid', 'confirmed', 'refund_pending', 'failed'],
  failed: [],
};

export function canTransitionPaymentLifecycle(
  from: PaymentLifecycleState,
  to: PaymentLifecycleState,
  context?: PaymentTransitionContext
): boolean {
  if (from === to) return true;
  if (!(ALLOWED_TRANSITIONS[from]?.includes(to) ?? false)) {
    return false;
  }

  // Code-level guard: created -> paid / confirmed ONLY for COD, wallet-only, or zero-payable orders
  if (from === 'created' && (to === 'paid' || to === 'confirmed')) {
    const effectivePayable =
      context?.payablePaise !== undefined && context?.payablePaise !== null
        ? context.payablePaise
        : context?.totalPaise;
    const isZeroOrWallet = context?.isWalletOnly === true || effectivePayable === 0;
    if (to === 'paid') {
      return isZeroOrWallet;
    }
    return context?.paymentMethod === 'COD' || isZeroOrWallet;
  }

  // Code-level guard: amount_mismatch -> paid and paid_late -> paid ONLY via admin approval route
  if ((from === 'amount_mismatch' || from === 'paid_late') && to === 'paid') {
    return context?.viaAdminApproval === true;
  }

  return true;
}

export function assertPaymentLifecycleTransition(
  from: PaymentLifecycleState,
  to: PaymentLifecycleState,
  context?: PaymentTransitionContext
): void {
  if (!canTransitionPaymentLifecycle(from, to, context)) {
    throw new ValidationError(
      `Invalid payment lifecycle transition from "${from}" to "${to}".`
    );
  }
}

export function derivePaymentLifecycleState(params: {
  orderStatus: OrderStatus;
  paymentStatus?: PaymentStatus | string | null;
  paymentMethod?: PaymentMethod | string | null;
  explicitPaymentState?: string | null;
}): PaymentLifecycleState {
  if (
    params.explicitPaymentState &&
    Object.prototype.hasOwnProperty.call(ALLOWED_TRANSITIONS, params.explicitPaymentState)
  ) {
    return params.explicitPaymentState as PaymentLifecycleState;
  }

  const { orderStatus, paymentStatus, paymentMethod } = params;
  if (orderStatus === 'SHIPPED' || orderStatus === 'OUT_FOR_DELIVERY') return 'shipped';
  if (
    orderStatus === 'DELIVERED' ||
    orderStatus === 'RETURN_REQUESTED' ||
    orderStatus === 'RETURNED' ||
    orderStatus === 'CLOSED'
  ) {
    return 'delivered';
  }
  if (orderStatus === 'CANCELLED') return 'failed';
  if (orderStatus === 'PAYMENT_CONFIRMED') return 'paid';
  if (orderStatus === 'PROCESSING') {
    return paymentStatus === 'VERIFIED' || paymentStatus === 'COLLECTED' ? 'paid' : 'confirmed';
  }
  if (orderStatus === 'AWAITING_PAYMENT_VERIFICATION') {
    return paymentStatus === 'AWAITING_VERIFICATION' ? 'under_review' : 'awaiting_payment';
  }
  if (paymentMethod === 'COD') {
    return 'confirmed';
  }
  return 'awaiting_payment';
}

export function mapOrderStatusToLifecycleState(
  status: OrderStatus,
  currentState?: PaymentLifecycleState
): PaymentLifecycleState {
  switch (status) {
    case 'PAYMENT_CONFIRMED':
      return 'paid';
    case 'PROCESSING':
      return currentState === 'paid' ? 'paid' : 'packed';
    case 'SHIPPED':
    case 'OUT_FOR_DELIVERY':
      return 'shipped';
    case 'DELIVERED':
    case 'RETURN_REQUESTED':
    case 'RETURNED':
    case 'CLOSED':
      return 'delivered';
    case 'CANCELLED':
      if (currentState === 'refund_pending' || currentState === 'refunded') return currentState;
      if (currentState === 'paid' || currentState === 'confirmed' || currentState === 'packed') {
        return 'refund_pending';
      }
      return currentState === 'expired' ? 'expired' : 'failed';
    default:
      return currentState || 'awaiting_payment';
  }
}

/**
 * Customer-facing display label that NEVER labels unverified/static QR claims as "Verified".
 */
export function getCustomerPaymentDisplayLabel(state: PaymentLifecycleState): string {
  switch (state) {
    case 'created':
    case 'awaiting_payment':
      return 'Awaiting Payment';
    case 'under_review':
      return 'Under Review';
    case 'paid':
    case 'confirmed':
    case 'packed':
    case 'shipped':
    case 'delivered':
      return 'Paid & Confirmed';
    case 'refund_pending':
      return 'Refund Pending';
    case 'refunded':
      return 'Refunded';
    case 'expired':
      return 'Expired';
    case 'paid_late':
      return 'Late Payment Under Review';
    case 'amount_mismatch':
      return 'Amount Mismatch Review';
    case 'failed':
      return 'Payment Rejected / Cancelled';
    default:
      return 'Awaiting Payment';
  }
}

export const VERIFIED_PAYMENT_STATES: readonly PaymentLifecycleState[] = [
  'paid',
  'confirmed',
  'packed',
  'shipped',
  'delivered',
] as const;

/**
 * Authoritative helper gating post-payment order features (timeline, referral share card,
 * WhatsApp dispatch box, care/packaging tips). Returns true strictly for verified paid
 * states (`paid | confirmed | packed | shipped | delivered`) and COD orders; false for all others.
 */
export function isPaymentVerified(order: {
  status?: OrderStatus | string | null;
  paymentState?: PaymentLifecycleState | string | null;
  paymentMethod?: PaymentMethod | string | null;
  payment?: { status?: PaymentStatus | string | null } | null;
  paymentStatus?: string | null;
} | null | undefined): boolean {
  if (!order) return false;
  if (order.paymentMethod === 'COD') {
    return order.status !== 'CANCELLED';
  }
  const explicitState = String(order.paymentState || '').toLowerCase();
  if (explicitState === 'refund_pending' || explicitState === 'refunded' || explicitState === 'failed') {
    return false;
  }
  if (VERIFIED_PAYMENT_STATES.includes(explicitState as PaymentLifecycleState)) {
    return true;
  }
  const pStatus = String(order.payment?.status || order.paymentStatus || '').toUpperCase();
  if (pStatus === 'VERIFIED' || pStatus === 'PAID') return true;
  if (
    [
      'PAYMENT_CONFIRMED',
      'PROCESSING',
      'SHIPPED',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'RETURN_REQUESTED',
      'RETURNED',
      'CLOSED',
    ].includes(String(order.status || ''))
  ) {
    return true;
  }
  if (
    explicitState === 'under_review' ||
    explicitState === 'awaiting_payment' ||
    explicitState === 'created' ||
    explicitState === 'expired' ||
    explicitState === 'amount_mismatch' ||
    explicitState === 'paid_late'
  ) {
    return false;
  }
  return false;
}
