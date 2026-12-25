export type PhoneNormalizationResult =
  | { ok: true; value: string; country: 'IN' }
  | { ok: false; reason: string; country: 'IN' };

const INVALID_INDIA_PHONE_MSG =
  'Enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.';

/**
 * Strict, shared Indian mobile number normalizer (India-only at launch).
 *
 * Rules:
 * 1. Strips spaces, hyphens, and parentheses (rejects other punctuation/letters, except optional leading `+`).
 * 2. Strips a leading `+91` or `91` prefix ONLY when there are exactly 12 digits.
 * 3. Strips a single leading `0` trunk prefix ONLY when there are exactly 11 digits.
 * 4. NEVER strips anything from a 10-digit number (e.g. `9111111111` stays `9111111111`).
 * 5. Requires exactly 10 digits with first digit in `[6-9]`.
 */
export function normalizeIndianPhoneStrict(raw?: string | null): PhoneNormalizationResult {
  if (raw === null || raw === undefined) {
    return { ok: false, reason: INVALID_INDIA_PHONE_MSG, country: 'IN' };
  }
  const trimmed = String(raw).trim();
  if (!trimmed) {
    return { ok: false, reason: INVALID_INDIA_PHONE_MSG, country: 'IN' };
  }

  // Allow digits, spaces, hyphens, parentheses, and optional single leading '+'
  const compact = trimmed.replace(/[\s\-()]/g, '');
  if (!/^\+?\d+$/.test(compact)) {
    return { ok: false, reason: INVALID_INDIA_PHONE_MSG, country: 'IN' };
  }

  const hasPlus = compact.startsWith('+');
  const digits = hasPlus ? compact.slice(1) : compact;

  let tenDigits = digits;
  if (digits.length === 12 && digits.startsWith('91')) {
    tenDigits = digits.slice(2);
  } else if (digits.length === 11 && !hasPlus && digits.startsWith('0')) {
    tenDigits = digits.slice(1);
  } else if (hasPlus) {
    // Reject '+' with anything other than 12-digit +91...
    return { ok: false, reason: INVALID_INDIA_PHONE_MSG, country: 'IN' };
  }

  if (tenDigits.length !== 10 || !/^[6-9]\d{9}$/.test(tenDigits)) {
    return { ok: false, reason: INVALID_INDIA_PHONE_MSG, country: 'IN' };
  }

  return { ok: true, value: tenDigits, country: 'IN' };
}
