import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';

export type CustomerSegmentKey =
  | 'ALL'
  | 'VIP_HIGH_VALUE'
  | 'REPEAT_BUYERS'
  | 'NEW_FIRST_TIME'
  | 'COD_ONLY'
  | 'AT_RISK_LAPSED';

function csvSafeCell(value: unknown): string {
  const raw = String(value ?? '');
  const guarded = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replace(/"/g, '""')}"`;
}

function classifyCustomerSegments(
  orders: Array<{
    totalPaise: number;
    status: string;
    paymentState: string;
    paymentMethod: string;
    isTestOrder: boolean;
    createdAt: Date;
  }>,
  nowMs: number
): {
  verifiedOrdersCount: number;
  verifiedSpendPaise: number;
  lastOrderAt: string | null;
  segments: CustomerSegmentKey[];
  primarySegment: CustomerSegmentKey;
} {
  const validOrders = orders.filter(
    (o) =>
      !o.isTestOrder &&
      o.status !== 'CANCELLED' &&
      !['failed', 'expired', 'refunded'].includes(o.paymentState)
  );

  const verifiedSpendPaise = validOrders.reduce((s, o) => s + o.totalPaise, 0);
  const sortedDates = validOrders
    .map((o) => o.createdAt.getTime())
    .sort((a, b) => b - a);
  const lastMs = sortedDates[0] ?? null;

  const segments: CustomerSegmentKey[] = [];
  if (verifiedSpendPaise >= 1500000 || validOrders.length >= 3) {
    segments.push('VIP_HIGH_VALUE');
  }
  if (validOrders.length >= 2) {
    segments.push('REPEAT_BUYERS');
  }
  if (validOrders.length <= 1) {
    segments.push('NEW_FIRST_TIME');
  }
  if (validOrders.length >= 1 && validOrders.every((o) => o.paymentMethod === 'COD')) {
    segments.push('COD_ONLY');
  }
  if (validOrders.length >= 1 && lastMs !== null && nowMs - lastMs > 90 * 86_400_000) {
    segments.push('AT_RISK_LAPSED');
  }

  const primarySegment: CustomerSegmentKey = segments.includes('VIP_HIGH_VALUE')
    ? 'VIP_HIGH_VALUE'
    : segments.includes('REPEAT_BUYERS')
    ? 'REPEAT_BUYERS'
    : segments.includes('AT_RISK_LAPSED')
    ? 'AT_RISK_LAPSED'
    : segments.includes('COD_ONLY')
    ? 'COD_ONLY'
    : 'NEW_FIRST_TIME';

  return {
    verifiedOrdersCount: validOrders.length,
    verifiedSpendPaise,
    lastOrderAt: lastMs ? new Date(lastMs).toISOString() : null,
    segments,
    primarySegment,
  };
}

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.role === 'CATALOG_EDITOR') {
    return NextResponse.json(
      { error: 'Forbidden: Customer records are restricted to operations and management roles.' },
      { status: 403 }
    );
  }

  const sp = request.nextUrl.searchParams;
  const includeTestData = sp.get('includeTestData') === 'true';
  const search = (sp.get('search') || '').trim();
  const segment = ((sp.get('segment') || 'ALL').toUpperCase() as CustomerSegmentKey);
  const exportMode = sp.get('export') === 'csv';
  const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(sp.get('pageSize') || '50', 10) || 50));

  const whereClause: Record<string, unknown> = {
    role: 'CUSTOMER',
  };

  if (!includeTestData) {
    whereClause.isTest = false;
    whereClause.NOT = [
      { name: { startsWith: 'zz-test-', mode: 'insensitive' } },
      { email: { startsWith: 'zz-test-', mode: 'insensitive' } },
    ];
  }

  if (search) {
    whereClause.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { email: { contains: search, mode: 'insensitive' } },
      { phone: { contains: search, mode: 'insensitive' } },
    ];
  }

  const allCustomers = await prisma.user.findMany({
    where: whereClause as never,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      isActive: true,
      isTest: true,
      createdAt: true,
      orders: {
        select: {
          totalPaise: true,
          status: true,
          paymentState: true,
          paymentMethod: true,
          isTestOrder: true,
          createdAt: true,
        },
      },
    },
  });

  const nowMs = Date.now();
  const enriched = allCustomers.map((c) => {
    const seg = classifyCustomerSegments(c.orders, nowMs);
    return {
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      isActive: c.isActive,
      isTest: c.isTest,
      ordersCount: seg.verifiedOrdersCount,
      verifiedSpendPaise: seg.verifiedSpendPaise,
      lastOrderAt: seg.lastOrderAt,
      segments: seg.segments,
      primarySegment: seg.primarySegment,
      createdAt: c.createdAt.toISOString(),
    };
  });

  const segmentCounts: Record<CustomerSegmentKey, number> = {
    ALL: enriched.length,
    VIP_HIGH_VALUE: enriched.filter((c) => c.segments.includes('VIP_HIGH_VALUE')).length,
    REPEAT_BUYERS: enriched.filter((c) => c.segments.includes('REPEAT_BUYERS')).length,
    NEW_FIRST_TIME: enriched.filter((c) => c.segments.includes('NEW_FIRST_TIME')).length,
    COD_ONLY: enriched.filter((c) => c.segments.includes('COD_ONLY')).length,
    AT_RISK_LAPSED: enriched.filter((c) => c.segments.includes('AT_RISK_LAPSED')).length,
  };

  const filtered =
    segment === 'ALL'
      ? enriched
      : enriched.filter((c) => c.segments.includes(segment));

  if (exportMode) {
    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'CUSTOMERS_SEGMENT_EXPORTED',
          entity: 'Customer',
          entityId: segment,
          newValues: { segment, count: filtered.length, actorRole: session.role },
        },
      })
      .catch(() => {});

    const header = [
      'Name',
      'Email',
      'Phone',
      'Segment',
      'VerifiedOrders',
      'VerifiedSpendINR',
      'LastOrderDate',
      'JoinedDate',
    ].join(',');
    const lines = filtered.map((c) =>
      [
        csvSafeCell(c.name || 'Customer'),
        csvSafeCell(c.email || ''),
        csvSafeCell(c.phone || ''),
        csvSafeCell(c.primarySegment),
        csvSafeCell(c.ordersCount),
        csvSafeCell((c.verifiedSpendPaise / 100).toFixed(2)),
        csvSafeCell(c.lastOrderAt || ''),
        csvSafeCell(c.createdAt),
      ].join(',')
    );
    const csv = [header, ...lines].join('\n');
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="nava-customers-${segment.toLowerCase()}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return NextResponse.json({
    success: true,
    customers: paged,
    segmentCounts,
    totalCount,
    page: safePage,
    pageSize,
    totalPages,
  });
}
