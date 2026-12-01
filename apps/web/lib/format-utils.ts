/**
 * NAVA CREATIONS — Formats, Normalization & Localization Utilities
 *
 * Ensures:
 * 1. Deterministic Indian phone number normalization and comparison.
 * 2. Standardized wa.me deep link target numbers: strictly 91<10Digits> with NO '+' or spaces.
 * 3. Exact paise-to-Rupee conversions using integer arithmetic (zero floating-point drift).
 * 4. Deterministic date formatting locked to Asia/Kolkata timezone (zero hydration mismatch).
 */

/**
 * Normalizes an Indian phone number to its canonical 10-digit mobile representation.
 * Strips formatting (spaces, parentheses, dashes), leading +91 / 91 country codes,
 * and leading 0 trunk prefixes.
 */
export function normalizeIndianPhone(phone?: string | null): string {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';

  // 12-digit format starting with 91 (e.g. 919845012345)
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }

  // 11-digit format starting with 0 (e.g. 09845012345)
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }

  // 13-digit format starting with 091
  if (digits.length === 13 && digits.startsWith('091')) {
    return digits.slice(3);
  }

  // Exact 10 digits
  if (digits.length === 10) {
    return digits;
  }

  // If longer than 10 digits, slice the last 10 if valid mobile starting digit [6-9]
  if (digits.length > 10) {
    const last10 = digits.slice(-10);
    if (/^[6-9]/.test(last10)) {
      return last10;
    }
  }

  return digits;
}

/**
 * Validates whether the normalized phone number is a valid 10-digit Indian mobile.
 */
export function isValidIndianMobile(phone?: string | null): boolean {
  const normalized = normalizeIndianPhone(phone);
  return /^[6-9]\d{9}$/.test(normalized);
}

/**
 * Formats a phone number strictly for WhatsApp wa.me links: 91<10Digits> with NO '+' or spaces.
 */
export function formatWhatsAppNumber(phone?: string | null): string {
  const normalized = normalizeIndianPhone(phone);
  if (/^[6-9]\d{9}$/.test(normalized)) {
    return `91${normalized}`;
  }
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.startsWith('91') && digits.length === 12) return digits;
  return digits.length === 10 ? `91${digits}` : digits;
}

/**
 * Compares two Indian phone numbers canonically.
 */
export function compareIndianPhones(phoneA?: string | null, phoneB?: string | null): boolean {
  const normA = normalizeIndianPhone(phoneA);
  const normB = normalizeIndianPhone(phoneB);
  if (!normA || !normB) return false;
  return normA === normB;
}

/**
 * Formats paise into Rupees using integer math and Asia/Kolkata locale formatting.
 * Avoids floating point inaccuracies.
 */
export function formatPaiseToRupees(paise: number, includeDecimals: boolean = false): string {
  const safePaise = Math.round(Number(paise) || 0);
  const rupees = safePaise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: includeDecimals ? 2 : safePaise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

/**
 * Deterministically formats dates to Asia/Kolkata timezone to prevent SSR/hydration mismatch.
 * Correctly distinguishes between dateStyle/timeStyle shorthand vs individual field options
 * to avoid "TypeError: can't set both dateStyle and year/month/day options".
 */
export function formatIndianDate(
  date: string | Date | number,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';

  if (options && (options.dateStyle || options.timeStyle)) {
    return d.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      ...options,
    });
  }

  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options,
  });
}

/**
 * Deterministically formats date-times to Asia/Kolkata timezone.
 */
export function formatIndianDateTime(
  date: string | Date | number,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';

  if (options && (options.dateStyle || options.timeStyle)) {
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      ...options,
    });
  }

  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    ...options,
  });
}

/**
 * Shared percentage formatter. Normalizes -0 to 0 and non-finite numbers cleanly.
 */
export function formatPercentage(
  value: number | null | undefined,
  options?: { decimals?: number; emptyText?: string; negativePrefix?: boolean }
): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return options?.emptyText ?? 'Not enough data';
  }
  const decimals = options?.decimals ?? 0;
  const factor = Math.pow(10, decimals);
  let rounded = Math.round(Number(value) * factor) / factor;
  if (Object.is(rounded, -0) || rounded === 0) {
    rounded = 0;
  }
  const formatted = decimals > 0 ? rounded.toFixed(decimals) : String(Math.round(rounded));
  if (options?.negativePrefix && rounded > 0) {
    return `-${formatted}%`;
  }
  return `${formatted}%`;
}

/**
 * Formats funnel step drop-off percentage cleanly without ever producing "-0% drop-off".
 */
export function formatFunnelDropOffLabel(dropOffPercent: number | null | undefined): string {
  if (dropOffPercent === null || dropOffPercent === undefined || !Number.isFinite(Number(dropOffPercent))) {
    return '0% drop-off';
  }
  const clamped = Math.max(0, Math.round(Number(dropOffPercent)));
  if (clamped === 0) {
    return '0% drop-off';
  }
  return `-${clamped}% drop-off`;
}

/**
 * Converts an ISO timestamp into a YYYY-MM-DDTHH:mm string explicitly in Asia/Kolkata (+05:30).
 */
export function isoToIstDateTimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

/**
 * Parses a datetime-local string entered by the user as Asia/Kolkata (+05:30) IST
 * regardless of the client browser's local timezone.
 */
export function istDateTimeLocalToIso(localIst?: string | null): string | null {
  const clean = String(localIst || '').trim();
  if (!clean) return null;
  // Normalize YYYY-MM-DDTHH:mm or YYYY-MM-DDTHH:mm:ss without timezone offset as +05:30
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(clean)) {
    const parsed = new Date(`${clean}:00+05:30`);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(clean)) {
    const parsed = new Date(`${clean}+05:30`);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  const fallback = new Date(clean);
  return Number.isNaN(fallback.getTime()) ? null : fallback.toISOString();
}

const PLACEHOLDER_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'localhost',
  'localhost.localdomain',
  'test.local',
  'invalid',
  'mailinator.com',
]);

const PLACEHOLDER_EMAIL_LOCAL_EXACT = new Set([
  'placeholder',
  'example',
  'demo',
  'fake',
  'noreply',
  'no-reply',
]);

/**
 * Checks whether an operational contact email uses a placeholder domain or dummy local-part.
 * Deliberately avoids substring blocking on "test" so legitimate addresses like
 * "latest@navacreations.in" or "contest@navacreations.in" are never rejected.
 */
export function isPlaceholderContactEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  const atIdx = clean.lastIndexOf('@');
  if (atIdx <= 0) return true;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (PLACEHOLDER_EMAIL_DOMAINS.has(domain)) return true;
  if (domain.endsWith('.example') || domain.endsWith('.invalid') || domain.endsWith('.local')) return true;
  if (PLACEHOLDER_EMAIL_LOCAL_EXACT.has(local)) return true;
  return false;
}

const OBVIOUS_PLACEHOLDER_PHONES = new Set([
  '0000000000',
  '1111111111',
  '2222222222',
  '3333333333',
  '4444444444',
  '5555555555',
  '6666666666',
  '7777777777',
  '8888888888',
  '9999999999',
  '1234567890',
  '0123456789',
]);

/**
 * Checks whether an operational contact phone uses an obvious dummy digit pattern.
 */
export function isPlaceholderContactPhone(phone?: string | null, options?: { strictProduction?: boolean }): boolean {
  const digits10 = normalizeIndianPhone(phone);
  if (!digits10) return false;
  if (OBVIOUS_PLACEHOLDER_PHONES.has(digits10)) return true;
  if (options?.strictProduction && digits10 === '9876543210') return true;
  return false;
}
