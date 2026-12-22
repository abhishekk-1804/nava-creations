import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { OrderService } from '@/lib/order-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';
import { NotificationService } from '@/lib/notification-service';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  const { orderNumber } = await params;
  const cleanOrderNumber = (orderNumber || '').trim();
  if (!cleanOrderNumber) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const clientIp = resolveClientIp(request).clientIp;
  const rateCheck = await authRateLimiter.checkDistributed(
    `order-email-update:${clientIp}:${cleanOrderNumber.toLowerCase()}`,
    6,
    900
  );
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: 'Too many email update attempts. Please wait a few minutes.' },
      { status: 429, headers: { 'Retry-After': String(Math.max(1, rateCheck.resetInSeconds)) } }
    );
  }

  const order = await OrderService.getOrder(cleanOrderNumber);
  if (!order) {
    const isAdmin = Boolean(await verifyAdminSession(request));
    if (isAdmin) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const access = await authorizeOrderApiRequest(request, order, {
    requiredScope: 'FULL',
    isMutation: true,
  });
  if (!access.authorized) {
    return NextResponse.json(
      {
        error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized',
        message: 'You do not have permission to update this order email.',
      },
      { status: access.statusCode }
    );
  }

  await authRateLimiter.recordFailure(`order-email-update:${clientIp}:${cleanOrderNumber.toLowerCase()}`, 900);

  const body = (await request.json().catch(() => ({}))) as { email?: string };
  const newEmail = String(body.email || '').trim().toLowerCase();
  if (!newEmail || newEmail.length > 160 || !EMAIL_RE.test(newEmail)) {
    return NextResponse.json(
      { error: 'Validation failed', message: 'Please enter a valid email address.' },
      { status: 422 }
    );
  }

  const sup = await NotificationService.isEmailSuppressed(newEmail);
  if (sup.suppressed) {
    return NextResponse.json(
      {
        error: 'EMAIL_SUPPRESSED',
        message: 'That email address previously bounced or declined mail. Please enter a different email address.',
      },
      { status: 422 }
    );
  }

  const updatedShipping = {
    ...(order.shippingAddress || {}),
    email: newEmail,
  };
  const updatedBilling = {
    ...(order.billingAddress || order.shippingAddress || {}),
    email: newEmail,
  };

  await prisma.$transaction(async (tx) => {
    await tx.order.update({
      where: { id: order.id },
      data: {
        shippingAddress: updatedShipping as never,
        billingAddress: updatedBilling as never,
      },
    });
    await tx.auditLog.create({
      data: {
        userId: order.userId || null,
        action: 'ORDER_CONTACT_EMAIL_UPDATED',
        entity: 'Order',
        entityId: order.id,
        newValues: {
          orderNumber: order.orderNumber,
          updatedByScope: access.actorType || 'OWNER',
        },
      },
    });
  });

  const refreshedOrder = await OrderService.getOrder(order.orderNumber);
  if (refreshedOrder) {
    const inferEvent =
      refreshedOrder.status === 'DELIVERED'
        ? 'ORDER_DELIVERED'
        : refreshedOrder.status === 'SHIPPED' || refreshedOrder.status === 'OUT_FOR_DELIVERY'
        ? 'ORDER_DISPATCHED'
        : refreshedOrder.status === 'CANCELLED'
        ? 'ORDER_CANCELLED'
        : refreshedOrder.status === 'AWAITING_PAYMENT_VERIFICATION' || refreshedOrder.paymentState === 'under_review'
        ? 'PAYMENT_UTR_SUBMITTED'
        : refreshedOrder.paymentMethod === 'COD'
        ? 'ORDER_CREATED_COD_CONFIRMED'
        : refreshedOrder.paymentState === 'paid'
        ? 'PAYMENT_VERIFIED_CONFIRMED'
        : 'ORDER_CREATED_UPI_PENDING';

    await NotificationService.dispatchLifecycleNotification(inferEvent, refreshedOrder, {
      channels: ['EMAIL'],
      forceResend: true,
    }).catch(() => {});
  }

  return NextResponse.json(
    {
      success: true,
      email: newEmail,
      message: 'Email updated and order update resent.',
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
