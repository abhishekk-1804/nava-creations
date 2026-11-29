import crypto from 'crypto';
import { isIsolatedTestGate } from './env-validator';

const DEFAULT_TEST_LINK_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_TEST_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function resolveTestLinkSecret(): string {
  const configured = (
    process.env.SESSION_SIGNING_SECRET ||
    process.env.ADMIN_AUTH_SECRET ||
    process.env.JWT_SECRET ||
    ''
  ).trim();
  if (configured) {
    return configured;
  }
  const isStrictProd =
    process.env.NODE_ENV === 'production' &&
    !isIsolatedTestGate() &&
    process.env.NEXT_PHASE !== 'phase-production-build';
  if (isStrictProd) {
    throw new Error('SESSION_SIGNING_SECRET or ADMIN_AUTH_SECRET is required to sign product test links.');
  }
  return 'dev-only-test-link-secret';
}

function signProductTokenPayload(slug: string, expiresAtMs: number): string {
  return crypto
    .createHmac('sha256', resolveTestLinkSecret())
    .update(`nava-test-product:${slug}:${expiresAtMs}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Generates a server-only, slug-bound, expiring HMAC preview token (`<expMs>.<hmac>`)
 * so studio admins can verify draft items (like ₹1 UPI trial bangles) without exposing them publicly.
 */
export function createProductTestToken(
  slug: string,
  ttlMs: number = DEFAULT_TEST_LINK_TTL_MS
): string {
  const cleanSlug = slug.trim();
  if (!cleanSlug) {
    throw new Error('Product slug is required to generate a test token.');
  }
  const clampedTtl = Math.min(MAX_TEST_LINK_TTL_MS, Math.max(1000, Math.round(ttlMs)));
  const expiresAtMs = Date.now() + clampedTtl;
  const sig = signProductTokenPayload(cleanSlug, expiresAtMs);
  return `${expiresAtMs}.${sig}`;
}

/**
 * Validates that a preview token belongs to the exact slug, carries a valid HMAC signature,
 * and has not passed its expiry timestamp.
 */
export function verifyProductTestToken(slug: string, token?: string | null): boolean {
  if (!slug || !token || typeof token !== 'string') return false;
  const cleanSlug = slug.trim();
  const trimmedToken = token.trim();
  const dotIdx = trimmedToken.indexOf('.');
  if (dotIdx <= 0) return false;

  const expStr = trimmedToken.slice(0, dotIdx);
  const sig = trimmedToken.slice(dotIdx + 1);
  if (!/^\d{10,16}$/.test(expStr) || !/^[0-9a-f]{32}$/i.test(sig)) {
    return false;
  }

  const expiresAtMs = Number(expStr);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    return false;
  }

  let expected: string;
  try {
    expected = signProductTokenPayload(cleanSlug, expiresAtMs);
  } catch {
    return false;
  }

  if (sig.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(sig.toLowerCase(), 'utf8'), Buffer.from(expected, 'utf8'));
  } catch {
    return false;
  }
}
