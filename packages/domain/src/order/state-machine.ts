import { InvalidStateTransitionError, Result, ok, err } from '@nava/shared';
import { OrderStatus, OrderStateTransition } from './types.js';

export interface OrderCancellationContext {
  readonly actorType?: 'CUSTOMER' | 'ADMIN' | 'SYSTEM';
  readonly paymentState?: string | null;
  readonly paymentStatus?: string | null;
  readonly hasSubmittedPaymentEvidence?: boolean;
}

/**
 * Pure Domain State Machine for Order Lifecycle Management
 * Enforces strict linear progression, courier RTO handling, and terminal closure.
 * Note: Financial refunds and payment settlements are tracked via the dedicated RefundStateMachine.
 */
export class OrderStateMachine {
  private static readonly ALLOWED_TRANSITIONS: ReadonlyMap<OrderStatus, readonly OrderStatus[]> = new Map([
    ['PENDING_PAYMENT', ['AWAITING_PAYMENT_VERIFICATION', 'PAYMENT_CONFIRMED', 'PROCESSING', 'CANCELLED']],
    ['AWAITING_PAYMENT_VERIFICATION', ['PAYMENT_CONFIRMED', 'CANCELLED']],
    ['PAYMENT_CONFIRMED', ['PROCESSING', 'CANCELLED']],
    ['PROCESSING', ['SHIPPED', 'CANCELLED']],
    ['SHIPPED', ['OUT_FOR_DELIVERY', 'RTO_INITIATED']],
    ['OUT_FOR_DELIVERY', ['DELIVERED', 'RTO_INITIATED']],
    ['RTO_INITIATED', ['RTO_DELIVERED']],
    ['RTO_DELIVERED', ['CLOSED']],
    ['DELIVERED', ['RETURN_REQUESTED', 'CLOSED']],
    ['RETURN_REQUESTED', ['RETURNED', 'DELIVERED']], // Reverts to DELIVERED if QC inspection fails
    ['RETURNED', ['CLOSED']],
    ['CANCELLED', ['CLOSED']],
    ['CLOSED', []], // Terminal state
  ]);

  static canCustomerCancelDirectly(
    current: OrderStatus,
    ctx?: Omit<OrderCancellationContext, 'actorType'>
  ): { allowed: boolean; reason?: string; code?: string } {
    if (!this.canTransition(current, 'CANCELLED')) {
      return {
        allowed: false,
        code: 'DISPATCHED_OR_TERMINAL',
        reason: `Order cannot be cancelled directly in status ${current}.`,
      };
    }

    const isAlreadyVerified =
      ctx?.paymentState === 'paid' ||
      ctx?.paymentStatus === 'VERIFIED' ||
      current === 'PAYMENT_CONFIRMED' ||
      current === 'PROCESSING';

    const isUnderReviewState =
      !isAlreadyVerified &&
      (ctx?.paymentState === 'under_review' ||
        ctx?.paymentStatus === 'AWAITING_VERIFICATION' ||
        ctx?.hasSubmittedPaymentEvidence === true);

    if (isUnderReviewState) {
      return {
        allowed: false,
        code: 'PAYMENT_UNDER_VERIFICATION',
        reason:
          'Direct cancellation is blocked once a UPI payment reference has been submitted. Please submit a cancellation request or message studio support.',
      };
    }

    return { allowed: true };
  }

  static canTransition(current: OrderStatus, next: OrderStatus): boolean {
    const allowed = this.ALLOWED_TRANSITIONS.get(current);
    return allowed ? allowed.includes(next) : false;
  }

  static transition(
    current: OrderStatus,
    next: OrderStatus,
    context?: {
      reason?: string;
      performedByUserId?: string;
    } & OrderCancellationContext
  ): Result<OrderStateTransition, InvalidStateTransitionError> {
    if (!this.canTransition(current, next)) {
      return err(
        new InvalidStateTransitionError(
          `Cannot transition order from state '${current}' to '${next}'`,
          { current, next }
        )
      );
    }

    if (next === 'CANCELLED' && context?.actorType === 'CUSTOMER') {
      const custCheck = this.canCustomerCancelDirectly(current, context);
      if (!custCheck.allowed) {
        return err(
          new InvalidStateTransitionError(
            custCheck.reason || `Direct customer cancellation blocked from state '${current}'`,
            { current, next, code: custCheck.code }
          )
        );
      }
    }

    return ok({
      from: current,
      to: next,
      reason: context?.reason,
      performedByUserId: context?.performedByUserId,
      timestamp: new Date(),
    });
  }
}
