import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { OrderService } from '@/lib/order-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { isDatabaseAvailable } from '@/lib/catalog-service';
import { NotificationService } from '@/lib/notification-service';
import { OrderStateMachine } from '@nava/domain';
import { derivePaymentLifecycleState } from '@/lib/orders/state';

class PaymentUnderReviewCancellationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PaymentUnderReviewCancellationError';
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const { orderNumber } = await params;
    const cleanOrderNumber = (orderNumber || '').trim();

    if (!cleanOrderNumber) {
      return NextResponse.json({ error: 'Order number is required' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const reason = (body.reason || 'Customer requested self-service cancellation').trim();

    // 1. Fetch order
    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      const isAdmin = Boolean(await verifyAdminSession(request));
      if (isAdmin) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }
      return NextResponse.json({ error: 'Unauthorized', message: 'Authentication required.' }, { status: 401 });
    }

    const [adminSession, customerSession, access] = await Promise.all([
      verifyAdminSession(request),
      verifyCustomerSession(request),
      authorizeOrderApiRequest(request, order, {
        requiredScope: 'FULL',
        isMutation: true,
      }),
    ]);
    if (!access.authorized) {
      return NextResponse.json(
        {
          error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized',
          message:
            access.statusCode === 403
              ? 'You are not authorized to cancel this order.'
              : 'Authentication required.',
        },
        { status: access.statusCode }
      );
    }

    // 3. Status checks
    const nonCancellableStatuses = [
      'SHIPPED',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CLOSED',
      'RTO_INITIATED',
      'RTO_DELIVERED',
      'RETURN_REQUESTED',
      'RETURNED',
    ];

    if (nonCancellableStatuses.includes(order.status)) {
      return NextResponse.json(
        {
          error: `Order cannot be cancelled as it has already been dispatched (current status: ${order.status}). You may request a return upon delivery.`,
        },
        { status: 400 }
      );
    }

    if (order.status === 'CANCELLED') {
      return NextResponse.json({
        success: true,
        orderNumber: order.orderNumber,
        status: 'CANCELLED',
        message: 'Order is already cancelled.',
        alreadyCancelled: true,
      });
    }

    // 3b. C8 Safeguard: Block direct customer cancellation once payment UTR evidence is submitted (Payment Under Verification)
    if (!adminSession) {
      const custCancelCheck = OrderStateMachine.canCustomerCancelDirectly(order.status, {
        paymentState: order.paymentState,
        paymentStatus: order.payment?.status,
        hasSubmittedPaymentEvidence: Boolean(order.payment?.claimedUtr),
      });
      if (!custCancelCheck.allowed) {
        return NextResponse.json(
          {
            error: custCancelCheck.code || 'PAYMENT_UNDER_VERIFICATION',
            message:
              custCancelCheck.reason ||
              'Direct cancellation is blocked while payment is under verification. Please submit a cancellation request.',
          },
          { status: 409 }
        );
      }
    }

    // 4. Atomic Transaction with Unified Advisory Lock and Stock Restoration
    if (isDatabaseAvailable()) {
      await prisma.$transaction(async (tx) => {
        // Unified per-order lifecycle advisory lock: serializes cancellation against concurrent UTR submission / payment verification
        await tx.$executeRawUnsafe(
          `SELECT pg_advisory_xact_lock(hashtext('order_payment_lifecycle_' || $1))`,
          order.id
        );

        const currentOrder = await tx.order.findUnique({
          where: { id: order.id },
          include: {
            items: true,
            payments: true,
          },
        });

        if (!currentOrder) {
          throw new Error('Order not found in database transaction.');
        }

        if (currentOrder.status === 'CANCELLED') {
          return;
        }

        if (nonCancellableStatuses.includes(currentOrder.status)) {
          throw new Error('Order has already moved to dispatch and cannot be cancelled.');
        }

        if (!adminSession) {
          const latestPay = currentOrder.payments[0];
          const freshState = derivePaymentLifecycleState({
            orderStatus: currentOrder.status,
            paymentStatus: latestPay?.status,
            paymentMethod: currentOrder.paymentMethod,
            explicitPaymentState: currentOrder.paymentState,
          });
          const txCheck = OrderStateMachine.transition(currentOrder.status, 'CANCELLED', {
            actorType: 'CUSTOMER',
            paymentState: freshState,
            paymentStatus: latestPay?.status,
            hasSubmittedPaymentEvidence: currentOrder.payments.some((p) => Boolean(p.claimedUtr)),
          });
          if (txCheck.isFailure) {
            throw new PaymentUnderReviewCancellationError(txCheck.error.message);
          }
        }

        // Determine if stock was allocated (payment verified) or merely reserved
        const isPaid =
          currentOrder.payments.some((p) => p.status === 'VERIFIED') ||
          currentOrder.status === 'PAYMENT_CONFIRMED' ||
          currentOrder.status === 'PROCESSING';

        // Reconcile and restore stock
        for (const item of currentOrder.items) {
          const inv = await tx.inventoryItem.findUnique({
            where: { variantId: item.variantId },
          });

          if (inv) {
            if (isPaid) {
              const newAllocated = Math.max(0, inv.allocatedSoldQty - item.quantity);
              await tx.inventoryItem.update({
                where: { variantId: item.variantId },
                data: {
                  allocatedSoldQty: newAllocated,
                  availableQty: inv.availableQty + item.quantity,
                },
              });
            } else {
              const newReserved = Math.max(0, inv.reservedQty - item.quantity);
              await tx.inventoryItem.update({
                where: { variantId: item.variantId },
                data: {
                  reservedQty: newReserved,
                  availableQty: inv.availableQty + item.quantity,
                },
              });
            }
          }
        }

        // Release any reservations associated with this order
        await tx.inventoryReservation.updateMany({
          where: {
            orderId: currentOrder.id,
            status: { in: ['PENDING', 'CONFIRMED'] },
          },
          data: { status: 'RELEASED' },
        });

        // Update order status to CANCELLED and explicit payment lifecycle state
        const nextPaymentState = isPaid ? 'refund_pending' : 'failed';
        await tx.order.update({
          where: { id: currentOrder.id },
          data: {
            status: 'CANCELLED',
            paymentState: nextPaymentState,
            timerPausedAt: null,
            verificationDeadlineAt: null,
          },
        });

        // If paid, automatically open a PENDING Refund record awaiting bank settlement reference
        const verifiedPayment = currentOrder.payments.find(
          (p) => p.status === 'VERIFIED' || p.status === 'COLLECTED'
        );
        if (isPaid && verifiedPayment) {
          const existingPendingRefund = await tx.refund.findFirst({
            where: { orderId: currentOrder.id },
          });
          if (!existingPendingRefund) {
            await tx.refund.create({
              data: {
                orderId: currentOrder.id,
                paymentId: verifiedPayment.id,
                amountPaise: verifiedPayment.amountPaise,
                status: 'PENDING',
                reason: `Pre-dispatch cancellation: ${reason}`,
                idempotencyKey: `cancel_refund_${currentOrder.orderNumber}`,
              },
            });
          }
        }

        // Update pending/unverified payments to REJECTED
        await tx.payment.updateMany({
          where: {
            orderId: currentOrder.id,
            status: { in: ['INITIATED', 'AWAITING_VERIFICATION', 'PENDING_COLLECTION'] },
          },
          data: {
            status: 'REJECTED',
            verificationNotes: `Order cancelled by customer. Reason: ${reason}`,
          },
        });

        // Safe foreign key lookup for AuditLog
        let auditUserId: string | null = null;
        const candidateActorId = customerSession?.userId || adminSession?.userId || currentOrder.userId;
        if (candidateActorId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidateActorId)) {
          const userRec = await tx.user.findUnique({
            where: { id: candidateActorId },
            select: { id: true },
          });
          if (userRec) auditUserId = userRec.id;
        }

        await tx.auditLog.create({
          data: {
            userId: auditUserId,
            action: 'ORDER_CANCELLED',
            entity: 'Order',
            entityId: currentOrder.id,
            oldValues: { status: currentOrder.status },
            newValues: {
              status: 'CANCELLED',
              reason,
              cancelledBy: customerSession?.userId ? 'CUSTOMER_SESSION' : adminSession ? 'ADMIN' : 'CUSTOMER_GUEST',
              isPaidAtCancellation: isPaid,
            },
          },
        });

        await NotificationService.enqueueOutboxInTx(tx, 'ORDER_CANCELLED', order);
      });
    }

    // Update in-memory state if active
    const wasPaid =
      order.paymentState === 'paid' ||
      order.paymentState === 'confirmed' ||
      order.paymentState === 'packed' ||
      order.payment?.status === 'VERIFIED' ||
      order.status === 'PAYMENT_CONFIRMED';
    order.status = 'CANCELLED';
    order.paymentState = wasPaid ? 'refund_pending' : 'failed';
    order.timerPausedAt = null;
    order.verificationDeadlineAt = null;
    order.updatedAt = new Date();

    // Reverse any earned cashback or referral rewards tied to this order
    try {
      const { WalletService } = await import('@/lib/wallet-service');
      await WalletService.reverseOrderRewards(cleanOrderNumber, 'ORDER_CANCELLED');
    } catch {
      // Non-blocking reward reversal
    }

    // Refund any NAVA Wallet balance redeemed for this order
    const candidateCustomerId = order.userId || customerSession?.userId;
    if (candidateCustomerId) {
      try {
        const { WalletService } = await import('@/lib/wallet-service');
        const walletSummary = await WalletService.getWalletSummary(candidateCustomerId);
        const redemptionTx = walletSummary.transactions.find(
          (t) => t.type === 'DEBIT' && (t.orderNumber === cleanOrderNumber || t.description.includes(cleanOrderNumber))
        );
        if (redemptionTx && redemptionTx.amountPaise > 0) {
          await WalletService.creditWallet({
            customerId: candidateCustomerId,
            amountPaise: redemptionTx.amountPaise,
            reason: 'ORDER_CANCELLATION_REFUND',
            description: `Wallet Refund for cancelled order ${cleanOrderNumber}`,
            orderNumber: cleanOrderNumber,
            idempotencyKey: `cancel_refund_${cleanOrderNumber}`,
          });
        }
      } catch (_walletRefundErr) {
        // Non-blocking wallet refund
      }
    }

    // 5. Trigger non-blocking outbox flush via Next.js after() (row is already durable in DB tx)
    try {
      NotificationService.scheduleImmediateOutboxFlush(order.orderNumber);
    } catch {
      // Cron sweeper guarantees retry
    }

    if (!adminSession) {
      const { OwnerAlertsService } = await import('@/lib/owner-alerts-service');
      await OwnerAlertsService.sendOwnerAlert({
        event: 'ORDER_CANCELLED',
        eventKey: `order-cancelled:${order.orderNumber}`,
        subject: 'Order Cancelled by Customer',
        message: 'Customer cancelled this order before dispatch. Stock reservation released.',
        severity: 'WARNING',
        orderId: order.id,
        orderNumber: order.orderNumber,
        amountPaise: order.totalPaise,
        city: order.shippingAddress?.city || null,
        state: order.shippingAddress?.stateName || null,
        linkUrl: `/admin/orders/${order.id}`,
        metadata: { isTestOrder: Boolean(order.isTestOrder) },
      }).catch(() => {});
    }

    return NextResponse.json({
      success: true,
      orderNumber: order.orderNumber,
      status: 'CANCELLED',
      message: 'Order has been successfully cancelled and stock has been restored.',
    });
  } catch (error) {
    if (error instanceof PaymentUnderReviewCancellationError) {
      return NextResponse.json(
        {
          error: 'PAYMENT_UNDER_VERIFICATION',
          message: error.message,
        },
        { status: 409 }
      );
    }
    const message = error instanceof Error ? error.message : 'Failed to cancel order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
