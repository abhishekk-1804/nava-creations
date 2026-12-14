import crypto from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { prisma, Prisma } from '@nava/db';
import { isGuestCapabilityActive, type GuestCapabilityScope } from '@nava/domain';
import { verifyAdminSession, verifyAdminServerSession } from './auth';
import { verifyCustomerSession, verifyCustomerServerSession } from './customer-auth';
import { getRuntimeSigningSecret } from './env-validator';

const ORDER_VIEW_COOKIE_TTL_SEC = 3600; // 1 hour short-TTL checkout/OTP view cookie
const DEFAULT_SIGNED_LINK_TTL_SEC = 24 * 3600; // 24 hours for emailed/shared signed link
const DEFAULT_DB_CAPABILITY_TTL_SEC = 24 * 3600; // 24 hours capability validity in DB
export const CHECKOUT_SESSION_COOKIE = 'nava_checkout_sid';

function getOrderSigningSecret(): string {
  return getRuntimeSigningSecret('Order access link signing');
}

function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

export function hashGuestCapabilityToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken.trim()).digest('hex');
}

export function generateRandomCapabilityToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function shouldSetSecureCookie(request?: NextRequest): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  const proto = request?.headers.get('x-forwarded-proto') || request?.nextUrl?.protocol;
  return proto === 'https' || proto === 'https:';
}

export function buildCheckoutSessionActorKey(sid: string): string {
  return `sid:${sid}`;
}

export function getOrMintCheckoutSessionId(request: NextRequest): { sid: string; isNew: boolean } {
  const rawCookie = request.cookies.get(CHECKOUT_SESSION_COOKIE)?.value?.trim();
  if (rawCookie) {
    const parts = rawCookie.split('.');
    const sidPart = parts[0] || '';
    const sigPart = parts[1] || '';
    if (parts.length === 2 && /^[0-9a-f-]{16,64}$/i.test(sidPart) && sigPart.length === 64) {
      const expected = crypto
        .createHmac('sha256', getOrderSigningSecret())
        .update(`csid:${sidPart}`)
        .digest('hex');
      if (timingSafeHexEqual(sigPart, expected)) {
        return { sid: sidPart, isNew: false };
      }
    }
  }
  return { sid: crypto.randomUUID(), isNew: true };
}

export function attachCheckoutSessionCookie(
  response: NextResponse,
  sid: string,
  request?: NextRequest
): void {
  const sig = crypto
    .createHmac('sha256', getOrderSigningSecret())
    .update(`csid:${sid}`)
    .digest('hex');
  response.cookies.set({
    name: CHECKOUT_SESSION_COOKIE,
    value: `${sid}.${sig}`,
    httpOnly: true,
    secure: shouldSetSecureCookie(request),
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 3600,
  });
}

/**
 * Generates an expiring HMAC-signed short-lived access token for a specific orderNumber.
 * Format: `v2.<expUnixSec>.<64-char hex HMAC>`
 */
export function generateSignedOrderLinkToken(
  orderNumber: string,
  ttlSeconds = DEFAULT_SIGNED_LINK_TTL_SEC
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = crypto
    .createHmac('sha256', getOrderSigningSecret())
    .update(`v2:${orderNumber}:${exp}`)
    .digest('hex');
  return `v2.${exp}.${sig}`;
}

export function verifySignedOrderLinkToken(orderNumber: string, token: string | null | undefined): boolean {
  if (!token || typeof token !== 'string') return false;
  const trimmed = token.trim();
  if (!trimmed.startsWith('v2.')) return false;
  const parts = trimmed.split('.');
  if (parts.length !== 3) return false;
  const exp = Number(parts[1]);
  const sig = parts[2];
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false;
  }
  if (!sig || sig.length !== 64) return false;
  const expectedSig = crypto
    .createHmac('sha256', getOrderSigningSecret())
    .update(`v2:${orderNumber}:${exp}`)
    .digest('hex');
  return timingSafeHexEqual(sig, expectedSig);
}

/**
 * Persists a CSPRNG high-entropy capability token stored solely as a SHA-256 hash.
 */
export async function issueDbGuestOrderCapability(params: {
  orderId: string;
  scope?: GuestCapabilityScope;
  ttlSeconds?: number;
  txClient?: Prisma.TransactionClient;
}): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateRandomCapabilityToken();
  const tokenHash = hashGuestCapabilityToken(rawToken);
  const ttl = params.ttlSeconds ?? DEFAULT_DB_CAPABILITY_TTL_SEC;
  const expiresAt = new Date(Date.now() + ttl * 1000);
  const scope: GuestCapabilityScope = params.scope ?? 'FULL';
  const db = params.txClient ?? prisma;

  try {
    await db.guestOrderCapability.create({
      data: {
        orderId: params.orderId,
        tokenHash,
        scope,
        expiresAt,
      },
    });
  } catch (err) {
    if (process.env.NODE_ENV === 'production') {
      throw err;
    }
  }

  return { rawToken, expiresAt };
}

export async function revokeOrderGuestCapabilities(orderId: string): Promise<number> {
  const res = await prisma.guestOrderCapability.updateMany({
    where: { orderId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return res.count;
}

function scopeSatisfies(granted: GuestCapabilityScope, required: GuestCapabilityScope): boolean {
  if (granted === 'FULL') return true;
  return required === 'TRACK_READ';
}

export async function verifyDbGuestOrderCapability(
  orderId: string | undefined,
  candidateToken: string | null | undefined,
  requiredScope: GuestCapabilityScope = 'FULL'
): Promise<{ matched: boolean; authorized: boolean; scope?: GuestCapabilityScope }> {
  if (!orderId || !candidateToken || typeof candidateToken !== 'string') {
    return { matched: false, authorized: false };
  }
  const trimmed = candidateToken.trim();
  if (!/^[0-9a-f]{64}$/i.test(trimmed)) {
    return { matched: false, authorized: false };
  }

  const tokenHash = hashGuestCapabilityToken(trimmed);
  try {
    const record = await prisma.guestOrderCapability.findUnique({
      where: { tokenHash },
      select: { orderId: true, scope: true, expiresAt: true, revokedAt: true },
    });
    if (!record) {
      return { matched: false, authorized: false };
    }
    if (record.orderId !== orderId) {
      return { matched: true, authorized: false };
    }
    if (!isGuestCapabilityActive(record)) {
      return { matched: true, authorized: false };
    }
    const grantedScope = (record.scope === 'TRACK_READ' ? 'TRACK_READ' : 'FULL') as GuestCapabilityScope;
    return {
      matched: true,
      authorized: scopeSatisfies(grantedScope, requiredScope),
      scope: grantedScope,
    };
  } catch {
    return { matched: false, authorized: false };
  }
}

/**
 * Enforces same-origin validation on cookie-authenticated mutations to mitigate CSRF.
 */
export function verifySameOriginMutation(request: NextRequest): boolean {
  const fetchSite = (request.headers.get('sec-fetch-site') || '').toLowerCase().trim();
  if (fetchSite === 'cross-site') {
    return false;
  }

  const expectedHost = (
    (
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      request.nextUrl?.host ||
      ''
    )
      .split(',')[0] || ''
  )
    .trim()
    .toLowerCase();

  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (expectedHost && originHost !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  } else {
    const referer = request.headers.get('referer');
    if (referer) {
      try {
        const refererHost = new URL(referer).host.toLowerCase();
        if (expectedHost && refererHost !== expectedHost) {
          return false;
        }
      } catch {
        return false;
      }
    }
  }

  return true;
}

export function attachScopedOrderViewCookies(
  response: NextResponse,
  orderNumber: string,
  ttlSeconds = ORDER_VIEW_COOKIE_TTL_SEC,
  rawCapabilityToken?: string,
  scope: GuestCapabilityScope = 'FULL',
  request?: NextRequest
): string {
  const tokenValue = rawCapabilityToken || generateSignedOrderLinkToken(orderNumber, ttlSeconds);
  const secureFlag = shouldSetSecureCookie(request);

  if (scope === 'TRACK_READ') {
    response.cookies.set({
      name: `nava_track_${orderNumber}`,
      value: tokenValue,
      httpOnly: true,
      secure: secureFlag,
      sameSite: 'lax',
      path: '/api/orders/track-lookup',
      maxAge: ttlSeconds,
    });
    return tokenValue;
  }

  response.cookies.set({
    name: `nava_order_${orderNumber}`,
    value: tokenValue,
    httpOnly: true,
    secure: secureFlag,
    sameSite: 'lax',
    path: `/api/orders/${orderNumber}`,
    maxAge: ttlSeconds,
  });

  response.cookies.set({
    name: `nava_order_view_${orderNumber}`,
    value: tokenValue,
    httpOnly: true,
    secure: secureFlag,
    sameSite: 'lax',
    path: `/orders/${orderNumber}`,
    maxAge: ttlSeconds,
  });

  response.cookies.set({
    name: `nava_intent_${orderNumber}`,
    value: tokenValue,
    httpOnly: true,
    secure: secureFlag,
    sameSite: 'lax',
    path: '/api/payments/create-intent',
    maxAge: ttlSeconds,
  });

  return tokenValue;
}

export async function verifyOrderCandidateToken(
  order: { id?: string; orderNumber: string; createdAt: Date; userId?: string | null },
  candidateToken: string | null | undefined,
  requiredScope: GuestCapabilityScope = 'FULL'
): Promise<{ authorized: boolean; statusCode: 200 | 401 | 403; scope?: GuestCapabilityScope }> {
  if (!candidateToken || typeof candidateToken !== 'string') {
    return { authorized: false, statusCode: 401 };
  }
  const trimmed = candidateToken.trim();

  if (verifySignedOrderLinkToken(order.orderNumber, trimmed)) {
    return { authorized: true, statusCode: 200, scope: 'FULL' };
  }

  const dbCheck = await verifyDbGuestOrderCapability(order.id, trimmed, requiredScope);
  if (dbCheck.authorized) {
    return { authorized: true, statusCode: 200, scope: dbCheck.scope };
  }
  if (dbCheck.matched && dbCheck.scope === 'TRACK_READ' && requiredScope === 'FULL') {
    return { authorized: false, statusCode: 403, scope: 'TRACK_READ' };
  }

  return { authorized: false, statusCode: 401 };
}

/**
 * Authorizes an incoming API NextRequest to read/act on an order.
 * Fails closed with 401 (unauthenticated/invalid credential) or 403 (forbidden scope/wrong owner/CSRF).
 */
export async function authorizeOrderApiRequest(
  request: NextRequest,
  order: { id?: string; orderNumber: string; createdAt: Date; userId?: string | null },
  options?: { requiredScope?: GuestCapabilityScope; isMutation?: boolean }
): Promise<{
  authorized: boolean;
  statusCode: 200 | 401 | 403;
  actorType: 'admin' | 'owner' | 'cookie' | 'signed_link' | 'none';
  scope?: GuestCapabilityScope;
}> {
  const requiredScope: GuestCapabilityScope = options?.requiredScope ?? 'FULL';
  const isMutation = options?.isMutation ?? request.method !== 'GET';

  const adminSession = await verifyAdminSession(request);
  if (adminSession) {
    if (isMutation && !verifySameOriginMutation(request)) {
      return { authorized: false, statusCode: 403, actorType: 'none' };
    }
    return { authorized: true, statusCode: 200, actorType: 'admin', scope: 'FULL' };
  }

  const customerSession = await verifyCustomerSession(request);
  if (order.userId && customerSession && customerSession.userId === order.userId) {
    if (isMutation && !verifySameOriginMutation(request)) {
      return { authorized: false, statusCode: 403, actorType: 'none' };
    }
    return { authorized: true, statusCode: 200, actorType: 'owner', scope: 'FULL' };
  }

  // Explicitly supplied header credential is validated strictly
  const headerToken =
    request.headers.get('x-guest-order-token') ||
    request.headers.get('x-order-access-token');
  if (headerToken !== null) {
    const res = await verifyOrderCandidateToken(order, headerToken, requiredScope);
    return res.authorized
      ? { authorized: true, statusCode: 200, actorType: 'cookie', scope: res.scope }
      : { authorized: false, statusCode: res.statusCode, actorType: 'none', scope: res.scope };
  }

  // Signed short-lived URL link token (?token=...) — read-only, never guest capability tokens
  const queryToken = request.nextUrl.searchParams.get('token');
  if (queryToken !== null) {
    if (isMutation) {
      return { authorized: false, statusCode: 403, actorType: 'none' };
    }
    return verifySignedOrderLinkToken(order.orderNumber, queryToken)
      ? { authorized: true, statusCode: 200, actorType: 'signed_link', scope: 'FULL' }
      : { authorized: false, statusCode: 401, actorType: 'none' };
  }

  // Scoped HttpOnly cookies
  const candidates: Array<{ token?: string; isTrackCookie: boolean }> = [
    { token: request.cookies.get(`nava_order_${order.orderNumber}`)?.value, isTrackCookie: false },
    { token: request.cookies.get(`nava_order_view_${order.orderNumber}`)?.value, isTrackCookie: false },
    { token: request.cookies.get(`nava_intent_${order.orderNumber}`)?.value, isTrackCookie: false },
    { token: request.cookies.get(`nava_track_${order.orderNumber}`)?.value, isTrackCookie: true },
  ];

  for (const cand of candidates) {
    if (!cand.token) continue;
    const res = await verifyOrderCandidateToken(order, cand.token, requiredScope);
    if (res.authorized) {
      if (cand.isTrackCookie && requiredScope === 'FULL') {
        return { authorized: false, statusCode: 403, actorType: 'none', scope: 'TRACK_READ' };
      }
      if (isMutation && !verifySameOriginMutation(request)) {
        return { authorized: false, statusCode: 403, actorType: 'none' };
      }
      return { authorized: true, statusCode: 200, actorType: 'cookie', scope: res.scope };
    }
    if (res.statusCode === 403) {
      return { authorized: false, statusCode: 403, actorType: 'none', scope: res.scope };
    }
  }

  if (customerSession) {
    return { authorized: false, statusCode: 403, actorType: 'none' };
  }

  return { authorized: false, statusCode: 401, actorType: 'none' };
}

/**
 * Authorizes a Next.js Server Component render for `/orders/[orderNumber]`.
 */
export async function authorizeOrderPageRender(params: {
  order: { id?: string; orderNumber: string; createdAt: Date; userId?: string | null } | null;
  orderNumber: string;
  queryToken?: string | null;
}): Promise<{ authorized: boolean; actorType: 'admin' | 'owner' | 'cookie' | 'signed_link' | 'none' }> {
  const adminSession = await verifyAdminServerSession();
  if (adminSession) {
    return { authorized: true, actorType: 'admin' };
  }

  if (!params.order) {
    return { authorized: false, actorType: 'none' };
  }

  if (params.order.userId) {
    const customerSession = await verifyCustomerServerSession();
    if (customerSession && customerSession.userId === params.order.userId) {
      return { authorized: true, actorType: 'owner' };
    }
  }

  const { cookies } = await import('next/headers');
  const cookieStore = await cookies();
  const cookieToken =
    cookieStore.get(`nava_order_view_${params.orderNumber}`)?.value ||
    cookieStore.get(`nava_order_${params.orderNumber}`)?.value;

  const cookieCheck = await verifyOrderCandidateToken(params.order, cookieToken, 'FULL');
  if (cookieCheck.authorized) {
    return { authorized: true, actorType: 'cookie' };
  }

  if (verifySignedOrderLinkToken(params.orderNumber, params.queryToken)) {
    return { authorized: true, actorType: 'signed_link' };
  }

  return { authorized: false, actorType: 'none' };
}
