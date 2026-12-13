import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService } from '@/lib/settings-service';

export interface CollisionOrderEntry {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  amountPaise: number;
  orderStatus: string;
  paymentState: string;
  paymentStatus: string;
  claimedUtr: string;
  verifiedTransactionId: string | null;
  claimSubmittedAt: string;
  paymentConfigVersionId: string | null;
  configVersionNumber: number | null;
  beneficiaryVpa: string | null;
  collisionFlag: string | null;
  collisionResolutionStatus: string | null;
  collisionResolutionReason: string | null;
  collisionResolvedAt: string | null;
}

export interface CollisionGroupDto {
  reference: string;
  affectedOrderNumbers: string[];
  unresolvedCount: number;
  entries: CollisionOrderEntry[];
  reviewHistory: Array<{
    action: string;
    entityId: string;
    createdAt: string;
    note: string;
  }>;
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rows = await prisma.payment.findMany({
    where: {
      OR: [
        { collisionFlag: 'DUPLICATE_RRN_COLLISION' },
        { isDuplicateClaim: true },
      ],
      claimedUtr: { not: null },
    },
    include: {
      order: {
        select: {
          id: true,
          orderNumber: true,
          totalPaise: true,
          status: true,
          paymentState: true,
          paymentConfigVersionId: true,
          paymentInstructionSnapshot: true,
          createdAt: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  if (rows.length === 0) {
    return NextResponse.json({ success: true, groups: [] });
  }

  const orderIds = Array.from(new Set(rows.map((r) => r.orderId)));
  const paymentIds = rows.map((r) => r.id);
  const logs = await prisma.auditLog.findMany({
    where: {
      OR: [
        { entity: 'Order', entityId: { in: orderIds } },
        { entity: 'Payment', entityId: { in: paymentIds } },
      ],
    },
    orderBy: { createdAt: 'desc' },
    take: 150,
  });

  const groupsMap = new Map<string, CollisionGroupDto>();

  for (const row of rows) {
    const ref = (row.claimedUtr || '').trim().toUpperCase();
    if (!ref) continue;
    const snap = row.order.paymentInstructionSnapshot as
      | { versionNumber?: number | null; upiVpa?: string | null }
      | null;

    if (!groupsMap.has(ref)) {
      groupsMap.set(ref, {
        reference: ref,
        affectedOrderNumbers: [],
        unresolvedCount: 0,
        entries: [],
        reviewHistory: [],
      });
    }
    const g = groupsMap.get(ref)!;
    if (!g.affectedOrderNumbers.includes(row.order.orderNumber)) {
      g.affectedOrderNumbers.push(row.order.orderNumber);
    }
    const resolvedDone =
      row.collisionResolutionStatus &&
      row.collisionResolutionStatus !== 'UNRESOLVED';
    if (!resolvedDone) {
      g.unresolvedCount += 1;
    }

    g.entries.push({
      paymentId: row.id,
      orderId: row.orderId,
      orderNumber: row.order.orderNumber,
      amountPaise: row.amountPaise,
      orderStatus: row.order.status,
      paymentState: row.order.paymentState,
      paymentStatus: row.status,
      claimedUtr: ref,
      verifiedTransactionId: row.verifiedTransactionId,
      claimSubmittedAt: (row.claimSubmittedAt || row.updatedAt || row.createdAt).toISOString(),
      paymentConfigVersionId: row.paymentConfigVersionId || row.order.paymentConfigVersionId || null,
      configVersionNumber: snap?.versionNumber ?? null,
      beneficiaryVpa: snap?.upiVpa ?? null,
      collisionFlag: row.collisionFlag,
      collisionResolutionStatus: row.collisionResolutionStatus || 'UNRESOLVED',
      collisionResolutionReason: row.collisionResolutionReason,
      collisionResolvedAt: row.collisionResolvedAt ? row.collisionResolvedAt.toISOString() : null,
    });
  }

  for (const group of groupsMap.values()) {
    const groupOrderIds = new Set(group.entries.map((e) => e.orderId));
    const groupPaymentIds = new Set(group.entries.map((e) => e.paymentId));
    group.reviewHistory = logs
      .filter((l) => groupOrderIds.has(l.entityId) || groupPaymentIds.has(l.entityId))
      .slice(0, 12)
      .map((l) => {
        const nv = (l.newValues as Record<string, unknown> | null) || {};
        return {
          action: l.action,
          entityId: l.entityId,
          createdAt: l.createdAt.toISOString(),
          note: String(nv.reason || nv.note || nv.decision || l.action),
        };
      });
  }

  return NextResponse.json({
    success: true,
    groups: Array.from(groupsMap.values()),
  });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const settings = await SettingsService.getSettings();
  const allowedApprovers = settings.paymentApproverRoles?.length
    ? settings.paymentApproverRoles
    : ['SUPER_ADMIN', 'STORE_MANAGER'];
  if (!allowedApprovers.includes(session.role)) {
    return NextResponse.json(
      { error: 'Forbidden', message: 'Only Store Owner or Store Manager may resolve RRN collisions.' },
      { status: 403 }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    paymentId?: string;
    orderNumber?: string;
    resolutionStatus?: string;
    reason?: string;
    reconciliationEvidence?: string;
  };

  const cleanReason = String(body.reason || '').trim();
  const cleanEvidence = String(body.reconciliationEvidence || '').trim();
  if (cleanReason.length < 8 || cleanEvidence.length < 4) {
    return NextResponse.json(
      {
        error: 'Validation failed',
        message: 'Provide both a detailed resolution reason (min 8 chars) and bank reconciliation evidence.',
      },
      { status: 422 }
    );
  }

  const allowedResolutionStatuses = [
    'RESOLVED_DIFFERENT_CREDIT',
    'RESOLVED_SAME_PAYER_REJECTED_DUP',
    'RESOLVED_EXCEPTION',
  ];
  const nextResStatus = String(body.resolutionStatus || 'RESOLVED_EXCEPTION').trim().toUpperCase();
  if (!allowedResolutionStatuses.includes(nextResStatus)) {
    return NextResponse.json(
      { error: 'Validation failed', message: 'Unsupported collision resolution status.' },
      { status: 422 }
    );
  }

  const payment = await prisma.payment.findFirst({
    where: body.paymentId
      ? { id: body.paymentId }
      : { order: { orderNumber: String(body.orderNumber || '').trim() } },
    include: { order: { select: { id: true, orderNumber: true } } },
  });
  if (!payment) {
    return NextResponse.json({ error: 'Not found', message: 'Payment record not found.' }, { status: 404 });
  }

  const now = new Date();
  const updated = await prisma.$transaction(async (tx) => {
    const p = await tx.payment.update({
      where: { id: payment.id },
      data: {
        collisionResolutionStatus: nextResStatus,
        collisionResolvedByUserId: session.userId,
        collisionResolvedAt: now,
        collisionResolutionReason: `${cleanReason} [Evidence: ${cleanEvidence}]`,
      },
    });

    await tx.auditLog.create({
      data: {
        userId: session.userId,
        action: 'COLLISION_RESOLVED',
        entity: 'Payment',
        entityId: payment.id,
        oldValues: {
          collisionResolutionStatus: payment.collisionResolutionStatus || 'UNRESOLVED',
        },
        newValues: {
          orderNumber: payment.order.orderNumber,
          resolutionStatus: nextResStatus,
          reason: cleanReason,
          reconciliationEvidence: cleanEvidence,
          resolvedBy: session.userId,
          actorRole: session.role,
          resolvedAt: now.toISOString(),
        },
      },
    });
    return p;
  });

  return NextResponse.json({
    success: true,
    payment: updated,
    message: `Collision status updated to ${nextResStatus} for ${payment.order.orderNumber}.`,
  });
}
