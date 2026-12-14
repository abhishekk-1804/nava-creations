import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { hashPassword, revokeAllCustomerSessions } from '@/lib/customer-auth';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';

export async function POST(request: NextRequest) {
  try {
    const { clientIp } = resolveClientIp(request);
    const rate = await authRateLimiter.checkDistributed(`reset_pw:${clientIp}`, 10, 900);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many password reset attempts. Retry in ${rate.resetInSeconds}s.` },
        { status: 429, headers: { 'Retry-After': String(Math.max(1, rate.resetInSeconds)) } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const rawToken = String(body.token || '').trim();
    const newPassword = String(body.newPassword || body.password || '');

    if (rawToken.length < 32 || newPassword.length < 6) {
      await authRateLimiter.recordFailure(`reset_pw:${clientIp}`, 900);
      return NextResponse.json(
        { error: 'Invalid reset token or password too short (minimum 6 characters).' },
        { status: 400 }
      );
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const resetRecord = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, role: true, isActive: true } } },
    });

    if (
      !resetRecord ||
      resetRecord.usedAt !== null ||
      resetRecord.expiresAt <= new Date() ||
      !resetRecord.user.isActive ||
      resetRecord.user.role !== 'CUSTOMER'
    ) {
      await authRateLimiter.recordFailure(`reset_pw:${clientIp}`, 900);
      return NextResponse.json({ error: 'This reset link is invalid or has expired.' }, { status: 400 });
    }

    const nextHash = await hashPassword(newPassword);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: resetRecord.userId },
        data: { passwordHash: nextHash },
      });
      await tx.passwordResetToken.update({
        where: { id: resetRecord.id },
        data: { usedAt: new Date() },
      });
    });

    await revokeAllCustomerSessions(resetRecord.userId);
    await authRateLimiter.reset(`reset_pw:${clientIp}`);

    return NextResponse.json({
      success: true,
      message: 'Your password has been updated and previous sessions were signed out.',
    });
  } catch {
    return NextResponse.json({ error: 'Failed to reset password.' }, { status: 500 });
  }
}
