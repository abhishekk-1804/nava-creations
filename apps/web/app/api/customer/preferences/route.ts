import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyCustomerSession } from '@/lib/customer-auth';
import { NotificationService } from '@/lib/notification-service';

export async function GET(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let optedOut = false;
  if (session.phone) {
    optedOut = await NotificationService.isWhatsAppOptedOut(session.phone);
  } else {
    const pref = await prisma.auditLog.findFirst({
      where: { entity: 'NOTIFICATION_PREFERENCE', entityId: `user:${session.userId}` },
      orderBy: { createdAt: 'desc' },
    }).catch(() => null);
    const nv = (pref?.newValues as Record<string, unknown> | null) || null;
    optedOut = Boolean(nv?.whatsappOptedOut);
  }

  return NextResponse.json({
    success: true,
    preferences: {
      whatsappOptedOut: optedOut,
    },
  });
}

export async function PATCH(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const optedOut = Boolean(body?.whatsappOptedOut);

    if (session.phone) {
      await NotificationService.setWhatsAppOptOut(session.phone, optedOut);
    } else {
      await prisma.auditLog.create({
        data: {
          action: optedOut ? 'WHATSAPP_OPT_OUT' : 'WHATSAPP_OPT_IN',
          entity: 'NOTIFICATION_PREFERENCE',
          entityId: `user:${session.userId}`,
          userId: session.userId,
          newValues: {
            userId: session.userId,
            whatsappOptedOut: optedOut,
            updatedAt: new Date().toISOString(),
          },
        },
      });
    }

    return NextResponse.json({
      success: true,
      preferences: {
        whatsappOptedOut: optedOut,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to update notification preferences';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
