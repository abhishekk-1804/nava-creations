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
  const summary = await OwnerAlertsService.buildDailySummary(now);
  const quietSuffix =
    summary.quietHoursHeldAlerts > 0
      ? `, ${summary.quietHoursHeldAlerts} quiet-hours alert(s) held overnight (${summary.quietHoursAlertTitles.slice(0, 5).join('; ')})`
      : '';
  const summaryText = `Daily Summary: ${summary.verifiedOrdersCount} verified order(s) (Rs.${(summary.verifiedRevenuePaise / 100).toFixed(0)}), ${summary.waitingPayments} payment(s) awaiting verification, ${summary.toPackOrders} order(s) to pack, ${summary.openEnquiries} new enquir(ies), ${summary.lowStockCount} low-stock SKU(s)${quietSuffix}.`;

  const suppressAlerts = request.headers.get('x-nava-suppress-alerts') === 'true';
  await OwnerAlertsService.sendOwnerAlert({
    event: 'DAILY_SUMMARY',
    subject: 'NAVA Studio — Daily 09:00 IST Operations Summary',
    message: summaryText,
    linkUrl: '/admin',
    isTest: suppressAlerts,
    now,
    metadata: summary,
  });

  await prisma.auditLog.create({
    data: {
      action: 'CRON_DAILY_SUMMARY',
      entity: 'SYSTEM',
      entityId: 'daily-summary',
      newValues: summary,
    },
  });

  return NextResponse.json({
    ok: true,
    summary,
  });
}

export async function GET(request: NextRequest) {
  return POST(request);
}
