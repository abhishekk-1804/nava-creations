import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { ADMIN_ACTIVITY_ALLOWLIST, describeAdminActivity } from '@/lib/activity-allowlist';
import { humanizeRole } from '@/lib/human-labels';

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
  const mode = sp.get('mode') === 'funnel' ? 'funnel' : 'admin';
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
  if (mode === 'funnel') {
    where.entity = 'FUNNEL_EVENT';
  } else {
    where.action = { in: [...ADMIN_ACTIVITY_ALLOWLIST] };
    if (entity && entity !== 'ALL') {
      where.AND = [{ entity }, { entity: { not: 'FUNNEL_EVENT' } }];
    } else {
      where.entity = { not: 'FUNNEL_EVENT' };
    }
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
      const roleSuffix =
        l.user?.role || (newVals?.actorRole ? String(newVals.actorRole) : '');
      const baseActor =
        l.user?.name ||
        l.user?.email ||
        (newVals?.actorRole ? humanizeRole(String(newVals.actorRole)) : l.userId || 'Studio System');
      const actorLabel =
        roleSuffix && !baseActor.includes('(')
          ? `${baseActor} (${humanizeRole(roleSuffix)})`
          : baseActor;
      return {
        id: l.id,
        entity: l.entity,
        entityId: l.entityId,
        action: l.action,
        userId: l.userId,
        actorLabel,
        sentence: describeAdminActivity({
          action: l.action,
          entity: l.entity,
          entityId: l.entityId,
          newValues: newVals,
        }),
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
