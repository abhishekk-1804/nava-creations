import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import { prisma } from '@nava/db';
import { assertProductionSecrets } from './lib/env-validator';
import { verifyProductTestToken } from './lib/test-product-link';
import { buildCatalogStatusResponse } from './lib/catalog-status-html';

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

  // 0.5 Catalog Pre-Render HTTP Status Guard (true 404 / 410 / 308 + isolated ?testToken preview)
  if (process.env.DATABASE_URL && pathname.startsWith('/products/')) {
    const rest = pathname.slice('/products/'.length);
    if (rest.startsWith('preview/')) {
      const previewSlug = decodeURIComponent(rest.slice('preview/'.length).split('/')[0] || '');
      const testToken = request.nextUrl.searchParams.get('testToken');
      const prod = previewSlug
        ? await prisma.product
            .findUnique({
              where: { slug: previewSlug },
              select: { slug: true, status: true, publishAt: true },
            })
            .catch(() => null)
        : null;
      if (!prod) {
        return buildCatalogStatusResponse(404);
      }
      if (prod.status === 'ARCHIVED') {
        return buildCatalogStatusResponse(410);
      }
      const isLive = prod.status === 'PUBLISHED' && (!prod.publishAt || prod.publishAt <= new Date());
      const hasValidToken = prod.status === 'DRAFT' && verifyProductTestToken(prod.slug, testToken);
      if (!isLive && !hasValidToken) {
        return buildCatalogStatusResponse(404);
      }
    } else {
      const slug = decodeURIComponent(rest.split('/')[0] || '');
      if (slug) {
        const testToken = request.nextUrl.searchParams.get('testToken');
        const prod = await prisma.product
          .findUnique({
            where: { slug },
            select: { slug: true, status: true, publishAt: true },
          })
          .catch(() => null);

        if (!prod) {
          const redirectRow = await prisma.slugRedirect
            .findUnique({
              where: { oldSlug: slug },
              include: { product: { select: { slug: true, status: true, publishAt: true } } },
            })
            .catch(() => null);
          const target = redirectRow?.product;
          if (
            target &&
            target.status === 'PUBLISHED' &&
            (!target.publishAt || target.publishAt <= new Date())
          ) {
            return NextResponse.redirect(
              new URL(`/products/${encodeURIComponent(target.slug)}`, request.url),
              308
            );
          }
          return buildCatalogStatusResponse(404);
        }

        if (prod.status === 'ARCHIVED') {
          return buildCatalogStatusResponse(410);
        }

        const isLive = prod.status === 'PUBLISHED' && (!prod.publishAt || prod.publishAt <= new Date());
        if (!isLive) {
          if (prod.status === 'DRAFT' && testToken && verifyProductTestToken(prod.slug, testToken)) {
            const previewUrl = new URL(
              `/products/preview/${encodeURIComponent(prod.slug)}?testToken=${encodeURIComponent(testToken)}`,
              request.url
            );
            const previewRes = NextResponse.rewrite(previewUrl, {
              request: { headers: request.headers },
            });
            previewRes.headers.set('X-Robots-Tag', 'noindex, nofollow');
            previewRes.headers.set('Cache-Control', 'no-store');
            return previewRes;
          }
          return buildCatalogStatusResponse(404);
        }
      }
    }
  } else if (process.env.DATABASE_URL && pathname.startsWith('/collections/')) {
    const slug = decodeURIComponent(pathname.slice('/collections/'.length).split('/')[0] || '');
    if (slug) {
      const col = await prisma.collection
        .findUnique({
          where: { slug },
          select: { status: true, publishAt: true },
        })
        .catch(() => null);
      if (!col || col.status !== 'PUBLISHED' || (col.publishAt && col.publishAt > new Date())) {
        return buildCatalogStatusResponse(404);
      }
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
    !request.nextUrl.searchParams.has('error')
  ) {
    const { sanitizeRedirectPath } = await import('@/lib/redirect-utils');
    const destination = sanitizeRedirectPath(request.nextUrl.searchParams.get('redirect'), '/account');
    return NextResponse.redirect(new URL(destination, request.url));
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
    return NextResponse.redirect(new URL(destination, request.url));
  }

  // 3. Customer Account Protection:
  // Restrict unauthenticated access to /account hierarchy
  if (pathname.startsWith('/account')) {
    if (!hasCustomerSession) {
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search || ''}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  // 4. Administrative Route Protection:
  // Restrict unauthenticated access to /admin hierarchy (except /admin/login)
  if (pathname.startsWith('/admin') && pathname !== '/admin/login') {
    if (!hasAdminSession) {
      const loginUrl = new URL('/admin/login', request.url);
      loginUrl.searchParams.set('redirect', `${pathname}${request.nextUrl.search || ''}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  // 5. Route-specific indexing policy (global security headers live in next.config.mjs)
  // Enforce noindex on private administrative, order-tracking, checkout, and API routes
  if (
    pathname.startsWith('/admin') ||
    pathname.startsWith('/orders') ||
    pathname.startsWith('/checkout') ||
    pathname.startsWith('/api')
  ) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }

  return response;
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
