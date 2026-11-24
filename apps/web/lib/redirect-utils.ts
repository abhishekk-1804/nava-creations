/**
 * Strictly validates and normalizes post-authentication redirect paths.
 * Blocks open redirects including protocol-relative URLs (//evil.com),
 * backslashes (/\evil.com), URL-encoded variants (%2F%2Fevil.com),
 * external schemes (http:, https:, javascript:), and auth loop routes.
 */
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
    const parsed = new URL(decoded, 'https://nava-local.invalid');
    if (
      parsed.origin !== 'https://nava-local.invalid' ||
      parsed.hostname !== 'nava-local.invalid' ||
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
