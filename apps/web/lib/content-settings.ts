import { ValidationError } from '@nava/shared';
import {
  ALLOWED_CONTENT_TOKENS,
  CONTENT_FIELD_LIMITS,
  DEFAULT_STOREFRONT_CONTENT,
  RELATIVE_CONTENT_PATH_REGEX,
  isSafeRelativeContentPath,
  type AllowedContentToken,
  type StorefrontContentSettings,
} from './content-defaults';

export {
  ALLOWED_CONTENT_TOKENS,
  CONTENT_FIELD_LIMITS,
  DEFAULT_STOREFRONT_CONTENT,
  RELATIVE_CONTENT_PATH_REGEX,
  isSafeRelativeContentPath,
  type AllowedContentToken,
  type StorefrontContentSettings,
};

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/g;
const HTML_TAG_REGEX = /<\/?[a-z!/][^>]*>|<>|<script|<\/script/i;
const SCRIPT_LIKE_REGEX =
  /(?:\bjavascript:|\bvbscript:|on(?:error|load|click|mouseover|focus|blur)\s*=|<\s*script|eval\s*\(|expression\s*\()/i;
const LINK_SCHEME_BLACKLIST_REGEX = /^(?:javascript|data|vbscript):/i;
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
  if (
    LINK_SCHEME_BLACKLIST_REGEX.test(cleaned) ||
    SCRIPT_LIKE_REGEX.test(cleaned) ||
    /[<>]/.test(cleaned) ||
    /[\s\\]/.test(cleaned)
  ) {
    throw new ValidationError(`${fieldLabel} contains unsafe characters, whitespace, or protocol.`);
  }
  if (cleaned.startsWith('//') || /^\/%2f/i.test(cleaned)) {
    throw new ValidationError(`${fieldLabel} cannot be a protocol-relative or encoded-slash redirect.`);
  }
  if (cleaned.startsWith('/')) {
    if (!isSafeRelativeContentPath(cleaned)) {
      throw new ValidationError(`${fieldLabel} contains invalid relative path characters.`);
    }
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

export function isPromoBannerActiveAt(
  content: Pick<
    StorefrontContentSettings,
    'promoBannerEnabled' | 'promoBannerStartsAt' | 'promoBannerEndsAt' | 'promoBannerTitle'
  >,
  nowMs = Date.now()
): boolean {
  if (!content.promoBannerEnabled) return false;
  if (!content.promoBannerTitle || content.promoBannerTitle.trim() === '') return false;

  if (content.promoBannerStartsAt) {
    const startMs = new Date(content.promoBannerStartsAt).getTime();
    if (Number.isFinite(startMs) && nowMs < startMs) return false;
  }
  if (content.promoBannerEndsAt) {
    const endMs = new Date(content.promoBannerEndsAt).getTime();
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
