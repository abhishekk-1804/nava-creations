import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { OrderService, OrderDto } from '@/lib/order-service';
import { SettingsService } from '@/lib/settings-service';
import { assertOrderActionAllowed, OrderActionForbiddenError } from '@/lib/orders/fulfilment-rules';
import { prisma } from '@nava/db';
import { OrderStatus } from '@nava/domain';
import { ValidationError, NotFoundError } from '@nava/shared';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await params;
  const order = await OrderService.getAdminOrder(id);
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }

  return NextResponse.json({ success: true, order: OrderService.sanitizeOrder(order) });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json();

    if (!body.status && !body.courierAwb && !body.rtoAwb && typeof body.isTestOrder !== 'boolean') {
      return NextResponse.json(
        { error: 'No update fields provided' },
        { status: 400 }
      );
    }

    const order = await OrderService.getAdminOrder(id);
    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    if (typeof body.isTestOrder === 'boolean') {
      const updated = await OrderService.setTestOrderFlag(
        order.orderNumber,
        body.isTestOrder,
        session.userId
      );
      return NextResponse.json({
        success: true,
        order: OrderService.sanitizeOrder(updated),
        message: body.isTestOrder
          ? 'Order marked as test order (excluded from studio analytics).'
          : 'Order unmarked as test order (included in studio analytics).',
      });
    }

    const targetStatus = (body.status as OrderStatus) || order.status;

    const settings = await SettingsService.getSettings();
    const approverRoles = settings.paymentApproverRoles?.length
      ? settings.paymentApproverRoles
      : ['SUPER_ADMIN', 'STORE_MANAGER'];

    if (targetStatus === 'PAYMENT_CONFIRMED' && settings.require2faForApprovers && !session.totpVerifiedAt) {
      return NextResponse.json(
        { error: '2FA_REQUIRED', message: 'Two-factor authentication is required for payment approvers.' },
        { status: 403 }
      );
    }

    assertOrderActionAllowed({
      order,
      targetStatus,
      actorRole: session.role,
      approverRoles,
      bankReference: body.bankReference,
      reason: body.reason,
      courierAwb: body.courierAwb,
    });

    let updated: OrderDto;
    if (targetStatus === 'CANCELLED') {
      updated = await OrderService.rejectPayment(order.orderNumber, {
        reason: body.reason || 'Admin cancelled order',
        rejectedByUserId: session.userId,
        eventType: 'ORDER_CANCELLED',
      });
    } else {
      updated = await OrderService.updateOrderStatus(order.orderNumber, targetStatus, {
        courierAwb: body.courierAwb,
        courierName: body.courierName,
        rtoAwb: body.rtoAwb,
        updatedBy: session.userId,
        reason: body.reason,
      });

      if (targetStatus === 'PAYMENT_CONFIRMED' && order.status !== 'PAYMENT_CONFIRMED') {
        await prisma.auditLog.create({
          data: {
            userId: session.userId,
            action: 'ORDER_MANUAL_MARK_PAID',
            entity: 'ORDER',
            entityId: order.id,
            newValues: {
              orderNumber: order.orderNumber,
              bankReference: body.bankReference,
              reason: body.reason,
            },
          },
        });
      }
    }

    return NextResponse.json({
      success: true,
      order: OrderService.sanitizeOrder(updated),
      message: 'Order updated successfully',
    });
  } catch (err: unknown) {
    if (err instanceof OrderActionForbiddenError) {
      return NextResponse.json({ error: 'Forbidden', message: err.message }, { status: 403 });
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: 'Order not found', message: err.message }, { status: 404 });
    }
    const message = err instanceof Error ? err.message : 'Failed to update order';
    return NextResponse.json({ error: 'Failed to update order', message }, { status: 400 });
  }
}

export const PUT = PATCH;
