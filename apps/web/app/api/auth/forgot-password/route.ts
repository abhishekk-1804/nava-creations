import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { findExistingUserByIdentifier } from '@/lib/customer-auth';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';

const RESET_TOKEN_TTL_MS = 30 * 60 * 1000;

async function sendResetEmailIfConfigured(email: string, resetUrl: string) {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const fromEmail = (process.env.EMAIL_FROM || process.env.SMTP_FROM || 'orders@navacreations.in').trim();

  if (resendKey && !resendKey.toLowerCase().includes('placeholder') && resendKey.length >= 8) {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject: 'Reset your NAVA CREATIONS password',
        text: `Namaskara,\n\nWe received a password reset request for your NAVA CREATIONS account.\nUse this link within 30 minutes to set a new password:\n${resetUrl}\n\nIf you did not request this, you can safely ignore this message.`,
      }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => {});
    return;
  }

  const smtpHost = (process.env.SMTP_HOST || '').trim();
  if (smtpHost && !smtpHost.toLowerCase().includes('placeholder') && process.env.SMTP_USER && process.env.SMTP_PASS) {
    const nodemailer = await import('nodemailer');
    const port = Number(process.env.SMTP_PORT || '587');
    const transporter = nodemailer.default.createTransport({
      host: smtpHost,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
    await transporter.sendMail({
      from: fromEmail,
      to: email,
      subject: 'Reset your NAVA CREATIONS password',
      text: `Namaskara,\n\nReset your password within 30 minutes using:\n${resetUrl}`,
    }).catch(() => {});
  }
}

export async function POST(request: NextRequest) {
  try {
    const { clientIp } = resolveClientIp(request);
    const rate = await authRateLimiter.checkDistributed(`forgot_pw:${clientIp}`, 8, 900);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many password reset requests. Retry in ${rate.resetInSeconds}s.` },
        { status: 429, headers: { 'Retry-After': String(Math.max(1, rate.resetInSeconds)) } }
      );
    }
    await authRateLimiter.recordFailure(`forgot_pw:${clientIp}`, 900);

    const body = await request.json().catch(() => ({}));
    const rawIdentifier = String(body.identifier || body.email || '').trim();
    if (!rawIdentifier) {
      return NextResponse.json({ error: 'Please enter your email address or mobile number.' }, { status: 400 });
    }

    const isEmail = rawIdentifier.includes('@');
    const user = await findExistingUserByIdentifier({
      email: isEmail ? rawIdentifier.toLowerCase() : undefined,
      phone: !isEmail ? rawIdentifier : undefined,
    });

    if (user && user.isActive && user.role === 'CUSTOMER') {
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

      await prisma.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      });

      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
        },
      });

      if (user.email && !user.email.endsWith('@customer.nava-creations.com')) {
        const origin = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://navacreations.in').replace(/\/+$/, '');
        const resetUrl = `${origin}/login?resetToken=${encodeURIComponent(rawToken)}`;
        await sendResetEmailIfConfigured(user.email, resetUrl);
      }
    }

    return NextResponse.json({
      success: true,
      message: 'If an account matches this email or mobile number, password reset instructions have been prepared.',
    });
  } catch {
    return NextResponse.json(
      { error: 'Unable to process password reset request right now.' },
      { status: 500 }
    );
  }
}
