import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [unreadCount, notifications, ordersToPack, paymentsWaiting, newEnquiries] = await Promise.all([
    prisma.adminNotification.count({ where: { isRead: false } }),
    prisma.adminNotification.findMany({
      orderBy: { createdAt: 'desc' },
      take: 30,
    }),
    prisma.order.count({
      where: {
        status: { in: ['PAYMENT_CONFIRMED', 'PROCESSING'] },
        isTestOrder: false,
      },
    }),
    prisma.order.count({
      where: {
        paymentState: { in: ['under_review', 'paid_late', 'amount_mismatch'] },
        isTestOrder: false,
      },
    }),
    prisma.enquiry.count({
      where: { status: 'NEW' },
    }),
  ]);

  return NextResponse.json({
    unreadCount,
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

  const body = (await request.json().catch(() => ({}))) as {
    action?: 'mark_read' | 'mark_all_read';
    id?: string;
  };

  if (body.action === 'mark_all_read') {
    await prisma.adminNotification.updateMany({
      where: { isRead: false },
      data: { isRead: true },
    });
    return NextResponse.json({ success: true });
  }

  if (body.action === 'mark_read' && body.id) {
    await prisma.adminNotification.update({
      where: { id: body.id },
      data: { isRead: true },
    });
    return NextResponse.json({ success: true });
  }

  return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
}
