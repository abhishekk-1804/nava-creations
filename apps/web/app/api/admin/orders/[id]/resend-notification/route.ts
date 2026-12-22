import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { authRateLimiter } from '@/lib/rate-limiter';
import { OrderService } from '@/lib/order-service';
import {
  NotificationService,
  type NotificationChannel,
  type NotificationEventType,
} from '@/lib/notification-service';

const ALLOWED_RESEND_ROLES = new Set(['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR']);

function inferEventForOrder(order: {
  status: string;
  paymentState?: string | null;
  paymentMethod: string;
}): NotificationEventType {
  const status = String(order.status || '').toUpperCase();
  const paymentState = String(order.paymentState || '').toLowerCase();
  const method = String(order.paymentMethod || '').toUpperCase();

  if (status === 'DELIVERED') return 'ORDER_DELIVERED';
  if (status === 'SHIPPED' || status === 'OUT_FOR_DELIVERY') return 'ORDER_DISPATCHED';
  if (status === 'CANCELLED') return 'ORDER_CANCELLED';
  if (paymentState === 'under_review') {
    return 'PAYMENT_UTR_SUBMITTED';
  }
  if (method === 'COD' && (status === 'PAYMENT_CONFIRMED' || status === 'PROCESSING' || status === 'CONFIRMED')) {
    return 'ORDER_CREATED_COD_CONFIRMED';
  }
  if (
    (status === 'PENDING_PAYMENT' ||
      status === 'PAYMENT_PENDING' ||
      status === 'AWAITING_PAYMENT_VERIFICATION') &&
    paymentState !== 'paid'
  ) {
    return 'ORDER_CREATED_UPI_PENDING';
  }
  return 'PAYMENT_VERIFIED_CONFIRMED';
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!ALLOWED_RESEND_ROLES.has(session.role)) {
    return NextResponse.json(
      { error: 'Forbidden: Role cannot trigger customer order notifications.' },
      { status: 403 }
    );
  }

  const { id } = await params;
  const limitKey = `admin_notif_resend:${session.userId}:${id}`;
  const rateCheck = await authRateLimiter.checkDistributed(limitKey, 5, 300);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      {
        error: 'Too many notification resend attempts. Please wait a few minutes before retrying.',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(Math.max(1, rateCheck.resetInSeconds)) },
      }
    );
  }
  await authRateLimiter.recordFailure(limitKey, 300);

  const order = await OrderService.getAdminOrder(id);
  if (!order) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    channel?: string;
    eventType?: string;
  };

  const reqChannel = String(body.channel || 'EMAIL').trim().toUpperCase();
  const channels: NotificationChannel[] =
    reqChannel === 'ALL'
      ? ['EMAIL', 'WHATSAPP', 'SMS']
      : reqChannel === 'WHATSAPP'
      ? ['WHATSAPP']
      : reqChannel === 'SMS'
      ? ['SMS']
      : ['EMAIL'];

  const targetEvent = body.eventType
    ? (String(body.eventType).trim().toUpperCase() as NotificationEventType)
    : inferEventForOrder(order);

  const dispatched = await NotificationService.dispatchLifecycleNotification(targetEvent, order, {
    channels,
    forceResend: true,
    hasSubmittedPaymentProof: Boolean(order.payment?.claimedUtr || order.payment?.verifiedTransactionId),
  });

  await prisma.auditLog
    .create({
      data: {
        userId: session.userId,
        action: 'ORDER_NOTIFICATION_RESENT',
        entity: 'Order',
        entityId: order.id,
        newValues: {
          orderNumber: order.orderNumber,
          actorRole: session.role,
          eventType: targetEvent,
          channels,
          statuses: dispatched.map((d) => ({
            channel: d.channel,
            status: d.status,
            provider: d.provider || null,
          })),
        },
      },
    })
    .catch(() => {});

  const logs = await NotificationService.getOrderNotificationLogs(order.orderNumber);
  const sentCount = dispatched.filter((d) => d.status === 'SENT').length;
  const capturedCount = dispatched.filter((d) => d.status === 'TEST_CAPTURED').length;
  const skippedCount = dispatched.filter((d) => d.status === 'SKIPPED_UNCONFIGURED').length;

  let summaryMessage = 'No customer email or phone number was available for that channel.';
  if (sentCount > 0) {
    summaryMessage = `Notification dispatched (${sentCount} sent).`;
  } else if (capturedCount > 0) {
    summaryMessage = `Captured safely in isolated test mode (${capturedCount} captured; no live email sent).`;
  } else if (skippedCount > 0) {
    summaryMessage =
      'Messaging provider is not configured in environment variables (recorded honestly as Not Configured — preview saved).';
  } else if (dispatched.some((d) => d.status === 'FAILED')) {
    summaryMessage = 'Provider returned an error during notification delivery. See row details below.';
  }

  return NextResponse.json({
    success: true,
    message: summaryMessage,
    dispatched,
    logs,
  });
}
