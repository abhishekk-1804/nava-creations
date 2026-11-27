import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { verifyPassword } from '@/lib/customer-auth';
import { verifyTotpCode, verifyAndConsumeRecoveryCode } from '@/lib/totp-service';
import { MemoryRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';

const reauthLimiter = new MemoryRateLimiter();
const REAUTH_MAX_ATTEMPTS = 5;
const REAUTH_WINDOW_MS = 15 * 60 * 1000;
const UNIFORM_REAUTH_ERROR = 'Invalid credentials for re-authentication.';

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session || !session.sessionId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const clientIp = resolveClientIp(request).clientIp;
  const limitKey = `admin-reauth:${session.userId}:${clientIp}`;
  const currentCheck = reauthLimiter.check(limitKey, REAUTH_MAX_ATTEMPTS, REAUTH_WINDOW_MS);
  if (!currentCheck.allowed) {
    return NextResponse.json(
      { error: 'Too many failed re-authentication attempts. Please try again later.' },
      { status: 429, headers: { 'Retry-After': String(currentCheck.resetInSeconds) } }
    );
  }

  const body = (await request.json().catch(() => ({}))) as {
    password?: string;
    totpCode?: string;
    recoveryCode?: string;
  };
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) {
    reauthLimiter.recordFailure(limitKey, REAUTH_WINDOW_MS);
    return NextResponse.json({ error: UNIFORM_REAUTH_ERROR }, { status: 401 });
  }

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      isActive: true,
      totpEnabled: true,
      totpSecretEncrypted: true,
    },
  });

  if (!user || !user.isActive || !user.passwordHash) {
    reauthLimiter.recordFailure(limitKey, REAUTH_WINDOW_MS);
    return NextResponse.json({ error: UNIFORM_REAUTH_ERROR }, { status: 401 });
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    reauthLimiter.recordFailure(limitKey, REAUTH_WINDOW_MS);
    return NextResponse.json({ error: UNIFORM_REAUTH_ERROR }, { status: 401 });
  }

  if (user.totpEnabled && user.totpSecretEncrypted) {
    const code = typeof body.totpCode === 'string' ? body.totpCode : '';
    const rec = typeof body.recoveryCode === 'string' ? body.recoveryCode : '';
    const valid2fa = code
      ? verifyTotpCode(user.totpSecretEncrypted, user.email || user.id, code)
      : rec
        ? await verifyAndConsumeRecoveryCode(user.id, rec)
        : false;
    if (!valid2fa) {
      reauthLimiter.recordFailure(limitKey, REAUTH_WINDOW_MS);
      return NextResponse.json({ error: UNIFORM_REAUTH_ERROR }, { status: 401 });
    }
  }

  reauthLimiter.reset(limitKey);

  const now = new Date();
  await prisma.adminSession.update({
    where: { id: session.sessionId },
    data: {
      reauthAt: now,
      ...(user.totpEnabled ? { totpVerifiedAt: now } : {}),
    },
  });

  return NextResponse.json({ ok: true, reauthAt: now.toISOString() });
}
