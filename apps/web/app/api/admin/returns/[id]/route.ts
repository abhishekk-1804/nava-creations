import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';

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
    const body = await request.json().catch(() => ({}));
    const newStatus = body.status as 'APPROVED' | 'REJECTED';
    const notes = (body.notes || '').trim();

    if (!['APPROVED', 'REJECTED'].includes(newStatus)) {
      return NextResponse.json({ error: 'Status must be APPROVED or REJECTED' }, { status: 400 });
    }

    const returnReq = await prisma.returnRequest.findUnique({
      where: { id },
      include: { order: true },
    });

    if (!returnReq) {
      return NextResponse.json({ error: 'Return request not found' }, { status: 404 });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const res = await tx.returnRequest.update({
        where: { id },
        data: {
          status: newStatus,
          shippingCarrier: notes ? `Admin Notes: ${notes}` : undefined,
        },
      });

      // If rejected and no other active return exists, order status can revert to DELIVERED
      if (newStatus === 'REJECTED') {
        const remainingActive = await tx.returnRequest.findFirst({
          where: {
            orderId: returnReq.orderId,
            id: { not: id },
            status: { in: ['REQUESTED', 'APPROVED'] },
          },
        });
        if (!remainingActive) {
          await tx.order.update({
            where: { id: returnReq.orderId },
            data: { status: 'DELIVERED' },
          });
        }
      }

      // Safe foreign key lookup for AuditLog
      let auditUserId: string | null = null;
      if (session.userId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(session.userId)) {
        const u = await tx.user.findUnique({ where: { id: session.userId }, select: { id: true } });
        if (u) auditUserId = u.id;
      }

      await tx.auditLog.create({
        data: {
          userId: auditUserId,
          action: `RETURN_${newStatus}`,
          entity: 'ReturnRequest',
          entityId: id,
          oldValues: { status: returnReq.status },
          newValues: {
            status: newStatus,
            orderNumber: returnReq.order.orderNumber,
            notes,
            adminUserId: session.userId,
          },
        },
      });

      return res;
    });

    return NextResponse.json({
      success: true,
      returnRequest: updated,
      message: `Return request ${newStatus.toLowerCase()} successfully.`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update return request';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
