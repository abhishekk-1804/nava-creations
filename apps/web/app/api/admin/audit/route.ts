import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { humanizeAuditEntity, humanizeRole } from '@/lib/human-labels';

function describeAuditAction(
  action: string,
  entity: string,
  entityId: string,
  newValues: Record<string, unknown> | null
): string {
  const actor = newValues?.actorRole ? `(${humanizeRole(String(newValues.actorRole))})` : '';
  switch (action) {
    case 'PAYMENT_VERIFIED':
      return `Verified payment for ${entityId} with bank ref ${String(newValues?.verifiedTransactionId || 'recorded')} ${actor}`.trim();
    case 'PAYMENT_REJECTED':
      return `Rejected payment claim for ${entityId}: ${String(newValues?.reason || 'no reason')} ${actor}`.trim();
    case 'ORDER_MANUAL_MARK_PAID':
      return `Manually marked order ${entityId} as paid (ref: ${String(newValues?.bankReference || 'n/a')}) ${actor}`.trim();
    case 'ORDER_SHIPPED':
      return `Marked order ${entityId} as shipped (tracking: ${String(newValues?.trackingNumber || 'recorded')}) ${actor}`.trim();
    case 'ORDER_DELIVERED':
      return `Marked order ${entityId} as delivered ${actor}`.trim();
    case 'STORE_STATUS_CHANGED':
      return `Changed store status to ${String(newValues?.storeStatus || 'updated').toLowerCase()} ${actor}`.trim();
    case 'SETTINGS_UPDATED':
      return `Updated studio settings ${actor}`.trim();
    case 'ORDERS_CSV_EXPORT':
      return `Exported ${String(newValues?.exportedCount ?? '')} orders to CSV ${actor}`.trim();
    case 'FUNNEL_EVENT':
      return `Storefront event: ${entityId}`;
    default:
      return `${action.replace(/_/g, ' ').toLowerCase()} on ${humanizeAuditEntity(entity)} (${entityId}) ${actor}`.trim();
  }
}

function escapeCsvCell(val: unknown): string {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const entity = sp.get('entity') || undefined;
  const mode = sp.get('mode') || 'admin'; // admin | funnel | all
  const person = (sp.get('person') || '').trim();
  const dateFrom = sp.get('dateFrom') || '';
  const dateTo = sp.get('dateTo') || '';
  const page = Math.max(1, Number(sp.get('page') || 1));
  const limit = Math.min(100, Math.max(1, Number(sp.get('limit') || 25)));
  const format = sp.get('format');

  if (format === 'csv' && session.role !== 'SUPER_ADMIN') {
    return NextResponse.json(
      { error: 'Forbidden', message: 'Only SUPER_ADMIN may export audit logs.' },
      { status: 403 }
    );
  }

  const where: Record<string, unknown> = {};
  if (entity && entity !== 'ALL') {
    where.entity = entity;
  } else if (mode === 'admin') {
    where.action = { not: 'FUNNEL_EVENT' };
  } else if (mode === 'funnel') {
    where.action = 'FUNNEL_EVENT';
  }

  if (dateFrom || dateTo) {
    const createdAt: Record<string, Date> = {};
    if (dateFrom) createdAt.gte = new Date(`${dateFrom}T00:00:00+05:30`);
    if (dateTo) createdAt.lte = new Date(`${dateTo}T23:59:59+05:30`);
    where.createdAt = createdAt;
  }

  const [total, rawLogs] = await Promise.all([
    prisma.auditLog.count({ where: where as never }),
    prisma.auditLog.findMany({
      where: where as never,
      include: { user: { select: { name: true, email: true, role: true } } },
      orderBy: { createdAt: 'desc' },
      skip: format === 'csv' ? 0 : (page - 1) * limit,
      take: format === 'csv' ? 500 : limit,
    }),
  ]);

  const mapped = rawLogs
    .map((l) => {
      const newVals = (l.newValues as Record<string, unknown> | null) ?? null;
      const actorLabel =
        l.user?.name ||
        l.user?.email ||
        (newVals?.actorRole ? String(newVals.actorRole) : l.userId || 'System');
      return {
        id: l.id,
        entity: l.entity,
        entityId: l.entityId,
        action: l.action,
        userId: l.userId,
        actorLabel,
        sentence: describeAuditAction(l.action, l.entity, l.entityId, newVals),
        oldValues: l.oldValues,
        newValues: newVals,
        createdAt: l.createdAt.toISOString(),
      };
    })
    .filter((row) =>
      person ? row.actorLabel.toLowerCase().includes(person.toLowerCase()) : true
    );

  if (format === 'csv') {
    const header = ['Timestamp (IST)', 'Actor', 'Area', 'Action', 'Reference ID', 'Summary'];
    const lines = [
      header.map(escapeCsvCell).join(','),
      ...mapped.map((r) =>
        [
          new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
          r.actorLabel,
          r.entity,
          r.action,
          r.entityId,
          r.sentence,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    return new NextResponse(lines.join('\n'), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="nava-audit-log.csv"',
      },
    });
  }

  return NextResponse.json({
    success: true,
    total,
    page,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    logs: mapped,
  });
}
