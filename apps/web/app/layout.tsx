import type { Metadata, Viewport } from 'next';
import './globals.css';
import { CartProvider } from '@/lib/cart-context';
import { StorefrontShell } from '@/components/storefront-shell';
import { UtmCaptureTracker } from '@/components/utm-capture-tracker';
import { SettingsService } from '@/lib/settings-service';
import { isAnnouncementActiveAt, resolveContentTokens } from '@/lib/content-settings';
import { safeJsonLd } from '@/lib/json-ld';

function resolvePublicBaseUrl(): string {
  const candidate = (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    'https://navacreations.com'
  )
    .trim()
    .replace(/\/+$/, '');
  if (!candidate || /localhost|127\.0\.0\.1/i.test(candidate)) {
    return 'https://navacreations.com';
  }
  return candidate;
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  metadataBase: new URL(resolvePublicBaseUrl()),
  title: 'NAVA CREATIONS Bengaluru | Bespoke Bridal Bangles & Kundan Jewellery',
  description:
    'Handcrafted bridal bangles, regal Kundan jewellery, bespoke bridal chudas, and festive wedding return gifts crafted in Bengaluru, Karnataka.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    siteName: 'NAVA CREATIONS',
    title: 'NAVA CREATIONS Bengaluru | Bespoke Bridal Bangles & Kundan Jewellery',
    description:
      'Handcrafted bridal bangles, regal Kundan jewellery, bespoke bridal chudas, and wedding return gifts crafted in Bengaluru, Karnataka.',
    images: [
      {
        url: '/branding/nava-og-default.png',
        width: 1200,
        height: 630,
        alt: 'NAVA CREATIONS Bengaluru Atelier — Bespoke Bridal Bangles & Kundan Jewellery',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'NAVA CREATIONS Bengaluru | Bespoke Bridal Bangles & Kundan Jewellery',
    description:
      'Handcrafted bridal bangles, regal Kundan jewellery, bespoke bridal chudas, and wedding return gifts crafted in Bengaluru, Karnataka.',
    images: ['/branding/nava-og-default.png'],
  },
  keywords: [
    'Handmade Bangles Bengaluru',
    'Bridal Bangles',
    'Kundan Jewellery',
    'Return Gifts Bangalore',
    'Silk Thread Bangles',
    'Indian Wedding Accessories',
    'Bridal Chuda 2026',
    'Kundan Kadas',
  ],
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const settings = await SettingsService.getSettings();
  const announcementActive = isAnnouncementActiveAt(settings);
  const resolvedAnnouncementText = announcementActive
    ? resolveContentTokens(settings.announcementText, settings)
    : '';

  const orgJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'JewelryStore',
    name: 'NAVA CREATIONS',
    description:
      'Bespoke handcrafted bangles, bridal jewellery, and Indian festive accessories atelier in Bengaluru.',
    url: resolvePublicBaseUrl(),
    telephone: '+91 72046 28513',
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Bengaluru',
      addressRegion: 'Karnataka',
      addressCountry: 'IN',
    },
    priceRange: '₹₹',
    openingHours: 'Mo-Sa 10:00-19:00',
  };

  return (
    <html lang="en">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(orgJsonLd) }}
        />
      </head>
      <body className="min-h-dvh bg-brand-ivory text-brand-charcoal antialiased selection:bg-brand-gold/30">
        <UtmCaptureTracker />
        <CartProvider>
          <StorefrontShell
            announcement={{
              enabled: announcementActive,
              text: resolvedAnnouncementText,
              linkPath: settings.announcementLinkPath,
              whatsappDisplay: [settings.whatsappDisplay, settings.whatsappSecondaryDisplay]
                .filter(Boolean)
                .join(' | '),
            }}
            storePaused={{
              paused: settings.storeStatus === 'PAUSED',
              message: settings.storePausedMessage,
              resumeDate: settings.storeResumeDate,
            }}
            studioContact={{
              studioName: settings.studioName,
              whatsappDisplay: settings.whatsappDisplay,
              supportPhoneDisplay:
                settings.whatsappSecondaryDisplay ||
                (settings.supportPhone && settings.supportPhone !== settings.whatsappDisplay
                  ? settings.supportPhone
                  : undefined),
              instagramHandle: settings.instagramHandle,
              city: settings.studioCity,
              state: settings.studioState,
            }}
          >
            {children}
          </StorefrontShell>
        </CartProvider>
      </body>
    </html>
  );
}
