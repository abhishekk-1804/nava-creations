import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import {
  autoLinkGuestOrders,
  findExistingUserByIdentifier,
  issueCustomerSession,
  recordUserContactVerification,
  verifyRegistrationVerificationToken,
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_DURATION,
} from '@/lib/customer-auth';
import { verifyHashedOtp } from '@/lib/otp-service';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';
import { buildRequestRedirectUrl, sanitizeRedirectPath } from '@/lib/redirect-utils';
import { normalizeIndianPhone } from '@/lib/format-utils';

interface PendingChallengePayload {
  name: string;
  email: string | null;
  phone: string | null;
  passwordHash: string | null;
  verifiedChannel: 'email' | 'phone';
  isTest: boolean;
  linkNonceHash: string;
  expiresAtMs: number;
}

async function loadLatestPendingChallenge(canonicalId: string): Promise<{
  logId: string;
  data: PendingChallengePayload;
} | null> {
  const latest = await prisma.auditLog.findFirst({
    where: {
      entity: 'PENDING_REGISTRATION',
      entityId: canonicalId,
      action: 'REGISTER_CHALLENGE',
    },
    orderBy: { createdAt: 'desc' },
  });
  if (!latest) return null;
  const nv = (latest.newValues as Record<string, unknown> | null) || null;
  if (!nv || typeof nv.expiresAtMs !== 'number' || nv.expiresAtMs <= Date.now()) {
    return null;
  }
  return {
    logId: latest.id,
    data: {
      name: String(nv.name || ''),
      email: typeof nv.email === 'string' && nv.email ? nv.email : null,
      phone: typeof nv.phone === 'string' && nv.phone ? nv.phone : null,
      passwordHash: typeof nv.passwordHash === 'string' ? nv.passwordHash : null,
      verifiedChannel: nv.verifiedChannel === 'phone' ? 'phone' : 'email',
      isTest: Boolean(nv.isTest),
      linkNonceHash: String(nv.linkNonceHash || ''),
      expiresAtMs: nv.expiresAtMs,
    },
  };
}

async function finalizePendingRegistration(params: {
  challengeLogId: string;
  canonicalId: string;
  challenge: PendingChallengePayload;
  userAgent: string | null;
  clientIp: string;
}) {
  const { challengeLogId, canonicalId, challenge, userAgent, clientIp } = params;

  const createdUser = await prisma.$transaction(async (tx) => {
    // Re-check both email & normalized phone inside transaction to prevent takeover or duplicate race
    const conflict = await findExistingUserByIdentifier(
      {
        email: challenge.email,
        phone: challenge.phone,
      },
      tx
    );
    if (conflict) {
      return null;
    }

    // Consume pending challenge atomically (only once)
    const updatedChallenge = await tx.auditLog.updateMany({
      where: {
        id: challengeLogId,
        action: 'REGISTER_CHALLENGE',
      },
      data: {
        action: 'REGISTER_CONSUMED',
      },
    });
    if (updatedChallenge.count === 0) {
      return null;
    }

    const user = await tx.user.create({
      data: {
        name: challenge.name,
        email: challenge.email,
        phone: challenge.phone,
        passwordHash: challenge.passwordHash,
        role: 'CUSTOMER',
        isActive: true,
        isTest: challenge.isTest,
      },
    });

    await recordUserContactVerification(
      user.id,
      {
        emailVerified: challenge.verifiedChannel === 'email' && Boolean(challenge.email),
        phoneVerified: challenge.verifiedChannel === 'phone' && Boolean(challenge.phone),
        method: `REGISTER_${challenge.verifiedChannel.toUpperCase()}`,
      },
      tx
    );

    // Mark any sibling unconsumed challenges for same canonicalId consumed
    await tx.auditLog.updateMany({
      where: {
        entity: 'PENDING_REGISTRATION',
        entityId: canonicalId,
        action: 'REGISTER_CHALLENGE',
      },
      data: { action: 'REGISTER_CONSUMED' },
    });

    return user;
  });

  if (!createdUser) {
    return null;
  }

  const session = await issueCustomerSession(createdUser.id, {
    userAgent,
    ipAddress: clientIp,
  });

  // Only link prior guest orders matching the SPECIFIC verified contact channel
  await autoLinkGuestOrders({
    userId: createdUser.id,
    email: challenge.verifiedChannel === 'email' ? createdUser.email : null,
    phone: challenge.verifiedChannel === 'phone' ? createdUser.phone : null,
  }).catch(() => {});

  return { user: createdUser, sessionToken: session.sessionToken };
}

export async function POST(request: NextRequest) {
  try {
    const clientIp = resolveClientIp(request).clientIp;
    const ipHash = crypto.createHash('sha256').update(clientIp).digest('hex').slice(0, 16);

    const rateCheck = await authRateLimiter.checkDistributed(`verify-reg:${ipHash}`, 20, 900);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: `Too many verification attempts. Please retry in ${rateCheck.resetInSeconds} seconds.` },
        { status: 429, headers: { 'Retry-After': String(rateCheck.resetInSeconds), 'Cache-Control': 'no-store' } }
      );
    }

    const body = await request.json().catch(() => ({}));
    const rawIdentifier = String(body.identifier || body.email || body.phone || '').trim();
    const otp = String(body.otp || body.code || '').trim();
    const redirectTo = sanitizeRedirectPath(body.redirect || body.next, '/account');

    if (!rawIdentifier || !otp) {
      return NextResponse.json(
        { error: 'Identifier and 6-digit verification code are required.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const isEmail = rawIdentifier.includes('@');
    const canonicalId = isEmail
      ? rawIdentifier.toLowerCase()
      : normalizeIndianPhone(rawIdentifier) || rawIdentifier;

    const pending = await loadLatestPendingChallenge(canonicalId);
    if (!pending) {
      await authRateLimiter.recordFailure(`verify-reg:${ipHash}`, 900);
      return NextResponse.json(
        { error: 'Invalid or expired verification code.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const otpCheck = await verifyHashedOtp({
      identifier: canonicalId,
      purpose: 'REGISTER_VERIFY',
      code: otp,
    });

    if (!otpCheck.valid) {
      await authRateLimiter.recordFailure(`verify-reg:${ipHash}`, 900);
      const status = otpCheck.reason === 'rate_limited' ? 429 : 401;
      return NextResponse.json(
        {
          error:
            otpCheck.reason === 'rate_limited'
              ? 'Too many incorrect verification attempts. Please start again.'
              : 'Invalid or expired verification code.',
        },
        { status, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const finalized = await finalizePendingRegistration({
      challengeLogId: pending.logId,
      canonicalId,
      challenge: pending.data,
      userAgent: request.headers.get('user-agent'),
      clientIp,
    });

    if (!finalized) {
      return NextResponse.json(
        { error: 'Invalid or expired verification code.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const response = NextResponse.json(
      {
        success: true,
        redirectTo,
        user: {
          id: finalized.user.id,
          name: finalized.user.name,
          email: finalized.user.email,
          phone: finalized.user.phone,
          role: finalized.user.role,
        },
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );

    response.cookies.set({
      name: CUSTOMER_SESSION_COOKIE,
      value: finalized.sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: CUSTOMER_SESSION_DURATION,
    });

    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Verification failed';
    return NextResponse.json({ error: message }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}

export async function GET(request: NextRequest) {
  try {
    const clientIp = resolveClientIp(request).clientIp;
    const ipHash = crypto.createHash('sha256').update(clientIp).digest('hex').slice(0, 16);
    const rateCheck = await authRateLimiter.checkDistributed(`verify-reg:${ipHash}`, 20, 900);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: 'Too many verification attempts.' },
        { status: 429, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const token = request.nextUrl.searchParams.get('token') || '';
    const redirectTo = sanitizeRedirectPath(request.nextUrl.searchParams.get('redirect'), '/account');
    const parsed = verifyRegistrationVerificationToken(token);

    if (!parsed) {
      await authRateLimiter.recordFailure(`verify-reg:${ipHash}`, 900);
      return NextResponse.json(
        { error: 'Invalid or expired verification link.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const pending = await loadLatestPendingChallenge(parsed.email);
    if (!pending || pending.data.verifiedChannel !== 'email') {
      await authRateLimiter.recordFailure(`verify-reg:${ipHash}`, 900);
      return NextResponse.json(
        { error: 'Invalid or expired verification link.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const providedNonceHash = crypto.createHash('sha256').update(parsed.nonce).digest('hex');
    const bufA = Buffer.from(providedNonceHash, 'hex');
    const bufB = Buffer.from(pending.data.linkNonceHash, 'hex');
    if (bufA.length === 0 || bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      await authRateLimiter.recordFailure(`verify-reg:${ipHash}`, 900);
      return NextResponse.json(
        { error: 'Invalid or expired verification link.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const finalized = await finalizePendingRegistration({
      challengeLogId: pending.logId,
      canonicalId: parsed.email,
      challenge: pending.data,
      userAgent: request.headers.get('user-agent'),
      clientIp,
    });

    if (!finalized) {
      return NextResponse.json(
        { error: 'Verification link has already been used or expired.' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const targetUrl = buildRequestRedirectUrl(request, redirectTo);

    const response = NextResponse.redirect(targetUrl, 302);
    response.headers.set('Cache-Control', 'no-store');
    response.cookies.set({
      name: CUSTOMER_SESSION_COOKIE,
      value: finalized.sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: CUSTOMER_SESSION_DURATION,
    });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Verification failed';
    return NextResponse.json({ error: message }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
  }
}
