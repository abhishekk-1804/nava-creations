import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { OrderService } from '@/lib/order-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { isDatabaseAvailable } from '@/lib/catalog-service';
import { NotificationService } from '@/lib/notification-service';
import { compareIndianPhones } from '@/lib/format-utils';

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
    const providedPhone = body.phone ? String(body.phone).trim() : '';
    const providedEmail = (body.email || '').trim().toLowerCase();

    // 1. Fetch order
    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    // 2. Authorization & IDOR Check
    const adminSession = await verifyAdminSession(request);
    const customerSession = await verifyCustomerSession(request);
    const access = await authorizeOrderApiRequest(request, order);
    let isAuthorized = access.authorized || Boolean(adminSession) || Boolean(customerSession && order.userId && customerSession.userId === order.userId);

    // Secondary: Phone + Email match in request body for self-serve portal lookup
    if (!isAuthorized) {
      const orderPhone = order.shippingAddress?.phone || order.billingAddress?.phone || '';
      const orderEmail = (order.shippingAddress?.email || order.billingAddress?.email || '').toLowerCase();

      if (providedPhone && orderPhone && compareIndianPhones(providedPhone, orderPhone)) {
        isAuthorized = true;
      } else if (providedEmail && orderEmail && providedEmail === orderEmail) {
        isAuthorized = true;
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { error: 'Forbidden: You are not authorized to cancel this order.' },
        { status: 403 }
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

    // 4. Atomic Transaction with Advisory Lock and Stock Restoration
    if (isDatabaseAvailable()) {
      await prisma.$transaction(async (tx) => {
        // Enforce advisory transaction lock to serialize concurrent cancellation/payment requests
        await tx.$executeRawUnsafe(
          `SELECT pg_advisory_xact_lock(hashtext('cancel_order_' || $1))`,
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

    // 5. Automated Multi-Channel Cancellation Dispatch (SMS, WhatsApp, Email)
    try {
      await NotificationService.sendOrderCancellationNotifications(
        {
          id: order.id,
          orderNumber: order.orderNumber,
          totalPaise: order.totalPaise,
          customer: {
            name: order.shippingAddress?.name,
            phone: order.shippingAddress?.phone,
            email: order.shippingAddress?.email,
          },
          shippingAddress: order.shippingAddress,
          items: order.items.map((i) => ({
            title: i.title,
            quantity: i.quantity,
            unitPricePaise: i.unitPricePaise || Math.round(i.totalPaise / i.quantity) || 0,
            totalPaise: i.totalPaise || (i.unitPricePaise || 0) * i.quantity,
          })),
        },
        reason
      );
    } catch {
      // Non-blocking notification dispatch
    }

    return NextResponse.json({
      success: true,
      orderNumber: order.orderNumber,
      status: 'CANCELLED',
      message: 'Order has been successfully cancelled and stock has been restored.',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to cancel order';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
