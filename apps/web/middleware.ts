import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { assertProductionSecrets, isIsolatedTestGate } from './lib/env-validator';
import { verifyProductTestToken } from './lib/test-product-link';
import {
  buildCatalogRateLimitedResponse,
  buildCatalogStatusResponse,
  buildCatalogUnavailableResponse,
} from './lib/catalog-status-html';
import {
  checkPreviewEndpointRateLimit,
  resolveCollectionGuardStatus,
  resolveProductGuardStatus,
} from './lib/catalog-guard-cache';
import { resolveClientIp } from './lib/proxy-trust';
import { buildRequestRedirectUrl } from './lib/redirect-utils';

/**
 * Next.js Node Middleware for NAVA CREATIONS
 *
 * Enforces security boundaries, Supabase session refreshing, route protection,
 * and pre-render catalog HTTP status guards (true 404/410/308 on /products/* & /collections/*).
 */
function hasValidSignedTokenShape(token: string | undefined): boolean {
  if (!token) return false;
  const trimmed = token.trim();
  if (trimmed.length < 32) return false;
  const parts = trimmed.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return false;
  const expiryMs = Number(parts[1]);
  return Number.isFinite(expiryMs) && expiryMs > Date.now();
}

function safeDecodeSlugSegment(raw: string): string | null {
  try {
    const decoded = decodeURIComponent(raw);
    if (decoded.includes('\0')) return null;
    return decoded;
  } catch {
    return null;
  }
}

/** Build redirect URL preserving request.nextUrl public host/origin behind proxies. */
function buildMiddlewareRedirectUrl(request: NextRequest, destination: string) {
  return buildRequestRedirectUrl(request, destination);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // 0. Fail-closed Production Environment Verification for API and Admin routes
  if (process.env.NODE_ENV === 'production' && (pathname.startsWith('/api/') || pathname.startsWith('/admin'))) {
    try {
      assertProductionSecrets();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Configuration error';
      console.error('[SECURITY FATAL] Production secrets check failed:', msg);
      return NextResponse.json(
        { error: 'Server Configuration Error', message: 'Production security preconditions not satisfied.' },
        { status: 500 }
      );
    }
  }

  let catalogGuardDebug: { cacheStatus: 'HIT' | 'MISS' | 'RATE_LIMITED'; dbQueries: number } | null = null;
  const attachGuardDebugHeaders = (res: NextResponse): NextResponse => {
    if (catalogGuardDebug && isIsolatedTestGate()) {
      res.headers.set('X-Catalog-Guard-Cache', catalogGuardDebug.cacheStatus);
      res.headers.set('X-Catalog-Guard-DB-Queries', String(catalogGuardDebug.dbQueries));
    }
    return res;
  };

  const getGuardOptions = () => {
    const { clientIp } = resolveClientIp(request);
    const clientIpKey = crypto.createHash('sha256').update(clientIp).digest('hex').slice(0, 24);
    return { headers: request.headers, clientIpKey };
  };

  // 0.5 Catalog Pre-Render HTTP Status Guard (true 404 / 410 / 308 + isolated ?testToken preview)
  if (process.env.DATABASE_URL && pathname.startsWith('/products/')) {
    const rest = pathname.slice('/products/'.length);
    const guardOpts = getGuardOptions();
    const isPreviewRequest =
      rest === 'preview' ||
      rest.startsWith('preview/') ||
      Boolean(request.nextUrl.searchParams.get('testToken'));
    if (isPreviewRequest) {
      const previewLimit = await checkPreviewEndpointRateLimit(guardOpts.clientIpKey);
      if (!previewLimit.allowed) {
        return buildCatalogRateLimitedResponse(previewLimit.retryAfterSeconds);
      }
    }
    if (rest === 'preview' || rest.startsWith('preview/')) {
      const rawPreviewSeg = rest.startsWith('preview/') ? rest.slice('preview/'.length).split('/')[0] || '' : '';
      const previewSlug = safeDecodeSlugSegment(rawPreviewSeg);
      if (previewSlug === null || !previewSlug) {
        return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
      }
      const testToken = request.nextUrl.searchParams.get('testToken');
      let guard;
      try {
        guard = await resolveProductGuardStatus(previewSlug, guardOpts);
      } catch {
        return attachGuardDebugHeaders(buildCatalogUnavailableResponse(30));
      }
      catalogGuardDebug = { cacheStatus: guard.cacheStatus, dbQueries: guard.dbQueries };
      if (guard.rateLimited) {
        return attachGuardDebugHeaders(buildCatalogRateLimitedResponse(guard.retryAfterSeconds));
      }
      const entry = guard.entry;
      if (entry.kind === 'MISSING' || entry.kind === 'REDIRECT') {
        return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
      }
      if (entry.kind === 'ARCHIVED') {
        return attachGuardDebugHeaders(buildCatalogStatusResponse(410));
      }
      const nowMs = Date.now();
      const isLive = entry.kind === 'PUBLISHED' && (entry.publishAtMs === null || entry.publishAtMs <= nowMs);
      if (isLive) {
        const canonicalUrl = buildMiddlewareRedirectUrl(
          request,
          `/products/${encodeURIComponent(entry.slug)}`
        );
        const liveRedirect = NextResponse.redirect(canonicalUrl, 308);
        liveRedirect.headers.set('X-Robots-Tag', 'noindex, nofollow');
        liveRedirect.headers.set('Cache-Control', 'no-store');
        return attachGuardDebugHeaders(liveRedirect);
      }
      const hasValidToken = entry.kind === 'DRAFT' && verifyProductTestToken(entry.slug, testToken);
      if (!hasValidToken) {
        return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
      }
    } else {
      const slug = safeDecodeSlugSegment(rest.split('/')[0] || '');
      if (slug === null) {
        return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
      }
      if (slug) {
        const testToken = request.nextUrl.searchParams.get('testToken');
        let guard;
        try {
          guard = await resolveProductGuardStatus(slug, guardOpts);
        } catch {
          return attachGuardDebugHeaders(buildCatalogUnavailableResponse(30));
        }
        catalogGuardDebug = { cacheStatus: guard.cacheStatus, dbQueries: guard.dbQueries };
        if (guard.rateLimited) {
          return attachGuardDebugHeaders(buildCatalogRateLimitedResponse(guard.retryAfterSeconds));
        }
        const entry = guard.entry;

        if (entry.kind === 'MISSING') {
          return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
        }

        if (entry.kind === 'REDIRECT') {
          const targetPubMs = entry.targetPublishAtMs;
          if (targetPubMs === null || targetPubMs <= Date.now()) {
            const redirectUrl = buildMiddlewareRedirectUrl(
              request,
              `/products/${encodeURIComponent(entry.redirectSlug)}`
            );
            return attachGuardDebugHeaders(NextResponse.redirect(redirectUrl, 308));
          }
          return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
        }

        if (entry.kind === 'ARCHIVED') {
          return attachGuardDebugHeaders(buildCatalogStatusResponse(410));
        }

        const nowMs = Date.now();
        const isLive = entry.kind === 'PUBLISHED' && (entry.publishAtMs === null || entry.publishAtMs <= nowMs);
        if (!isLive) {
          if (entry.kind === 'DRAFT' && testToken && verifyProductTestToken(entry.slug, testToken)) {
            const previewUrl = request.nextUrl.clone();
            previewUrl.pathname = `/products/preview/${encodeURIComponent(entry.slug)}`;
            previewUrl.search = '';
            previewUrl.searchParams.set('testToken', testToken);
            const previewRes = NextResponse.rewrite(previewUrl, {
              request: { headers: request.headers },
            });
            previewRes.headers.set('X-Robots-Tag', 'noindex, nofollow');
            previewRes.headers.set('Cache-Control', 'no-store');
            return attachGuardDebugHeaders(previewRes);
          }
          return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
        }
      }
    }
  } else if (process.env.DATABASE_URL && pathname.startsWith('/collections/')) {
    const slug = safeDecodeSlugSegment(pathname.slice('/collections/'.length).split('/')[0] || '');
    if (slug === null) {
      return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
    }
    if (slug) {
      let guard;
      try {
        guard = await resolveCollectionGuardStatus(slug, getGuardOptions());
      } catch {
        return attachGuardDebugHeaders(buildCatalogUnavailableResponse(30));
      }
      catalogGuardDebug = { cacheStatus: guard.cacheStatus, dbQueries: guard.dbQueries };
      if (guard.rateLimited) {
        return attachGuardDebugHeaders(buildCatalogRateLimitedResponse(guard.retryAfterSeconds));
      }
      const entry = guard.entry;
      const nowMs = Date.now();
      const isLive = Boolean(
        entry && entry.kind === 'PUBLISHED' && (entry.publishAtMs === null || entry.publishAtMs <= nowMs)
      );
      if (!isLive) {
        return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
      }
    }
  } else if (pathname.startsWith('/categories/')) {
    const rawCatSeg = pathname.slice('/categories/'.length).split('/')[0] || '';
    if (rawCatSeg && safeDecodeSlugSegment(rawCatSeg) === null) {
      return attachGuardDebugHeaders(buildCatalogStatusResponse(404));
    }
  }

  // Initial response with request headers propagated
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  // 1. Refresh Supabase user session via @supabase/ssr
  let supabaseUser: { id: string; role?: string; user_metadata?: Record<string, unknown> } | null = null;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (
    supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('placeholder') &&
    !supabaseAnonKey.includes('placeholder') &&
    supabaseUrl.startsWith('http')
  ) {
    try {
      const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
            response = NextResponse.next({
              request,
            });
            cookiesToSet.forEach(({ name, value, options }) =>
              response.cookies.set(name, value, options)
            );
          },
        },
      });

      const { data, error } = await supabase.auth.getUser();
      if (!error && data?.user) {
        supabaseUser = data.user;
      }
    } catch (_supabaseErr) {
      // Continue gracefully if Supabase cloud is unreachable or in offline test mode
    }
  }

  // Customer session resolution (Supabase User OR unexpired signed local/test session cookie)
  const customerCookieName = process.env.CUSTOMER_COOKIE_NAME || 'nava_customer_session';
  const customerSessionCookie = request.cookies.get(customerCookieName);
  const hasCustomerSession = Boolean(
    supabaseUser ||
    hasValidSignedTokenShape(customerSessionCookie?.value)
  );

  // Admin session resolution (Strict Studio Admin: Supabase Admin Role OR unexpired signed studio session cookie)
  // CRITICAL ZERO-TRUST FIX: Never treat generic supabaseUser.role === 'authenticated' as an admin.
  const adminCookieName = process.env.SESSION_COOKIE_NAME || 'nava_admin_session';
  const adminSessionCookie = request.cookies.get(adminCookieName);
  const hasAdminSession = Boolean(
    (supabaseUser && (supabaseUser.user_metadata?.role === 'SUPER_ADMIN' || supabaseUser.user_metadata?.role === 'STORE_MANAGER')) ||
    hasValidSignedTokenShape(adminSessionCookie?.value)
  );

  // 2. Customer Login Route Handling:
  // If an authenticated customer visits /login, automatically redirect them to /account (or original redirect target)
  if (
    pathname === '/login' &&
    hasCustomerSession &&
    !request.nextUrl.searchParams.has('reauth') &&
    !request.nextUrl.searchParams.has('error') &&
    !request.nextUrl.searchParams.has('resetToken')
  ) {
    const { sanitizeRedirectPath } = await import('@/lib/redirect-utils');
    const destination = sanitizeRedirectPath(request.nextUrl.searchParams.get('redirect'), '/account');
    return NextResponse.redirect(buildMiddlewareRedirectUrl(request, destination));
  }

  // Admin Login Route Handling:
  // If an authenticated admin visits /admin/login, redirect to safe ?next=/?redirect= or /admin
  if (
    pathname === '/admin/login' &&
    hasAdminSession &&
    !request.nextUrl.searchParams.has('reauth')
  ) {
    const { sanitizeRedirectPath } = await import('@/lib/redirect-utils');
    const rawTarget =
      request.nextUrl.searchParams.get('next') ?? request.nextUrl.searchParams.get('redirect');
    const destination = sanitizeRedirectPath(rawTarget, '/admin');
    return NextResponse.redirect(buildMiddlewareRedirectUrl(request, destination));
  }

  // 3. Customer Account Protection:
  // Restrict unauthenticated access to /account hierarchy (allow /account/wishlist for guest local wishlist fallback)
  if (pathname.startsWith('/account') && pathname !== '/account/wishlist') {
    if (!hasCustomerSession) {
      const loginUrl = buildMiddlewareRedirectUrl(request, '/login');
      loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search || ''}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  // 4. Administrative Route Protection:
  // Restrict unauthenticated access to /admin hierarchy (except /admin/login)
  if (pathname.startsWith('/admin') && pathname !== '/admin/login') {
    if (!hasAdminSession) {
      const loginUrl = buildMiddlewareRedirectUrl(request, '/admin/login');
      loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search || ''}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  // 5. Route-specific indexing policy (global security headers live in next.config.mjs)
  // Enforce noindex on private administrative, order-tracking, checkout, and API routes
  if (
    pathname.startsWith('/products/preview') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/orders') ||
    pathname.startsWith('/checkout') ||
    pathname.startsWith('/api')
  ) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return attachGuardDebugHeaders(response);
}

export const config = {
  runtime: 'nodejs',
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico, sitemap.xml, robots.txt
     */
    '/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt).*)',
  ],
};
