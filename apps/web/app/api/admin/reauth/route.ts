import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { verifyPassword } from '@/lib/customer-auth';
import { verifyTotpCode, verifyAndConsumeRecoveryCode } from '@/lib/totp-service';

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session || !session.sessionId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    password?: string;
    totpCode?: string;
    recoveryCode?: string;
  };
  const password = typeof body.password === 'string' ? body.password : '';
  if (!password) {
    return NextResponse.json({ error: 'Current password is required for re-authentication.' }, { status: 400 });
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
    return NextResponse.json({ error: 'Password re-authentication is unavailable for this account.' }, { status: 403 });
  }

  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    return NextResponse.json({ error: 'Incorrect password.' }, { status: 401 });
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
      return NextResponse.json({ error: 'Valid 2FA code required for re-authentication.' }, { status: 401 });
    }
  }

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
