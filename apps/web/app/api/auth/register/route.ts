import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import {
  findExistingUserByIdentifier,
  hashPassword,
  signRegistrationVerificationToken,
} from '@/lib/customer-auth';
import { issueHashedOtp } from '@/lib/otp-service';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';
import { sanitizeRedirectPath } from '@/lib/redirect-utils';
import { normalizeIndianPhone } from '@/lib/format-utils';
import { hasZzTestPrefix } from '@/lib/test-markers';

const REGISTRATION_CHALLENGE_TTL_MS = 15 * 60 * 1000;

async function dispatchEmailVerificationIfConfigured(params: {
  email: string;
  name: string;
  verifyUrl: string;
}) {
  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.SMTP_FROM?.trim();
  if (!host || !from) return;

  try {
    const nodemailer = await import('nodemailer');
    const transporter = nodemailer.default.createTransport({
      host,
      port: Number(process.env.SMTP_PORT || '587'),
      secure: process.env.SMTP_PORT === '465',
      ...(process.env.SMTP_USER && process.env.SMTP_PASS
        ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }
        : {}),
    });

    await transporter.sendMail({
      from,
      to: params.email,
      subject: 'Verify your NAVA Creations account',
      text: `Namaskara ${params.name},\n\nConfirm ownership of this email address using your 6-digit verification code or open this secure link within 15 minutes:\n${params.verifyUrl}\n\nIf you did not initiate this request, you can safely ignore this message.`,
    });
  } catch {
    // Non-blocking delivery failure preserves uniform anti-enumeration contract
  }
}

export async function POST(request: NextRequest) {
  try {
    const ipResolution = resolveClientIp(request);
    const clientIp = ipResolution.clientIp;
    const ipHash = crypto.createHash('sha256').update(clientIp).digest('hex').slice(0, 16);

    const body = await request.json().catch(() => ({}));
    const name = (body.name || '').trim();
    const rawIdentifier =
      typeof body.identifier === 'string' && body.identifier.trim()
        ? body.identifier.trim()
        : (typeof body.email === 'string' && body.email.trim()) ||
          (typeof body.phone === 'string' && body.phone.trim()) ||
          '';
    const isEmail = rawIdentifier.includes('@');
    const email = isEmail
      ? rawIdentifier.toLowerCase()
      : typeof body.email === 'string'
        ? body.email.trim().toLowerCase()
        : '';
    const rawPhone = !isEmail
      ? rawIdentifier
      : typeof body.phone === 'string'
        ? body.phone.trim()
        : '';
    const rawPassword = typeof body.password === 'string' ? body.password : '';
    const redirectTo = sanitizeRedirectPath(body.redirect || body.next, '/account');

    // Validation (format only, never reveals account state)
    if (!name || name.length < 2) {
      return NextResponse.json({ error: 'Full name is required (minimum 2 characters)' }, { status: 400 });
    }

    if (!rawIdentifier) {
      return NextResponse.json({ error: 'Email address or mobile number is required' }, { status: 400 });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (email && !emailRegex.test(email)) {
      return NextResponse.json({ error: 'A valid email address is required' }, { status: 400 });
    }
    if (isEmail && !email) {
      return NextResponse.json({ error: 'A valid email address is required' }, { status: 400 });
    }

    if (rawPhone) {
      const digitCount = rawPhone.replace(/\D/g, '').length;
      if (digitCount < 10 || !/^[+\d\s()-]{10,20}$/.test(rawPhone)) {
        return NextResponse.json(
          { error: 'A valid email address or 10-digit mobile number is required' },
          { status: 400 }
        );
      }
    } else if (!isEmail) {
      return NextResponse.json(
        { error: 'A valid email address or 10-digit mobile number is required' },
        { status: 400 }
      );
    }

    if (rawPassword && rawPassword.length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters' }, { status: 400 });
    }

    const canonicalPhone = rawPhone ? normalizeIndianPhone(rawPhone) || rawPhone : '';
    const canonicalPrimaryId = isEmail ? email : canonicalPhone;
    const idHash = crypto.createHash('sha256').update(canonicalPrimaryId).digest('hex').slice(0, 16);

    // Enforce uniform rate limits per IP and per target identifier BEFORE DB lookups
    const [ipLimit, idLimit] = await Promise.all([
      authRateLimiter.checkDistributed(`reg:ip:${ipHash}`, 30, 900),
      authRateLimiter.checkDistributed(`reg:id:${idHash}`, 5, 900),
    ]);
    if (!ipLimit.allowed || !idLimit.allowed) {
      const retryAfter = Math.max(ipLimit.resetInSeconds, idLimit.resetInSeconds);
      return NextResponse.json(
        { error: `Too many registration attempts. Please retry in ${retryAfter} seconds.` },
        { status: 429, headers: { 'Retry-After': String(retryAfter), 'Cache-Control': 'no-store' } }
      );
    }

    await Promise.all([
      authRateLimiter.recordFailure(`reg:ip:${ipHash}`, 900),
      authRateLimiter.recordFailure(`reg:id:${idHash}`, 900),
    ]);

    // Check existing accounts across BOTH email and normalized phone numbers.
    // Never overwrite existing users, never issue a session, and never disclose existence.
    const existingUser = await findExistingUserByIdentifier({
      email: email || null,
      phone: canonicalPhone || null,
    });

    if (!existingUser) {
      const passwordHash = rawPassword ? await hashPassword(rawPassword) : null;
      const verifiedChannel = isEmail ? 'email' : 'phone';
      const linkNonce = crypto.randomBytes(24).toString('hex');
      const linkNonceHash = crypto.createHash('sha256').update(linkNonce).digest('hex');
      const expiresAtMs = Date.now() + REGISTRATION_CHALLENGE_TTL_MS;

      await prisma.auditLog.create({
        data: {
          entity: 'PENDING_REGISTRATION',
          entityId: canonicalPrimaryId,
          action: 'REGISTER_CHALLENGE',
          ipAddress: clientIp,
          newValues: {
            name,
            email: email || null,
            phone: canonicalPhone || null,
            passwordHash,
            verifiedChannel,
            isTest: Boolean(body.isTest) || hasZzTestPrefix(name, email),
            linkNonceHash,
            expiresAtMs,
          },
        },
      });

      await issueHashedOtp({
        identifier: canonicalPrimaryId,
        purpose: 'REGISTER_VERIFY',
        ipAddress: clientIp,
      });

      if (isEmail && email) {
        const token = signRegistrationVerificationToken({
          canonicalEmail: email,
          nonce: linkNonce,
          expiresAtMs,
        });
        const baseUrl =
          process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
          process.env.NEXT_PUBLIC_APP_URL?.trim() ||
          request.nextUrl.origin;
        const verifyUrl = `${baseUrl}/api/auth/verify-registration?token=${encodeURIComponent(token)}&redirect=${encodeURIComponent(redirectTo)}`;
        await dispatchEmailVerificationIfConfigured({ email, name, verifyUrl });
      }
    } else {
      // Constant-work hashing parity so timing does not enumerate existing accounts
      await hashPassword(rawPassword || 'nava-timing-parity-secret');
    }

    // Strictly uniform anti-enumeration response with zero session cookies and zero user PII
    return NextResponse.json(
      {
        success: true,
        verificationRequired: true,
        channel: isEmail ? 'email' : 'phone',
        redirectTo,
        message: isEmail
          ? 'If this email is eligible, we have sent a verification code and confirmation link to finish creating your account.'
          : 'If this mobile number is eligible, we have sent a 6-digit verification code to finish creating your account.',
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Registration failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
