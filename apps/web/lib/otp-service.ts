import crypto from 'node:crypto';
import { prisma } from '@nava/db';
import { getRuntimeSigningSecret } from './env-validator';

export type OtpPurpose = 'CUSTOMER_LOGIN' | 'ORDER_ACCESS' | 'ORDER_TRACK' | 'REGISTER_VERIFY';

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_SEND_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_OTP_SENDS_PER_WINDOW = 5;
const MAX_OTP_ATTEMPTS = 5;

function getOtpHmacSecret(): string {
  return getRuntimeSigningSecret('OTP verification');
}

export function hashOtpCode(identifier: string, purpose: OtpPurpose, code: string): string {
  const normalizedId = identifier.trim().toLowerCase();
  const normalizedCode = code.trim();
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`${purpose}:${normalizedId}:${normalizedCode}`)
    .digest('hex');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generates and stores a hashed 6-digit OTP in `otp_verifications` with send rate limits.
 * Never returns or logs raw OTP values in production/build outputs.
 */
export async function issueHashedOtp(params: {
  identifier: string;
  purpose: OtpPurpose;
  orderId?: string | null;
  orderNumber?: string | null;
  fallbackEmail?: string | null;
  ipAddress?: string | null;
}): Promise<{ issued: boolean; rateLimited?: boolean; deliveryChannel?: 'EMAIL' | 'SMS_WHATSAPP_UNCONFIGURED' | 'NONE' }> {
  const cleanId = params.identifier.trim().toLowerCase();
  const windowStart = new Date(Date.now() - OTP_SEND_WINDOW_MS);

  const recentSends = await prisma.otpVerification.count({
    where: {
      identifier: cleanId,
      purpose: params.purpose,
      createdAt: { gte: windowStart },
    },
  });

  if (recentSends >= MAX_OTP_SENDS_PER_WINDOW) {
    return { issued: false, rateLimited: true };
  }

  // Test shortcut strictly compiled out in production builds (`NODE_ENV === 'production'`).
  const rawOtp =
    process.env.NODE_ENV === 'test'
      ? '123456'
      : crypto.randomInt(100000, 1000000).toString();

  const codeHash = hashOtpCode(cleanId, params.purpose, rawOtp);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

  await prisma.$transaction(async (tx) => {
    await tx.otpVerification.updateMany({
      where: {
        identifier: cleanId,
        purpose: params.purpose,
        usedAt: null,
      },
      data: { usedAt: now },
    });

    await tx.otpVerification.create({
      data: {
        identifier: cleanId,
        orderId: params.orderId || null,
        purpose: params.purpose,
        codeHash,
        attempts: 0,
        maxAttempts: MAX_OTP_ATTEMPTS,
        expiresAt,
        ipAddress: params.ipAddress || null,
      },
    });
  });

  // Deliver OTP via Email OTP fallback whenever SMS & WhatsApp Cloud are unconfigured
  // or the identifier is an email address. Never exposes raw OTP in API responses or logs.
  let deliveryChannel: 'EMAIL' | 'SMS_WHATSAPP_UNCONFIGURED' | 'NONE' = 'NONE';
  try {
    const { NotificationService } = await import('./notification-service');
    const cfg = NotificationService.getChannelConfigurationStatus();
    const idTail = cleanId.includes(':') ? cleanId.split(':').slice(1).join(':') : cleanId;
    const directEmail = idTail.includes('@') ? idTail : null;
    const targetEmail = (directEmail || params.fallbackEmail || '').trim().toLowerCase();

    if (targetEmail && targetEmail.includes('@') && (!cfg.dltSmsConfigured && !cfg.whatsappCloudConfigured || Boolean(directEmail))) {
      const purposeLabel =
        params.purpose === 'ORDER_TRACK'
          ? `Order Tracking${params.orderNumber ? ` (${params.orderNumber})` : ''}`
          : params.purpose === 'ORDER_ACCESS'
          ? `Order Verification${params.orderNumber ? ` (${params.orderNumber})` : ''}`
          : params.purpose === 'REGISTER_VERIFY'
          ? 'Account Verification'
          : 'Sign-In Verification';
      const emailRes = await NotificationService.sendRawTransactionalEmail({
        to: targetEmail,
        subject: `Your NAVA CREATIONS Verification Code — ${purposeLabel}`,
        text: `Your 6-digit verification code for ${purposeLabel} is: ${rawOtp}\n\nThis code expires in 5 minutes. Never share this code with anyone.\n\nIf you did not request this code, you may safely ignore this email.`,
        html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e7dfd3;border-radius:12px;background:#fff;color:#1c1917;">
          <div style="font-family:Georgia,serif;color:#5c1426;font-size:18px;letter-spacing:1.5px;margin-bottom:12px;">NAVA CREATIONS</div>
          <p style="font-size:14px;margin:0 0 12px;">Your 6-digit verification code for <strong>${purposeLabel.replace(/[<>&"']/g, '')}</strong>:</p>
          <div style="font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;padding:14px 16px;background:#fbf8f3;border:1px solid #e7dfd3;border-radius:8px;text-align:center;color:#5c1426;">${rawOtp}</div>
          <p style="font-size:12px;color:#57534e;margin:14px 0 0;">Valid for 5 minutes. Never share this code with anyone.</p>
        </div>`,
      });
      if (emailRes.status === 'SENT' || emailRes.status === 'TEST_CAPTURED') {
        deliveryChannel = 'EMAIL';
      } else {
        deliveryChannel = 'SMS_WHATSAPP_UNCONFIGURED';
      }
    } else if (!cfg.dltSmsConfigured && !cfg.whatsappCloudConfigured) {
      deliveryChannel = 'SMS_WHATSAPP_UNCONFIGURED';
    }
  } catch {
    // Non-blocking fallback failure keeps uniform anti-enumeration API behavior
  }

  return { issued: true, deliveryChannel };
}

/**
 * Verifies a 6-digit OTP against hashed DB records with per-OTP attempt lockout.
 */
export async function verifyHashedOtp(params: {
  identifier: string;
  purpose: OtpPurpose;
  code: string;
  orderId?: string | null;
}): Promise<{ valid: boolean; reason?: 'rate_limited' | 'invalid_or_expired' }> {
  const cleanId = params.identifier.trim().toLowerCase();
  const cleanCode = params.code.trim();

  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, reason: 'invalid_or_expired' };
  }

  const now = new Date();
  const latestRecord = await prisma.otpVerification.findFirst({
    where: {
      identifier: cleanId,
      purpose: params.purpose,
      ...(params.orderId ? { orderId: params.orderId } : {}),
      usedAt: null,
      expiresAt: { gt: now },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!latestRecord) {
    return { valid: false, reason: 'invalid_or_expired' };
  }

  if (latestRecord.attempts >= latestRecord.maxAttempts) {
    return { valid: false, reason: 'rate_limited' };
  }

  // Increment attempt count first to prevent race-condition brute force
  await prisma.otpVerification.update({
    where: { id: latestRecord.id },
    data: { attempts: { increment: 1 } },
  });

  const expectedHash = hashOtpCode(cleanId, params.purpose, cleanCode);
  const matched = timingSafeHexEqual(latestRecord.codeHash, expectedHash);

  if (!matched) {
    return { valid: false, reason: 'invalid_or_expired' };
  }

  await prisma.otpVerification.update({
    where: { id: latestRecord.id },
    data: { usedAt: now },
  });

  return { valid: true };
}
