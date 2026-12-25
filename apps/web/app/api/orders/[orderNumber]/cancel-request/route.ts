import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { OrderService } from '@/lib/order-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { isDatabaseAvailable } from '@/lib/catalog-service';
import { OwnerAlertsService } from '@/lib/owner-alerts-service';
import { MemoryRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';

const cancelReqRateLimiter = new MemoryRateLimiter();

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const clientIp = resolveClientIp(request).clientIp;
    const rate = cancelReqRateLimiter.check(`cancel-req:${clientIp}`, 6, 10 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded', message: 'Too many cancellation requests. Please wait before retrying.' },
        { status: 429, headers: { 'Retry-After': String(rate.resetInSeconds) } }
      );
    }

    const { orderNumber } = await params;
    const cleanOrderNumber = (orderNumber || '').trim();
    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      const isAdmin = Boolean(await verifyAdminSession(request));
      if (isAdmin) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }
      return NextResponse.json({ error: 'Unauthorized', message: 'Authentication required.' }, { status: 401 });
    }

    const customerSession = await verifyCustomerSession(request);
    const access = await authorizeOrderApiRequest(request, order, {
      requiredScope: 'FULL',
      isMutation: true,
    });
    if (!access.authorized) {
      return NextResponse.json(
        { error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized' },
        { status: access.statusCode }
      );
    }

    if (['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'CLOSED'].includes(order.status)) {
      return NextResponse.json(
        { error: 'Invalid state', message: `Order ${order.orderNumber} is already in status ${order.status}.` },
        { status: 409 }
      );
    }

    const body = (await request.json().catch(() => ({}))) as { reason?: string };
    const cleanReason = String(body.reason || 'Customer requested cancellation while payment is under verification')
      .trim()
      .slice(0, 400);
    if (cleanReason.length < 5) {
      return NextResponse.json(
        { error: 'Validation failed', message: 'Please provide a brief reason (at least 5 characters).' },
        { status: 422 }
      );
    }

    const now = new Date();
    if (isDatabaseAvailable()) {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(
          `SELECT pg_advisory_xact_lock(hashtext('order_payment_lifecycle_' || $1))`,
          order.id
        );
        await tx.order.update({
          where: { id: order.id },
          data: {
            cancellationRequestedAt: now,
            cancellationRequestReason: cleanReason,
          },
        });
        await tx.auditLog.create({
          data: {
            userId: customerSession?.userId || order.userId || null,
            action: 'CUSTOMER_CANCELLATION_REQUESTED',
            entity: 'Order',
            entityId: order.id,
            newValues: {
              orderNumber: order.orderNumber,
              paymentState: order.paymentState,
              reason: cleanReason,
              requestedAt: now.toISOString(),
            },
          },
        });
        const { NotificationService: OutboxNotif } = await import('@/lib/notification-service');
        await OutboxNotif.enqueueOutboxInTx(tx, 'CANCELLATION_REQUESTED', order);
      });
    }

    await OwnerAlertsService.sendOwnerAlert({
      event: 'CANCELLATION_REQUESTED',
      eventKey: `cancel-request-${order.orderNumber}`,
      subject: 'Cancellation Request Submitted',
      message: 'Customer requested cancellation while payment is under verification. Review in Payments.',
      severity: 'CRITICAL',
      orderId: order.id,
      orderNumber: order.orderNumber,
      amountPaise: order.totalPaise,
      city: order.shippingAddress?.city || null,
      state: order.shippingAddress?.stateName || null,
      exceptionFlag: 'Post-UTR Cancel Request',
      linkUrl: '/admin/payments',
      metadata: { isTestOrder: Boolean(order.isTestOrder) },
    }).catch(() => {});

    try {
      const { NotificationService } = await import('@/lib/notification-service');
      NotificationService.scheduleImmediateOutboxFlush(order.orderNumber);
    } catch {
      // Cron sweeper guarantees retry
    }

    return NextResponse.json({
      success: true,
      orderNumber: order.orderNumber,
      cancellationRequestedAt: now.toISOString(),
      message:
        'Cancellation request submitted. Our Bengaluru studio team will verify your payment status and resolve this request.',
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to submit cancellation request.';
    return NextResponse.json({ error: 'Request failed', message: msg }, { status: 400 });
  }
}
