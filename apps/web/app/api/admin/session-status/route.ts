import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { verifyAdminSession } from '@/lib/auth';
import { MemoryRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';
import { isIsolatedTestGate } from '@/lib/env-validator';

const sessionStatusRateLimiter = new MemoryRateLimiter();

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  Pragma: 'no-cache',
};

/**
 * Lightweight, non-PII admin session status check for storefront client hydration.
 * Never exposes userId, email, phone, or name.
 */
export async function GET(request: NextRequest) {
  const isProd = process.env.NODE_ENV === 'production';
  const ipResolution = resolveClientIp(request);
  const clientIp = ipResolution.clientIp;
  const hostname = request.nextUrl.hostname;
  const isLoopbackHost = hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
  const isLoopbackDev =
    ((!isProd && (clientIp === '127.0.0.1' || clientIp === '::1')) ||
      (isIsolatedTestGate() && isLoopbackHost)) &&
    !request.headers.get('x-forwarded-for');

  if (!isLoopbackDev) {
    const ipHash = crypto.createHash('sha256').update(clientIp).digest('hex').slice(0, 16);
    const rateKey = `admin-session-status:${ipHash}`;

    const limitCheck = sessionStatusRateLimiter.check(rateKey, 60, 60 * 1000);
    if (!limitCheck.allowed) {
      return NextResponse.json(
        { error: 'Too many requests' },
        {
          status: 429,
          headers: {
            ...NO_STORE_HEADERS,
            'Retry-After': String(limitCheck.resetInSeconds),
            'X-RateLimit-Limit': '60',
            'X-RateLimit-Remaining': '0',
          },
        }
      );
    }
    sessionStatusRateLimiter.recordFailure(rateKey, 60 * 1000);
  }

  const adminAuth = await verifyAdminSession(request);
  if (!adminAuth) {
    return NextResponse.json(
      { isAdmin: false },
      { status: 200, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { isAdmin: true, role: adminAuth.role },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}
