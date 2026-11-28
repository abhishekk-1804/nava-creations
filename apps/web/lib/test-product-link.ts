import crypto from 'node:crypto';

function resolveTestLinkSecret(): string {
  return (
    process.env.SESSION_SIGNING_SECRET ||
    process.env.ADMIN_AUTH_SECRET ||
    process.env.JWT_SECRET ||
    'dev-only-test-link-secret'
  );
}

export function createProductTestToken(slug: string): string {
  return crypto
    .createHmac('sha256', resolveTestLinkSecret())
    .update(`nava-test-product:${slug}`)
    .digest('hex')
    .slice(0, 24);
}

export function verifyProductTestToken(slug: string, token?: string | null): boolean {
  if (!token || typeof token !== 'string') return false;
  const expected = createProductTestToken(slug);
  if (token.length !== expected.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(token, 'utf8'), Buffer.from(expected, 'utf8'));
  } catch {
    return false;
  }
}
