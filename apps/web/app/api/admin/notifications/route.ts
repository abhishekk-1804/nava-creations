import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { OwnerAlertsService } from '@/lib/owner-alerts-service';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const rawLimit = parseInt(sp.get('limit') || '15', 10);
  const rawOffset = parseInt(sp.get('offset') || '0', 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, rawLimit)) : 15;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, rawOffset) : 0;
  const includeTest = sp.get('includeTest') === 'true';

  if (sp.get('purge') === '1') {
    await OwnerAlertsService.purgeExpiredReadNotifications();
  } else {
    void OwnerAlertsService.maybePurgeExpiredReadNotifications();
  }

  const visibilityWhere = includeTest ? {} : { isTest: false };

  const [unreadCount, totalCount, rawNotifications, ordersToPack, paymentsWaiting, newEnquiries] =
    await Promise.all([
      prisma.adminNotification.count({ where: { ...visibilityWhere, isRead: false } }),
      prisma.adminNotification.count({ where: visibilityWhere }),
      prisma.adminNotification.findMany({
        where: visibilityWhere,
        orderBy: [{ createdAt: 'desc' }],
        skip: offset,
        take: limit + 1,
      }),
      prisma.order.count({
        where: { isTestOrder: false, status: { in: ['PAYMENT_CONFIRMED', 'PROCESSING'] } },
      }),
      prisma.order.count({
        where: { isTestOrder: false, status: 'AWAITING_PAYMENT_VERIFICATION' },
      }),
      prisma.enquiry.count({
        where: { status: 'NEW' },
      }),
    ]);

  const hasMore = rawNotifications.length > limit;
  const notifications = rawNotifications.slice(0, limit);

  return NextResponse.json({
    unreadCount,
    totalCount,
    hasMore,
    nextOffset: offset + notifications.length,
    notifications,
    counts: {
      ordersToPack,
      paymentsWaiting,
      newEnquiries,
    },
  });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json().catch(() => ({}))) as {
      action?: string;
      id?: string;
      retentionDays?: number;
    };

    const now = new Date();

    if (body.action === 'mark_all_read') {
      await prisma.adminNotification.updateMany({
        where: { isRead: false, isTest: false },
        data: { isRead: true, readAt: now },
      });
      return NextResponse.json({ success: true });
    }

    if (body.action === 'mark_read' && typeof body.id === 'string' && body.id.trim()) {
      await prisma.adminNotification.update({
        where: { id: body.id.trim() },
        data: { isRead: true, readAt: now },
      });
      return NextResponse.json({ success: true });
    }

    if (body.action === 'purge_expired') {
      const purgedCount = await OwnerAlertsService.purgeExpiredReadNotifications(
        typeof body.retentionDays === 'number' ? body.retentionDays : undefined
      );
      return NextResponse.json({ success: true, purgedCount });
    }

    return NextResponse.json({ error: 'Unsupported action' }, { status: 400 });
  } catch {
    return NextResponse.json({ error: 'Failed to update notifications' }, { status: 500 });
  }
}
