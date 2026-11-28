import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { OrderService } from '@/lib/order-service';
import { assertOrderActionAllowed, OrderActionForbiddenError } from '@/lib/orders/fulfilment-rules';

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.role === 'CATALOG_EDITOR') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    orderNumbers?: string[];
    action?: 'MARK_PACKED';
  };

  const orderNumbers = Array.isArray(body.orderNumbers)
    ? body.orderNumbers.map((x) => String(x).trim()).filter(Boolean).slice(0, 50)
    : [];

  if (orderNumbers.length === 0 || body.action !== 'MARK_PACKED') {
    return NextResponse.json({ error: 'orderNumbers and action=MARK_PACKED required' }, { status: 400 });
  }

  const results: Array<{ orderNumber: string; ok: boolean; reason?: string }> = [];

  for (const orderNumber of orderNumbers) {
    const order = await OrderService.getAdminOrder(orderNumber);
    if (!order) {
      results.push({ orderNumber, ok: false, reason: 'Not found' });
      continue;
    }
    try {
      assertOrderActionAllowed({
        order,
        targetStatus: 'PROCESSING',
        actorRole: session.role,
        approverRoles: ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR'],
      });
      await OrderService.updateOrderStatus(orderNumber, 'PROCESSING');
      await prisma.auditLog
        .create({
          data: {
            userId: session.userId && session.userId !== 'dev-store-manager' ? session.userId : null,
            action: 'ORDER_BULK_MARK_PACKED',
            entity: 'Order',
            entityId: orderNumber,
            newValues: { status: 'PROCESSING', actorRole: session.role } as never,
          },
        })
        .catch(() => {});
      results.push({ orderNumber, ok: true });
    } catch (err) {
      results.push({
        orderNumber,
        ok: false,
        reason: err instanceof OrderActionForbiddenError ? err.message : 'Transition blocked',
      });
    }
  }

  return NextResponse.json({
    success: true,
    updatedCount: results.filter((r) => r.ok).length,
    results,
  });
}
