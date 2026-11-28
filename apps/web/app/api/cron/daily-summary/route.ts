import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { prisma } from '@nava/db';
import { OwnerAlertsService } from '@/lib/owner-alerts-service';

function isAuthorized(request: NextRequest): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) return false;
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.substring(7).trim()
    : request.headers.get('x-cron-secret')?.trim() || '';
  if (!token) return false;
  try {
    const a = Buffer.from(token, 'utf8');
    const b = Buffer.from(configuredSecret, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const now = new Date();
  const yesterdayStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);

  const [verifiedOrders, waitingPayments, openEnquiries, toPackOrders, lowStockCount] = await Promise.all([
    prisma.order.findMany({
      where: {
        isTestOrder: false,
        paymentState: 'paid',
        createdAt: { gte: yesterdayStart },
      },
      select: { totalPaise: true },
    }),
    prisma.order.count({
      where: {
        isTestOrder: false,
        status: 'AWAITING_PAYMENT_VERIFICATION',
      },
    }),
    prisma.enquiry.count({
      where: { status: 'NEW' },
    }),
    prisma.order.count({
      where: {
        isTestOrder: false,
        status: { in: ['PAYMENT_CONFIRMED', 'PROCESSING'] },
      },
    }),
    prisma.inventoryItem.count({
      where: { availableQty: { lte: 3 } },
    }),
  ]);

  const verifiedRevenuePaise = verifiedOrders.reduce((sum, o) => sum + o.totalPaise, 0);
  const summaryText = `Daily Summary: ${verifiedOrders.length} verified order(s) (Rs.${(verifiedRevenuePaise / 100).toFixed(0)}), ${waitingPayments} payment(s) awaiting verification, ${toPackOrders} order(s) to pack, ${openEnquiries} new enquir(ies), ${lowStockCount} low-stock SKU(s).`;

  const suppressAlerts = request.headers.get('x-nava-suppress-alerts') === 'true';
  await OwnerAlertsService.sendOwnerAlert({
    event: 'DAILY_SUMMARY',
    subject: 'NAVA Studio — Daily 09:00 IST Operations Summary',
    message: summaryText,
    linkUrl: '/admin',
    isTest: suppressAlerts,
    metadata: {
      verifiedOrdersCount: verifiedOrders.length,
      verifiedRevenuePaise,
      waitingPayments,
      toPackOrders,
      openEnquiries,
      lowStockCount,
    },
  });

  await prisma.auditLog.create({
    data: {
      action: 'CRON_DAILY_SUMMARY',
      entity: 'SYSTEM',
      entityId: 'daily-summary',
      newValues: {
        verifiedOrdersCount: verifiedOrders.length,
        verifiedRevenuePaise,
        waitingPayments,
        toPackOrders,
        openEnquiries,
        lowStockCount,
      },
    },
  });

  return NextResponse.json({
    ok: true,
    summary: {
      verifiedOrdersCount: verifiedOrders.length,
      verifiedRevenuePaise,
      waitingPayments,
      toPackOrders,
      openEnquiries,
      lowStockCount,
    },
  });
}

export async function GET(request: NextRequest) {
  return POST(request);
}
