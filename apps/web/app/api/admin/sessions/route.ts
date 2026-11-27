import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { CONFIG } from '@/lib/config';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const now = new Date();
  const rows = await prisma.adminSession.findMany({
    where: {
      userId: session.userId,
      isRevoked: false,
      expiresAt: { gt: now },
    },
    orderBy: { lastSeenAt: 'desc' },
    select: {
      id: true,
      userAgent: true,
      ipAddress: true,
      createdAt: true,
      lastSeenAt: true,
      expiresAt: true,
      totpVerifiedAt: true,
      reauthAt: true,
    },
  });

  return NextResponse.json({
    success: true,
    sessions: rows.map((r) => ({
      ...r,
      isCurrent: r.id === session.sessionId,
    })),
  });
}

export async function DELETE(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const scope = request.nextUrl.searchParams.get('scope');
  const targetSessionId = request.nextUrl.searchParams.get('sessionId');

  if (scope === 'all') {
    await prisma.adminSession.updateMany({
      where: { userId: session.userId, isRevoked: false },
      data: { isRevoked: true },
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'ADMIN_SESSIONS_REVOKED_ALL',
          entity: 'ADMIN_SESSION',
          entityId: session.userId,
          newValues: { revokedAt: new Date().toISOString() },
        },
      })
      .catch(() => {});

    const res = NextResponse.json({ success: true, revokedAll: true });
    res.cookies.set({
      name: CONFIG.auth.sessionCookieName,
      value: '',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    return res;
  }

  if (!targetSessionId) {
    return NextResponse.json({ error: 'sessionId or scope=all is required.' }, { status: 400 });
  }

  const target = await prisma.adminSession.findUnique({
    where: { id: targetSessionId },
    select: { id: true, userId: true },
  });
  if (!target || target.userId !== session.userId) {
    return NextResponse.json({ error: 'Session not found.' }, { status: 404 });
  }

  await prisma.adminSession.update({
    where: { id: targetSessionId },
    data: { isRevoked: true },
  });

  const res = NextResponse.json({
    success: true,
    revokedSessionId: targetSessionId,
    signedOutCurrent: targetSessionId === session.sessionId,
  });

  if (targetSessionId === session.sessionId) {
    res.cookies.set({
      name: CONFIG.auth.sessionCookieName,
      value: '',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
  }
  return res;
}
