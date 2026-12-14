import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import {
  verifyCustomerSession,
  extractCustomerSessionTokenFromRequest,
  getVerifiedUserContactChannels,
  verifyPassword,
  hashPassword,
  revokeAllCustomerSessions,
  issueCustomerSession,
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_DURATION,
} from '@/lib/customer-auth';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';

export async function GET(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const [user, verified] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        passwordHash: true,
        createdAt: true,
        lastLoginAt: true,
      },
    }),
    getVerifiedUserContactChannels(session.userId),
  ]);

  if (!user) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    profile: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      hasPassword: Boolean(user.passwordHash),
      emailVerified: verified.emailVerified,
      phoneVerified: verified.phoneVerified,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() || null,
    },
  });
}

export async function PATCH(request: NextRequest) {
  const session = await verifyCustomerSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { clientIp } = resolveClientIp(request);
  const body = await request.json().catch(() => ({}));
  const cleanName = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : undefined;
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  const dbUser = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { id: true, name: true, email: true, phone: true, passwordHash: true },
  });
  if (!dbUser) {
    return NextResponse.json({ error: 'Account not found' }, { status: 404 });
  }

  const updates: { name?: string; passwordHash?: string } = {};
  if (cleanName !== undefined) {
    if (cleanName.length < 2) {
      return NextResponse.json({ error: 'Full name must be at least 2 characters.' }, { status: 422 });
    }
    updates.name = cleanName;
  }

  let passwordChanged = false;
  if (newPassword) {
    const rate = await authRateLimiter.checkDistributed(`cust_pw:${session.userId}`, 8, 900);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many password attempts. Please wait ${rate.resetInSeconds} seconds.` },
        { status: 429, headers: { 'Retry-After': String(Math.max(1, rate.resetInSeconds)) } }
      );
    }

    if (newPassword.length < 6) {
      return NextResponse.json({ error: 'New password must be at least 6 characters.' }, { status: 422 });
    }
    if (dbUser.passwordHash) {
      if (!currentPassword || !(await verifyPassword(currentPassword, dbUser.passwordHash))) {
        await authRateLimiter.recordFailure(`cust_pw:${session.userId}`, 900);
        return NextResponse.json({ error: 'Current password is incorrect.' }, { status: 403 });
      }
    }
    updates.passwordHash = await hashPassword(newPassword);
    passwordChanged = true;
    await authRateLimiter.reset(`cust_pw:${session.userId}`);
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No valid profile changes provided.' }, { status: 400 });
  }

  const updated = await prisma.user.update({
    where: { id: session.userId },
    data: updates,
    select: { id: true, name: true, email: true, phone: true },
  });

  if (passwordChanged) {
    await revokeAllCustomerSessions(session.userId);
    const fresh = await issueCustomerSession(session.userId, {
      userAgent: request.headers.get('user-agent'),
      ipAddress: clientIp,
    });
    const res = NextResponse.json({
      success: true,
      passwordChanged: true,
      message: 'Password updated and previous device sessions were signed out.',
      profile: updated,
    });
    res.cookies.set({
      name: CUSTOMER_SESSION_COOKIE,
      value: fresh.sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: CUSTOMER_SESSION_DURATION,
    });
    return res;
  }

  return NextResponse.json({
    success: true,
    passwordChanged: false,
    message: 'Profile updated.',
    profile: updated,
    sessionActive: Boolean(extractCustomerSessionTokenFromRequest(request)),
  });
}
