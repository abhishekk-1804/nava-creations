import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { getHumanOrderStatus } from '@/lib/orders/fulfilment-rules';

const ALLOWED_EXPORT_ROLES = new Set(['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR']);

function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!ALLOWED_EXPORT_ROLES.has(session.role)) {
    return NextResponse.json({ error: 'Forbidden: Role cannot export orders CSV.' }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    orderIds?: string[];
    status?: string;
  };

  const orderIds = Array.isArray(body.orderIds)
    ? body.orderIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];

  const orders = await prisma.order.findMany({
    where: {
      ...(orderIds.length > 0 ? { id: { in: orderIds } } : {}),
      ...(body.status && body.status !== 'ALL' ? { status: body.status as any } : {}),
    },
    include: {
      payments: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
    orderBy: { createdAt: 'desc' },
    take: 500,
  });

  await prisma.auditLog.create({
    data: {
      userId: session.userId,
      action: 'ORDERS_CSV_EXPORT',
      entity: 'ORDER',
      entityId: orderIds.length > 0 ? orderIds.slice(0, 3).join(',') : 'FILTERED_BATCH',
      newValues: {
        exportedCount: orders.length,
        statusFilter: body.status || 'ALL',
      },
    },
  });

  const headers = [
    'Order Number',
    'Created (IST)',
    'Status',
    'Payment Method',
    'Payment State',
    'Total (INR)',
    'Recipient',
    'City',
    'Pincode',
    'Courier AWB',
    'Verified UTR / Ref',
  ];

  const rows = orders.map((o) => {
    const p = o.payments[0];
    const addr = (o.shippingAddress || {}) as Record<string, string>;
    const istDate = new Date(o.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });
    const cols = [
      o.orderNumber,
      istDate,
      getHumanOrderStatus(o.status, o.paymentState),
      o.paymentMethod,
      o.paymentState,
      (o.totalPaise / 100).toFixed(2),
      addr.name || '',
      addr.city || '',
      addr.postalCode || '',
      p?.courierAwb || '',
      p?.verifiedTransactionId || p?.claimedUtr || '',
    ];
    return cols.map(sanitizeCsvCell).join(',');
  });

  const csv = [headers.map(sanitizeCsvCell).join(','), ...rows].join('\r\n');
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="nava-orders-export.csv"',
    },
  });
}
