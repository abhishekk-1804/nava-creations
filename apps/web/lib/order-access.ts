import crypto from 'node:crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { OrderService } from './order-service';
import { verifyAdminSession, verifyAdminServerSession } from './auth';
import { verifyCustomerSession, verifyCustomerServerSession } from './customer-auth';
import { getRuntimeSigningSecret } from './env-validator';

const ORDER_VIEW_COOKIE_TTL_SEC = 3600; // 1 hour short-TTL checkout/OTP view cookie
const DEFAULT_SIGNED_LINK_TTL_SEC = 24 * 3600; // 24 hours for emailed/shared signed link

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

export function attachScopedOrderViewCookies(
  response: NextResponse,
  orderNumber: string,
  ttlSeconds = ORDER_VIEW_COOKIE_TTL_SEC,
  legacyGuestToken?: string
): string {
  const signedToken = generateSignedOrderLinkToken(orderNumber, ttlSeconds);
  const secureFlag = process.env.NODE_ENV === 'production';

  response.cookies.set({
    name: `nava_order_${orderNumber}`,
    value: legacyGuestToken || signedToken,
    httpOnly: true,
    secure: secureFlag,
    sameSite: 'lax',
    path: `/api/orders/${orderNumber}`,
    maxAge: ttlSeconds,
  });

  response.cookies.set({
    name: `nava_order_view_${orderNumber}`,
    value: signedToken,
    httpOnly: true,
    secure: secureFlag,
    sameSite: 'lax',
    path: `/orders/${orderNumber}`,
    maxAge: ttlSeconds,
  });

  response.cookies.set({
    name: `nava_intent_${orderNumber}`,
    value: signedToken,
    httpOnly: true,
    secure: secureFlag,
    sameSite: 'lax',
    path: `/api/payments/create-intent`,
    maxAge: ttlSeconds,
  });

  return signedToken;
}

export function verifyOrderCandidateToken(
  order: { orderNumber: string; createdAt: Date; userId?: string | null },
  candidateToken: string | null | undefined,
  allowLegacyGuestToken = false
): boolean {
  if (!candidateToken || typeof candidateToken !== 'string') return false;
  const trimmed = candidateToken.trim();

  if (verifySignedOrderLinkToken(order.orderNumber, trimmed)) {
    return true;
  }

  // Backward-compatible 64-char checkout guest token (only on cookie/header for guest orders)
  if (allowLegacyGuestToken && !order.userId && trimmed.length === 64) {
    return OrderService.verifyGuestAccessToken(order.orderNumber, order.createdAt, trimmed);
  }

  return false;
}

/**
 * Authorizes an incoming API NextRequest to read/act on an order.
 * Access is granted ONLY if visitor is:
 * 1. Verified Studio Admin
 * 2. Order owner (matching customer userId)
 * 3. Holder of a scoped checkout/OTP order-view cookie or header token
 * 4. Holder of a valid expiring signed short-lived link token (?token=...)
 */
export async function authorizeOrderApiRequest(
  request: NextRequest,
  order: { orderNumber: string; createdAt: Date; userId?: string | null }
): Promise<{ authorized: boolean; actorType: 'admin' | 'owner' | 'cookie' | 'signed_link' | 'none' }> {
  const adminSession = await verifyAdminSession(request);
  if (adminSession) {
    return { authorized: true, actorType: 'admin' };
  }

  if (order.userId) {
    const customerSession = await verifyCustomerSession(request);
    if (customerSession && customerSession.userId === order.userId) {
      return { authorized: true, actorType: 'owner' };
    }
  }

  // If caller explicitly supplied a token via header or ?token=, validate THAT credential strictly
  const headerToken =
    request.headers.get('x-guest-order-token') ||
    request.headers.get('x-order-access-token');
  if (headerToken !== null) {
    return verifyOrderCandidateToken(order, headerToken, true)
      ? { authorized: true, actorType: 'cookie' }
      : { authorized: false, actorType: 'none' };
  }

  const queryToken = request.nextUrl.searchParams.get('token');
  if (queryToken !== null) {
    return verifySignedOrderLinkToken(order.orderNumber, queryToken)
      ? { authorized: true, actorType: 'signed_link' }
      : { authorized: false, actorType: 'none' };
  }

  const cookieToken =
    request.cookies.get(`nava_order_${order.orderNumber}`)?.value ||
    request.cookies.get(`nava_order_view_${order.orderNumber}`)?.value ||
    request.cookies.get(`nava_intent_${order.orderNumber}`)?.value;
  if (verifyOrderCandidateToken(order, cookieToken, true)) {
    return { authorized: true, actorType: 'cookie' };
  }

  return { authorized: false, actorType: 'none' };
}

/**
 * Authorizes a Next.js Server Component render for `/orders/[orderNumber]`.
 */
export async function authorizeOrderPageRender(params: {
  order: { orderNumber: string; createdAt: Date; userId?: string | null } | null;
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

  if (verifyOrderCandidateToken(params.order, cookieToken, true)) {
    return { authorized: true, actorType: 'cookie' };
  }

  if (verifySignedOrderLinkToken(params.orderNumber, params.queryToken)) {
    return { authorized: true, actorType: 'signed_link' };
  }

  return { authorized: false, actorType: 'none' };
}
