import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService } from '@/lib/settings-service';

type RemittanceAction = 'COLLECTED_BY_COURIER' | 'REMITTED_TO_BANK' | 'RTO_UNCOLLECTED';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const settings = await SettingsService.getSettings();
  const allowedRoles = settings.paymentApproverRoles?.length
    ? settings.paymentApproverRoles
    : ['SUPER_ADMIN', 'STORE_MANAGER'];

  if (!allowedRoles.includes(session.role)) {
    return NextResponse.json(
      { error: 'Forbidden: Only authorized payment approvers can update COD remittance.' },
      { status: 403 }
    );
  }
  if (settings.require2faForApprovers && !session.totpVerifiedAt) {
    return NextResponse.json(
      { error: '2FA_REQUIRED', message: 'Two-factor authentication is required for payment approvers.' },
      { status: 403 }
    );
  }

  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    action?: RemittanceAction;
    remittanceRef?: string;
    remittedPaise?: number;
    reason?: string;
  };

  if (
    body.action !== 'COLLECTED_BY_COURIER' &&
    body.action !== 'REMITTED_TO_BANK' &&
    body.action !== 'RTO_UNCOLLECTED'
  ) {
    return NextResponse.json({ error: 'Invalid COD remittance action.' }, { status: 400 });
  }

  const order = await prisma.order.findUnique({
    where: { id },
    include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } },
  });
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }
  if (order.paymentMethod !== 'COD') {
    return NextResponse.json({ error: 'COD remittance applies only to COD orders.' }, { status: 400 });
  }
  const payment = order.payments[0];
  if (!payment) {
    return NextResponse.json({ error: 'No payment record found for this COD order.' }, { status: 404 });
  }

  const now = new Date();
  if (body.action === 'REMITTED_TO_BANK') {
    const ref = (body.remittanceRef || '').trim();
    if (!ref) {
      return NextResponse.json({ error: 'Courier bank remittance reference is required.' }, { status: 422 });
    }
    const remittedPaise = Number(body.remittedPaise ?? payment.amountPaise);
    if (!Number.isFinite(remittedPaise) || remittedPaise <= 0) {
      return NextResponse.json({ error: 'Valid remittedPaise amount is required.' }, { status: 422 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          codRemittanceStatus: 'REMITTED_TO_BANK',
          codRemittanceRef: ref,
          codRemittedAt: now,
          codRemittedPaise: Math.round(remittedPaise),
          codRemittedByUserId: session.userId,
          status: 'VERIFIED',
          verifiedAt: now,
          verifiedByUserId: session.userId,
          bankReference: ref,
        },
      });
      await tx.order.update({
        where: { id: order.id },
        data: { paymentState: 'paid' },
      });
      await tx.auditLog.create({
        data: {
          userId: session.userId,
          action: 'COD_REMITTANCE_UPDATED',
          entity: 'ORDER',
          entityId: order.id,
          newValues: { action: body.action, remittanceRef: ref, remittedPaise },
        },
      });
    });

    try {
      const { OrderDocumentService } = await import('@/lib/order-document-service');
      await OrderDocumentService.issueOrderDocumentIfEligible(order.orderNumber, {
        issuedByUserId: session.userId,
      });
    } catch (_docErr) {}

    return NextResponse.json({ success: true, codRemittanceStatus: 'REMITTED_TO_BANK' });
  }

  if (body.action === 'RTO_UNCOLLECTED') {
    const reason = (body.reason || '').trim();
    if (!reason) {
      return NextResponse.json({ error: 'A reason is required for RTO uncollected COD.' }, { status: 422 });
    }
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          codRemittanceStatus: 'RTO_UNCOLLECTED',
          status: 'FAILED',
          verificationNotes: reason,
        },
      });
      await tx.order.update({
        where: { id: order.id },
        data: { paymentState: 'failed' },
      });
      await tx.auditLog.create({
        data: {
          userId: session.userId,
          action: 'COD_REMITTANCE_UPDATED',
          entity: 'ORDER',
          entityId: order.id,
          newValues: { action: body.action, reason },
        },
      });
    });

    return NextResponse.json({ success: true, codRemittanceStatus: 'RTO_UNCOLLECTED' });
  }

  // COLLECTED_BY_COURIER
  await prisma.$transaction(async (tx) => {
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        codRemittanceStatus: 'COLLECTED_BY_COURIER',
        collectedAt: now,
      },
    });
    await tx.auditLog.create({
      data: {
        userId: session.userId,
        action: 'COD_REMITTANCE_UPDATED',
        entity: 'ORDER',
        entityId: order.id,
        newValues: { action: body.action },
      },
    });
  });

  return NextResponse.json({ success: true, codRemittanceStatus: 'COLLECTED_BY_COURIER' });
}
