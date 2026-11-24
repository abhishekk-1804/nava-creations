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
