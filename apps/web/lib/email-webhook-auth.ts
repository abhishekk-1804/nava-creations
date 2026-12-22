import crypto from 'node:crypto';

const SVIX_TIMESTAMP_TOLERANCE_SECONDS = 300; // 5 minutes replay protection

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Resend (Svix HMAC-SHA256) webhook signature using raw request body.
 * Fails closed whenever secret or required headers are missing, invalid, or stale (> 5 min).
 */
export function verifyResendSvixSignature(params: {
  rawBody: string;
  svixId: string | null;
  svixTimestamp: string | null;
  svixSignature: string | null;
  secret: string | undefined;
  nowEpochSeconds?: number;
}): boolean {
  const secret = (params.secret || '').trim();
  const svixId = (params.svixId || '').trim();
  const svixTs = (params.svixTimestamp || '').trim();
  const svixSigHeader = (params.svixSignature || '').trim();

  if (!secret || secret.length < 12 || !svixId || !svixTs || !svixSigHeader) {
    return false;
  }

  const tsNum = Number(svixTs);
  const nowSec = params.nowEpochSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > SVIX_TIMESTAMP_TOLERANCE_SECONDS) {
    return false;
  }

  let keyBytes: Buffer;
  try {
    const rawKey = secret.startsWith('whsec_') ? secret.slice(6) : secret;
    keyBytes = Buffer.from(rawKey, 'base64');
    if (keyBytes.length === 0) return false;
  } catch {
    return false;
  }

  const signedPayload = `${svixId}.${svixTs}.${params.rawBody}`;
  const expectedBase64 = crypto
    .createHmac('sha256', keyBytes)
    .update(signedPayload, 'utf8')
    .digest('base64');

  // Header format: "v1,<sig1> v1,<sig2>"
  const candidates = svixSigHeader.split(/\s+/).filter(Boolean);
  for (const part of candidates) {
    const [version, sig] = part.split(',');
    if (version === 'v1' && sig && timingSafeStringEqual(sig, expectedBase64)) {
      return true;
    }
  }
  return false;
}

/**
 * Verifies Brevo webhook signature (HMAC-SHA256 hex/base64 of raw body OR constant-time bearer/token).
 * Fails closed whenever secret or credentials are missing or mismatched.
 */
export function verifyBrevoWebhookSignature(params: {
  rawBody: string;
  signatureHeader: string | null;
  tokenHeader: string | null;
  authorizationHeader: string | null;
  secret: string | undefined;
}): boolean {
  const secret = (params.secret || '').trim();
  if (!secret || secret.length < 12) return false;

  const sig = (params.signatureHeader || '').trim();
  if (sig) {
    const expectedHex = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('hex');
    const expectedBase64 = crypto.createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('base64');
    if (
      timingSafeStringEqual(sig.toLowerCase(), expectedHex.toLowerCase()) ||
      timingSafeStringEqual(sig, expectedBase64)
    ) {
      return true;
    }
    return false;
  }

  const directToken = (params.tokenHeader || '').trim();
  if (directToken && timingSafeStringEqual(directToken, secret)) {
    return true;
  }

  const auth = (params.authorizationHeader || '').trim();
  if (auth.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer && timingSafeStringEqual(bearer, secret)) {
      return true;
    }
  }

  return false;
}
