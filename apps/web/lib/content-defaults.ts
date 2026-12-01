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
  promoBannerEnabled: boolean;
  promoBannerEyebrow: string;
  promoBannerTitle: string;
  promoBannerSubtitle: string;
  promoBannerDesktopImageUrl: string;
  promoBannerMobileImageUrl: string;
  promoBannerCtaLabel: string;
  promoBannerCtaPath: string;
  promoBannerStartsAt: string;
  promoBannerEndsAt: string;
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
  promoBannerEyebrow: 50,
  promoBannerTitle: 100,
  promoBannerSubtitle: 220,
  promoBannerCtaLabel: 36,
  promoBannerCtaPath: 140,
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
  promoBannerEnabled: false,
  promoBannerEyebrow: 'Seasonal Atelier Spotlight',
  promoBannerTitle: 'Handcrafted Bridal Chuda & Kundan Sets — Custom Fitted to Size 2.2–2.10',
  promoBannerSubtitle:
    'Insured Pan-India delivery from our Bengaluru studio with free shipping above {freeShippingThreshold}.',
  promoBannerDesktopImageUrl: '',
  promoBannerMobileImageUrl: '',
  promoBannerCtaLabel: 'Shop Bridal Collection',
  promoBannerCtaPath: '/collections/bridal-edit-2026',
  promoBannerStartsAt: '',
  promoBannerEndsAt: '',
  contentEditorRoles: ['SUPER_ADMIN', 'STORE_MANAGER'],
};

export const RELATIVE_CONTENT_PATH_REGEX =
  /^\/(?!\/)[A-Za-z0-9\-._~%!$&'()*+,;=:@\/?#]*$/;

/**
 * Strict relative-path validator safe for both server validation and client render-time defence in depth.
 * Rejects protocol-relative URLs (//), backslashes (/\, /\\), encoded leading slashes (/%2f, /%2F), and whitespace.
 */
export function isSafeRelativeContentPath(path: string): boolean {
  if (!path || typeof path !== 'string') return false;
  if (/[\s\\]/.test(path)) return false;
  if (/^\/%2f/i.test(path)) return false;
  return RELATIVE_CONTENT_PATH_REGEX.test(path);
}
