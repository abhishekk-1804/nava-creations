import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { PaymentConfigService, type PaymentInstructionSnapshot } from '@/lib/payment-config-service';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!['SUPER_ADMIN', 'STORE_MANAGER'].includes(session.role)) {
    return NextResponse.json(
      { error: 'Forbidden: Role cannot reissue order payment instructions.' },
      { status: 403 }
    );
  }

  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { reason?: string };
  const cleanReason = String(body.reason || '').trim();
  if (cleanReason.length < 5) {
    return NextResponse.json(
      { error: 'Please provide an audit reason (minimum 5 characters) before reissuing payment instructions.' },
      { status: 400 }
    );
  }

  const order = await prisma.order.findFirst({
    where: { OR: [{ id }, { orderNumber: id }] },
    include: { payments: { orderBy: { createdAt: 'desc' } } },
  });
  if (!order) {
    return NextResponse.json({ error: 'Order not found.' }, { status: 404 });
  }

  const latestPayment = order.payments[0];
  if (
    order.paymentState === 'paid' ||
    latestPayment?.status === 'VERIFIED' ||
    order.status === 'CANCELLED' ||
    order.status === 'DELIVERED'
  ) {
    return NextResponse.json(
      { error: 'Payment instructions can only be reissued for unpaid active orders.' },
      { status: 409 }
    );
  }

  const prevSnapshot =
    (order.paymentInstructionSnapshot as unknown as PaymentInstructionSnapshot | null) || null;
  const freshSnapshot = await PaymentConfigService.buildSnapshotForOrder(order.paymentMethod);

  const history = [...(prevSnapshot?.previousSnapshots || [])];
  if (prevSnapshot) {
    history.push({
      upiVpa: prevSnapshot.upiVpa,
      bankAccountNumber: prevSnapshot.bankAccountNumber,
      capturedAt: prevSnapshot.capturedAt,
      retiredAt: new Date().toISOString(),
    });
  }

  const nextSnapshot: PaymentInstructionSnapshot = {
    ...freshSnapshot,
    reissuedCount: (prevSnapshot?.reissuedCount ?? 0) + 1,
    reissueReason: cleanReason,
    reissuedAt: new Date().toISOString(),
    previousSnapshots: history,
  };

  await prisma.order.update({
    where: { id: order.id },
    data: {
      paymentConfigVersionId: freshSnapshot.versionId,
      paymentInstructionSnapshot: nextSnapshot as never,
    },
  });

  if (latestPayment) {
    await prisma.payment.update({
      where: { id: latestPayment.id },
      data: { paymentConfigVersionId: freshSnapshot.versionId },
    });
  }

  await prisma.auditLog
    .create({
      data: {
        userId: session.userId,
        action: 'PAYMENT_INSTRUCTIONS_REISSUED',
        entity: 'Order',
        entityId: order.orderNumber,
        oldValues: prevSnapshot
          ? { upiVpa: prevSnapshot.upiVpa, versionNumber: prevSnapshot.versionNumber }
          : undefined,
        newValues: {
          orderNumber: order.orderNumber,
          upiVpa: nextSnapshot.upiVpa,
          versionNumber: nextSnapshot.versionNumber,
          reissuedCount: nextSnapshot.reissuedCount,
          reason: cleanReason,
          actorRole: session.role,
        },
      },
    })
    .catch(() => {});

  return NextResponse.json({
    success: true,
    snapshot: nextSnapshot,
    message: `Payment instructions reissued for ${order.orderNumber} using active config v${nextSnapshot.versionNumber ?? 1}.`,
  });
}
