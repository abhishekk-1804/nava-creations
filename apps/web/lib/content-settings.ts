import { ValidationError } from '@nava/shared';

export interface StorefrontContentSettings {
  announcementEnabled: boolean;
  announcementText: string;
  announcementLinkPath: string;
  announcementStartsAt: string;
  announcementEndsAt: string;
  heroHeading: string;
  heroSubheading: string;
  heroPrimaryCtaLabel: string;
  heroPrimaryCtaPath: string;
  heroSecondaryCtaLabel: string;
  heroSecondaryCtaPath: string;
  contentEditorRoles: string[];
}

export const CONTENT_FIELD_LIMITS = {
  announcementText: 140,
  announcementLinkPath: 240,
  heroHeading: 90,
  heroSubheading: 220,
  heroPrimaryCtaLabel: 30,
  heroPrimaryCtaPath: 140,
  heroSecondaryCtaLabel: 30,
  heroSecondaryCtaPath: 140,
} as const;

export const ALLOWED_CONTENT_TOKENS = [
  'freeShippingThreshold',
  'leadTimeDays',
  'returnWindowDays',
] as const;

export type AllowedContentToken = (typeof ALLOWED_CONTENT_TOKENS)[number];

/**
 * Baseline defaults reproducing the exact storefront copy live today.
 */
export const DEFAULT_STOREFRONT_CONTENT: StorefrontContentSettings = {
  announcementEnabled: true,
  announcementText:
    "India's Premier Handcrafted Bangle Atelier \u2022 Bespoke Bridal & Custom Sizes (2.2 - 2.10)",
  announcementLinkPath: '',
  announcementStartsAt: '',
  announcementEndsAt: '',
  heroHeading: 'Heirloom Bangles, Crafted for Your Sacred Moments.',
  heroSubheading:
    'Discover bespoke bridal chuda ensembles, regal Jadau Kundan kadas, and hand-finished festive sets tailored to your exact wrist size in our Bengaluru studio.',
  heroPrimaryCtaLabel: 'Explore Atelier Pieces',
  heroPrimaryCtaPath: '/shop',
  heroSecondaryCtaLabel: 'Bridal Edit 2026',
  heroSecondaryCtaPath: '/collections/bridal-edit-2026',
  contentEditorRoles: ['SUPER_ADMIN', 'STORE_MANAGER'],
};

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
const HTML_TAG_REGEX = /<\/?[a-z!/][^>]*>|<>|<script|<\/script/i;
const SCRIPT_LIKE_REGEX =
  /(?:javascript:|data:|vbscript:|on(?:error|load|click|mouseover|focus|blur)\s*=|<\s*script|eval\s*\(|expression\s*\()/i;
const TOKEN_BRACES_REGEX = /\{([^}]*)\}/g;

export function stripControlChars(value: string): string {
  return value.replace(CONTROL_CHAR_REGEX, '').trim();
}

export function validatePlainTextContent(
  raw: unknown,
  fieldLabel: string,
  maxLength: number,
  fallbackValue?: string
): string {
  if (raw === undefined || raw === null) {
    return fallbackValue ?? '';
  }
  const cleaned = stripControlChars(String(raw));
  if (cleaned === '') {
    return fallbackValue ?? '';
  }
  if (cleaned.length > maxLength) {
    throw new ValidationError(`${fieldLabel} must be ${maxLength} characters or fewer.`);
  }
  if (HTML_TAG_REGEX.test(cleaned) || /[<>]/.test(cleaned) || SCRIPT_LIKE_REGEX.test(cleaned)) {
    throw new ValidationError(
      `${fieldLabel} must be plain text only. HTML tags and script-like content are not allowed.`
    );
  }

  // Validate any {token} placeholders against the strict whitelist
  const matches = cleaned.matchAll(TOKEN_BRACES_REGEX);
  for (const match of matches) {
    const tokenName = (match[1] || '').trim();
    if (!(ALLOWED_CONTENT_TOKENS as readonly string[]).includes(tokenName)) {
      throw new ValidationError(
        `${fieldLabel} contains unknown token "{${tokenName}}". Allowed tokens: {freeShippingThreshold}, {leadTimeDays}, {returnWindowDays}.`
      );
    }
  }

  return cleaned;
}

export function validateContentLinkPath(
  raw: unknown,
  fieldLabel: string,
  options: { allowHttps: boolean; allowEmpty: boolean; fallbackValue?: string }
): string {
  if (raw === undefined || raw === null) {
    return options.fallbackValue ?? '';
  }
  const cleaned = stripControlChars(String(raw));
  if (cleaned === '') {
    if (options.allowEmpty) return '';
    return options.fallbackValue ?? '';
  }
  if (cleaned.length > 240) {
    throw new ValidationError(`${fieldLabel} must be 240 characters or fewer.`);
  }
  if (SCRIPT_LIKE_REGEX.test(cleaned) || /[<>]/.test(cleaned)) {
    throw new ValidationError(`${fieldLabel} contains unsafe characters or protocol.`);
  }
  if (cleaned.startsWith('//')) {
    throw new ValidationError(`${fieldLabel} cannot be a protocol-relative URL (//).`);
  }
  if (cleaned.startsWith('/')) {
    return cleaned;
  }
  if (options.allowHttps && cleaned.startsWith('https://')) {
    try {
      const parsed = new URL(cleaned);
      if (parsed.protocol === 'https:') {
        return cleaned;
      }
    } catch {
      throw new ValidationError(`${fieldLabel} is not a valid https:// URL.`);
    }
  }
  throw new ValidationError(
    options.allowHttps
      ? `${fieldLabel} must start with "/" (relative path) or "https://".`
      : `${fieldLabel} must be a relative path starting with "/".`
  );
}

export function validateOptionalIsoDate(raw: unknown, fieldLabel: string): string {
  if (raw === undefined || raw === null) return '';
  const cleaned = stripControlChars(String(raw));
  if (!cleaned) return '';
  const parsed = new Date(cleaned);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError(`${fieldLabel} must be a valid date/time.`);
  }
  return parsed.toISOString();
}

export function isAnnouncementActiveAt(
  content: Pick<
    StorefrontContentSettings,
    'announcementEnabled' | 'announcementStartsAt' | 'announcementEndsAt' | 'announcementText'
  >,
  nowMs = Date.now()
): boolean {
  if (!content.announcementEnabled) return false;
  if (!content.announcementText || content.announcementText.trim() === '') return false;

  if (content.announcementStartsAt) {
    const startMs = new Date(content.announcementStartsAt).getTime();
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (content.announcementEndsAt) {
    const endMs = new Date(content.announcementEndsAt).getTime();
    if (Number.isFinite(endMs) && nowMs > endMs) return false;
  }
  return true;
}

export function resolveContentTokens(
  text: string,
  values: {
    freeShippingThresholdPaise: number;
    standardLeadTimeDays: number;
    returnWindowDays: number;
  }
): string {
  if (!text) return '';
  const thresholdRupees = Math.round((values.freeShippingThresholdPaise || 0) / 100).toLocaleString('en-IN');
  const tokenMap: Record<AllowedContentToken, string> = {
    freeShippingThreshold: `₹${thresholdRupees}`,
    leadTimeDays: String(values.standardLeadTimeDays ?? 4),
    returnWindowDays: String(values.returnWindowDays ?? 7),
  };

  return text.replace(TOKEN_BRACES_REGEX, (full, rawName: string) => {
    const key = rawName.trim() as AllowedContentToken;
    return key in tokenMap ? tokenMap[key] : full;
  });
}
