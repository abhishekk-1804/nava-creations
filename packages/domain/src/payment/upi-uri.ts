export type UpiAccountMode = 'STANDARD_VPA' | 'VERIFIED_MERCHANT';

export interface BuildUpiPaymentUriInput {
  upiVpa: string;
  merchantName: string;
  amountPaise: number;
  orderNumber: string;
  upiMode?: UpiAccountMode | string | null;
  merchantCategoryCode?: string | null;
  acquirerMode?: string | null;
  transactionRef?: string | null;
  note?: string | null;
}

export interface UpiAppDeepLinks {
  gpay: string;
  phonepe: string;
  paytm: string;
  bhim: string;
  genericUpi: string;
}

const VALID_VPA_REGEX = /^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$/;

/**
 * Validates UPI VPA syntax without classifying an account as merchant or personal by suffix.
 */
export function isValidUpiVpaSyntax(vpa: string): boolean {
  const clean = (vpa || '').trim();
  return clean.length >= 5 && clean.length <= 100 && VALID_VPA_REGEX.test(clean);
}

/**
 * Normalizes an Indian UPI Reference Number / RRN consistently.
 */
export function normalizeUtrReference(raw: string): string {
  return String(raw || '')
    .trim()
    .toUpperCase();
}

/**
 * Validates standard 12-digit numeric UPI RRN format.
 */
export function isValidNumericRrn(raw: string): boolean {
  return /^\d{12}$/.test(normalizeUtrReference(raw));
}

/**
 * Builds a canonical unique key for an authoritative verified bank credit.
 * Prevents allocating the same settled bank credit to two orders.
 */
export function buildVerifiedCreditKey(verifiedTransactionId: string): string {
  const norm = String(verifiedTransactionId || '').trim().toUpperCase();
  if (!norm) {
    throw new Error('Verified bank transaction reference is required to build a credit allocation key.');
  }
  return `BANKCREDIT:${norm}`;
}

/**
 * Single canonical UPI URI builder shared across QR generation, deep links, and checkout/order UI.
 *
 * Mode 1 (`STANDARD_VPA`, default):
 *   Builds clean `upi://pay?pa=...&pn=...&am=...&cu=INR&tn=...` via URLSearchParams.
 *   Does NOT invent `mc`, `mode`, `orgid`, `tr`, signatures, or acquirer metadata.
 *
 * Mode 2 (`VERIFIED_MERCHANT`):
 *   Appends only genuinely configured verified merchant parameters (never fabricated values).
 */
function stripControlChars(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

function stripUnsafeMerchantNameChars(value: string): string {
  // Keep `&` for business names like "NAVA Creations & Studio" (encoded safely as %26),
  // while stripping control chars and `=?#` delimiters.
  return stripControlChars(value).replace(/[=?#]/g, '').trim();
}

function stripUnsafeNoteChars(value: string): string {
  // Strip ASCII control characters and UPI query/URI delimiters (&=?#) from payment notes.
  return stripControlChars(value).replace(/[&=?#]/g, '').trim();
}

/**
 * RFC 3986 percent-encoding (`%20` for spaces, never `+`, plus escaping `!'()*`).
 */
export function encodeRfc3986Component(value: string): string {
  const sanitized = stripControlChars(String(value ?? ''));
  return encodeURIComponent(sanitized).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Canonical single-prefix UPI payment note (`tn`) for an order number without creating `NAVA-NAV-...`.
 */
export function normalizeUpiReferenceNote(orderNumber: string, explicitNote?: string | null): string {
  const rawExplicit = explicitNote ? stripUnsafeNoteChars(explicitNote) : '';
  if (rawExplicit) {
    const collapsed = rawExplicit.replace(/^NAVA-(?=NAV-)/i, '');
    return collapsed.slice(0, 35);
  }
  const safeOrderSuffix = stripUnsafeNoteChars(orderNumber).replace(/[^A-Za-z0-9-]/g, '');
  const collapsed = safeOrderSuffix.replace(/^NAVA-(?=NAV-)/i, '');
  if (!collapsed) return 'NAV-ORDER';
  const normalized = /^NAV-/i.test(collapsed) ? `NAV-${collapsed.slice(4)}` : `NAV-${collapsed}`;
  return normalized.slice(0, 35);
}

export function buildUpiPaymentUri(input: BuildUpiPaymentUriInput): {
  upiUri: string;
  queryString: string;
  amountRupees: string;
  orderReferenceTag: string;
  upiMode: UpiAccountMode;
  appDeepLinks: UpiAppDeepLinks;
} {
  const cleanVpa = (input.upiVpa || '').trim();
  if (!isValidUpiVpaSyntax(cleanVpa)) {
    throw new Error('A valid UPI VPA (for example studio@bank) is required.');
  }
  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new Error('Payable amount must be a positive integer in minor units.');
  }
  const cleanOrderNum = (input.orderNumber || '').trim();
  if (!cleanOrderNum) {
    throw new Error('Order reference number is required.');
  }

  const mode: UpiAccountMode =
    input.upiMode === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA';
  const cleanName = stripUnsafeMerchantNameChars(input.merchantName || 'NAVA CREATIONS').slice(0, 80) || 'NAVA CREATIONS';
  const amountRupees = (input.amountPaise / 100).toFixed(2);
  const orderReferenceTag = normalizeUpiReferenceNote(cleanOrderNum, input.note);

  const pairs: Array<[string, string]> = [
    ['pa', cleanVpa],
    ['pn', cleanName],
  ];

  if (mode === 'VERIFIED_MERCHANT') {
    const cleanMc = (input.merchantCategoryCode || '').trim();
    if (cleanMc && /^\d{4}$/.test(cleanMc)) {
      pairs.push(['mc', cleanMc]);
    }
    const cleanAcqMode = (input.acquirerMode || '').trim();
    if (cleanAcqMode && /^[A-Za-z0-9]{1,8}$/.test(cleanAcqMode)) {
      pairs.push(['mode', cleanAcqMode]);
    }
    const safeTrOrder = stripUnsafeNoteChars(cleanOrderNum).replace(/[^A-Za-z0-9-]/g, '');
    const cleanTr = stripUnsafeNoteChars(input.transactionRef || safeTrOrder).slice(0, 35);
    if (cleanTr) {
      pairs.push(['tr', cleanTr]);
    }
  }

  pairs.push(['am', amountRupees], ['cu', 'INR'], ['tn', orderReferenceTag]);

  // Preserve literal '@' inside validated `pa=` while RFC 3986 encoding all parameters (%20 for spaces, no '+').
  const encodedQuery = pairs
    .map(([key, val]) =>
      key === 'pa'
        ? `pa=${encodeRfc3986Component(val).replace(/%40/g, '@')}`
        : `${encodeRfc3986Component(key)}=${encodeRfc3986Component(val)}`
    )
    .join('&');

  const upiUri = `upi://pay?${encodedQuery}`;
  const appDeepLinks = buildUpiAppIntentUrls(encodedQuery);

  return {
    upiUri,
    queryString: encodedQuery,
    amountRupees,
    orderReferenceTag,
    upiMode: mode,
    appDeepLinks,
  };
}

/**
 * Builds canonical app-specific UPI intent URIs from an already RFC 3986 encoded query string.
 */
export function buildUpiAppIntentUrls(encodedQuery: string): UpiAppDeepLinks {
  const genericUpi = `upi://pay?${encodedQuery}`;
  return {
    gpay: `tez://upi/pay?${encodedQuery}`,
    phonepe: `phonepe://pay?${encodedQuery}`,
    paytm: `paytmmp://pay?${encodedQuery}`,
    bhim: genericUpi,
    genericUpi,
  };
}
