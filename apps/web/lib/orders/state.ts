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
  | 'expired'
  | 'failed';

const ALLOWED_TRANSITIONS: Record<PaymentLifecycleState, readonly PaymentLifecycleState[]> = {
  created: ['awaiting_payment', 'confirmed', 'paid', 'expired', 'failed'],
  awaiting_payment: ['under_review', 'paid', 'expired', 'failed'],
  under_review: ['paid', 'failed', 'expired'],
  expired: ['under_review', 'paid', 'failed'],
  paid: ['confirmed', 'packed', 'shipped', 'delivered', 'failed'],
  confirmed: ['packed', 'shipped', 'delivered', 'paid', 'failed'],
  packed: ['shipped', 'delivered', 'failed'],
  shipped: ['delivered'],
  delivered: [],
  failed: ['under_review'],
};

export function canTransitionPaymentLifecycle(
  from: PaymentLifecycleState,
  to: PaymentLifecycleState
): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertPaymentLifecycleTransition(
  from: PaymentLifecycleState,
  to: PaymentLifecycleState
): void {
  if (!canTransitionPaymentLifecycle(from, to)) {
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
    case 'expired':
      return 'Expired';
    case 'failed':
      return 'Payment Rejected / Cancelled';
    default:
      return 'Awaiting Payment';
  }
}
