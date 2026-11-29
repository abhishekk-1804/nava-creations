import crypto from 'node:crypto';
import * as OTPAuth from 'otpauth';
import QRCode from 'qrcode';
import { prisma } from '@nava/db';
import { isIsolatedTestGate } from './env-validator';

const TOTP_ISSUER = 'NAVA Creations Studio';

export function resolveTotpEncryptionKey(): Buffer {
  const raw = process.env.ADMIN_TOTP_ENCRYPTION_KEY?.trim();
  if (raw) {
    const decoded = Buffer.from(raw, 'base64');
    if (decoded.length !== 32) {
      throw new Error('ADMIN_TOTP_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
    }
    return decoded;
  }

  const isRealProd =
    process.env.NODE_ENV === 'production' && !isIsolatedTestGate();
  if (isRealProd) {
    throw new Error(
      'ADMIN_TOTP_ENCRYPTION_KEY is required in production when admin 2FA is configured.'
    );
  }

  // Test/development fallback key derived from ADMIN_AUTH_SECRET
  const seed = process.env.ADMIN_AUTH_SECRET?.trim() || 'nava-dev-totp-fallback';
  return crypto.createHash('sha256').update(`totp:${seed}`, 'utf8').digest();
}

export function encryptTotpSecret(plainBase32Secret: string): string {
  const key = resolveTotpEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plainBase32Secret, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptTotpSecret(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted TOTP payload format.');
  }
  const key = resolveTotpEncryptionKey();
  const iv = Buffer.from(parts[1]!, 'base64');
  const tag = Buffer.from(parts[2]!, 'base64');
  const ciphertext = Buffer.from(parts[3]!, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

export async function generateTotpSetup(accountLabel: string): Promise<{
  plainBase32: string;
  encryptedSecret: string;
  otpauthUri: string;
  qrDataUrl: string;
}> {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: TOTP_ISSUER,
    label: accountLabel,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret,
  });
  const otpauthUri = totp.toString();
  const qrDataUrl = await QRCode.toDataURL(otpauthUri, { width: 220, margin: 1 });
  const plainBase32 = secret.base32;
  const encryptedSecret = encryptTotpSecret(plainBase32);
  return { plainBase32, encryptedSecret, otpauthUri, qrDataUrl };
}

export function verifyTotpCode(
  encryptedSecret: string,
  accountLabel: string,
  token: string
): boolean {
  const clean = token.replace(/\s+/g, '').trim();
  if (!/^\d{6}$/.test(clean)) return false;
  try {
    const base32 = decryptTotpSecret(encryptedSecret);
    const totp = new OTPAuth.TOTP({
      issuer: TOTP_ISSUER,
      label: accountLabel,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(base32),
    });
    const delta = totp.validate({ token: clean, window: 1 });
    return delta !== null;
  } catch {
    return false;
  }
}

function hashRecoveryCode(code: string): string {
  const normalized = code.trim().toUpperCase();
  const pepper = process.env.ADMIN_AUTH_SECRET?.trim() || 'nava-recovery-pepper';
  return crypto.createHmac('sha256', pepper).update(normalized).digest('hex');
}

export function generateRecoveryCodes(count = 10): {
  plainCodes: string[];
  hashedCodes: string[];
} {
  const plainCodes: string[] = [];
  const hashedCodes: string[] = [];
  for (let i = 0; i < count; i++) {
    const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
    const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
    const code = `NAVA-${partA}-${partB}`;
    plainCodes.push(code);
    hashedCodes.push(hashRecoveryCode(code));
  }
  return { plainCodes, hashedCodes };
}

export async function verifyAndConsumeRecoveryCode(
  userId: string,
  submittedCode: string
): Promise<boolean> {
  const clean = submittedCode.trim().toUpperCase();
  if (!clean) return false;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { totpRecoveryHashes: true },
  });
  const stored = Array.isArray(user?.totpRecoveryHashes)
    ? (user.totpRecoveryHashes as string[])
    : [];
  if (stored.length === 0) return false;

  const candidateHash = hashRecoveryCode(clean);
  const candidateBuf = Buffer.from(candidateHash, 'hex');

  let matchedIdx = -1;
  for (let i = 0; i < stored.length; i++) {
    const item = stored[i];
    if (typeof item !== 'string') continue;
    const itemBuf = Buffer.from(item, 'hex');
    if (itemBuf.length === candidateBuf.length && crypto.timingSafeEqual(itemBuf, candidateBuf)) {
      matchedIdx = i;
      break;
    }
  }

  if (matchedIdx === -1) return false;

  const remaining = stored.filter((_, idx) => idx !== matchedIdx);
  await prisma.user.update({
    where: { id: userId },
    data: { totpRecoveryHashes: remaining },
  });
  return true;
}
