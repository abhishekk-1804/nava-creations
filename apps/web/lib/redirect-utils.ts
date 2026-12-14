import type { NextRequest } from 'next/server';

const SAFE_HOST_RE = /^(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(:\d{1,5})?$/;

/**
 * Builds an absolute URL rooted at the incoming request host/protocol (never hardcoded localhost:3000)
 * while strictly validating host headers against CRLF/path injection.
 */
export function buildRequestRedirectUrl(request: NextRequest, destination: string): URL {
  const trustProxy = process.env.TRUST_PROXY === 'true';
  const rawForwardedHost = trustProxy
    ? (request.headers.get('x-forwarded-host') || '').split(',')[0]?.trim()
    : '';
  const rawHost = rawForwardedHost || (request.headers.get('host') || '').split(',')[0]?.trim() || '';
  const safeHost = SAFE_HOST_RE.test(rawHost) ? rawHost : request.nextUrl.host || 'localhost:3000';

  const rawForwardedProto = trustProxy
    ? (request.headers.get('x-forwarded-proto') || '').split(',')[0]?.trim().toLowerCase()
    : '';
  const safeProto =
    rawForwardedProto === 'http' || rawForwardedProto === 'https'
      ? rawForwardedProto
      : request.nextUrl.protocol === 'https:'
        ? 'https'
        : 'http';

  const parsed = new URL(destination, 'http://nava-origin.invalid');
  return new URL(`${parsed.pathname}${parsed.search}${parsed.hash}`, `${safeProto}://${safeHost}`);
}

/**
 * Strictly validates and normalizes post-authentication redirect paths.
 * Blocks open redirects including protocol-relative URLs (//evil.com),
 * backslashes (/\evil.com), URL-encoded variants (%2F%2Fevil.com),
 * external schemes (http:, https:, javascript:), and auth loop routes.
 */
export function resolveSafeRedirectUrl(
  candidate: string | null | undefined,
  appOrigin: string,
  fallback = '/account'
): string {
  const safePath = sanitizeRedirectPath(candidate, fallback);
  try {
    const resolved = new URL(safePath, appOrigin);
    if (resolved.origin !== new URL(appOrigin).origin) {
      return fallback;
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return fallback;
  }
}

export function sanitizeRedirectPath(
  rawPath: string | null | undefined,
  fallback = '/account'
): string {
  if (!rawPath || typeof rawPath !== 'string') {
    return fallback;
  }

  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.length > 512) {
    return fallback;
  }

  // Reject control characters or backslashes in raw input immediately
  if (/[\x00-\x1f\x7f\\]/.test(trimmed)) {
    return fallback;
  }

  // Iteratively decode URI components up to 3 rounds to catch double-encoded attacks (%252F%252F)
  let decoded = trimmed;
  for (let i = 0; i < 3; i++) {
    if (/[\x00-\x1f\x7f\\]/.test(decoded)) {
      return fallback;
    }
    try {
      const next = decodeURIComponent(decoded);
      if (next === decoded) break;
      decoded = next;
    } catch {
      return fallback;
    }
  }

  if (/[\x00-\x1f\x7f\\]/.test(decoded)) {
    return fallback;
  }

  // Must start strictly with a single forward slash, never '//'
  if (!decoded.startsWith('/') || decoded.startsWith('//') || !trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return fallback;
  }

  try {
    const appOrigin = 'https://navacreations.in';
    const parsed = new URL(decoded, appOrigin);
    if (
      parsed.origin !== appOrigin ||
      parsed.hostname !== 'navacreations.in' ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      !parsed.pathname.startsWith('/') ||
      parsed.pathname.startsWith('//')
    ) {
      return fallback;
    }

    // Prevent redirecting into an auth loop
    const lowerPath = parsed.pathname.toLowerCase();
    if (
      lowerPath === '/login' ||
      lowerPath === '/register' ||
      lowerPath === '/admin/login' ||
      lowerPath.startsWith('/api/')
    ) {
      return fallback;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
