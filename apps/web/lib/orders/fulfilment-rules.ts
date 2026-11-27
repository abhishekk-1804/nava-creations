import { ValidationError } from '@nava/shared';

export const ORDER_STATUS_HUMAN_LABELS: Record<string, string> = {
  AWAITING_PAYMENT_VERIFICATION: 'Awaiting payment verification',
  PENDING_PAYMENT: 'Pending payment / COD collection',
  PAYMENT_CONFIRMED: 'Paid — ready to pack',
  PROCESSING: 'Packing',
  SHIPPED: 'Shipped',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
  REFUNDED: 'Refunded',
};

export function getHumanOrderStatus(status: string, paymentState?: string | null): string {
  if (paymentState === 'under_review') return 'Payment under review';
  if (paymentState === 'refund_pending') return 'Refund pending';
  if (paymentState === 'refunded') return 'Refunded';
  return ORDER_STATUS_HUMAN_LABELS[status] || status;
}

export class OrderActionForbiddenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OrderActionForbiddenError';
  }
}

export interface OrderActionCheckInput {
  order: {
    status: string;
    paymentMethod: string;
    paymentState?: string | null;
    courierAwb?: string | null;
  };
  targetStatus: string;
  actorRole: string;
  approverRoles: string[];
  bankReference?: string;
  reason?: string;
  courierAwb?: string;
}

/**
 * Enforces the server-side order action-state matrix and role guards.
 */
export function assertOrderActionAllowed(input: OrderActionCheckInput): void {
  const { order, targetStatus, actorRole, approverRoles } = input;

  if (actorRole === 'CATALOG_EDITOR') {
    throw new OrderActionForbiddenError('CATALOG_EDITOR cannot modify orders.');
  }

  if (targetStatus === 'PAYMENT_CONFIRMED' && order.status !== 'PAYMENT_CONFIRMED') {
    if (!approverRoles.includes(actorRole)) {
      throw new OrderActionForbiddenError(
        'Only authorized payment approvers may manually mark an order as paid.'
      );
    }
    if (!input.bankReference?.trim()) {
      throw new ValidationError('A bank statement reference / UTR is required to manually mark an order as paid.');
    }
    if (!input.reason?.trim() || input.reason.trim().length < 5) {
      throw new ValidationError('An audit reason (at least 5 characters) is required to manually mark an order as paid.');
    }
  }

  if (targetStatus === 'SHIPPED' && order.status !== 'SHIPPED') {
    const isPaidOrCod = order.paymentMethod === 'COD' || order.paymentState === 'paid';
    if (!isPaidOrCod) {
      throw new ValidationError('Cannot ship an unpaid UPI or Bank Transfer order.');
    }
    const awb = (input.courierAwb || order.courierAwb || '').trim();
    if (!awb) {
      throw new ValidationError('Courier AWB tracking number is required before marking an order as shipped.');
    }
  }

  if (targetStatus === 'DELIVERED' && order.status !== 'SHIPPED' && order.status !== 'OUT_FOR_DELIVERY' && order.status !== 'DELIVERED') {
    throw new ValidationError('An order must be Shipped / Out for Delivery with a courier AWB before it can be marked Delivered.');
  }
}
