import { NextRequest, NextResponse } from 'next/server';
import { OrderService } from '@/lib/order-service';
import { NotificationService } from '@/lib/notification-service';
import { SettingsService } from '@/lib/settings-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const { orderNumber } = await params;
    const cleanOrderNumber = (orderNumber || '').trim().toUpperCase();

    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      const isAdmin = Boolean(await verifyAdminSession(request));
      if (isAdmin) {
        return NextResponse.json(
          { error: 'Not Found', message: 'Order not found.' },
          { status: 404 }
        );
      }
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const access = await authorizeOrderApiRequest(request, order, {
      requiredScope: 'FULL',
      isMutation: false,
    });
    if (!access.authorized) {
      return NextResponse.json(
        {
          error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized',
          message:
            access.statusCode === 403
              ? 'You do not have permission to view this order status.'
              : 'Authentication required.',
        },
        { status: access.statusCode }
      );
    }

    // Determine normalized statuses
    const paymentStatus =
      order.payment?.status === 'VERIFIED'
        ? 'PAID'
        : order.status === 'PAYMENT_CONFIRMED' || order.status === 'PROCESSING' || order.status === 'SHIPPED' || order.status === 'DELIVERED'
        ? 'PAID'
        : order.payment?.status || 'AWAITING_PAYMENT';

    // Map orderStatus to friendly display / shipment state
    let shipmentStatus = 'PREPARING';
    if (order.status === 'SHIPPED' || order.status === 'OUT_FOR_DELIVERY') {
      shipmentStatus = 'DISPATCHED';
    } else if (order.status === 'DELIVERED') {
      shipmentStatus = 'DELIVERED';
    } else if (order.status === 'PAYMENT_CONFIRMED' || order.status === 'PROCESSING') {
      shipmentStatus = 'READY_TO_SHIP';
    }

    // Non-PII notification delivery statuses
    const notificationLogs = await NotificationService.getOrderNotificationLogs(cleanOrderNumber);
    const notifications = notificationLogs.map((n) => ({
      channel: n.channel,
      eventType: n.eventType,
      status: n.status,
      sentAt: n.sentAt,
      whatsappShareUrl: n.whatsappShareUrl,
    }));

    // Strictly non-PII response for secure public / guest polling
    const settings = await SettingsService.getSettings();
    const fallbackExpiry = new Date(
      new Date(order.createdAt).getTime() + settings.paymentWindowMinutes * 60 * 1000
    );
    const reservationExpiresAt = order.reservationExpiresAt
      ? new Date(order.reservationExpiresAt)
      : fallbackExpiry;
    const isAmountMismatch =
      Boolean(order.payment?.amountPaise && order.payment.amountPaise !== order.totalPaise) ||
      order.paymentState === 'amount_mismatch';

    return NextResponse.json(
      {
        orderNumber: order.orderNumber,
        paymentStatus,
        paymentState: order.paymentState || (paymentStatus === 'PAID' ? 'paid' : 'pending'),
        orderStatus: order.status,
        shipmentStatus,
        courierName: order.payment?.courierAwb ? 'BlueDart Express' : null,
        trackingNumber: order.payment?.courierAwb || null,
        paidAt: order.payment?.verifiedAt ? order.payment.verifiedAt.toISOString() : null,
        reservationExpiresAt: reservationExpiresAt.toISOString(),
        timerPausedAt: order.timerPausedAt ? new Date(order.timerPausedAt).toISOString() : null,
        isAmountMismatch,
        notifications,
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store, max-age=0',
        },
      }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Failed to retrieve payment status.';
    return NextResponse.json(
      { error: 'Internal Server Error', message },
      { status: 500 }
    );
  }
}
