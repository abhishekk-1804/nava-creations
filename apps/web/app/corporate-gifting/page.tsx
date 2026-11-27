import React from 'react';
import type { Metadata } from 'next';
import { CorporateGiftingClient } from '@/components/corporate-gifting-client';
import { CatalogService } from '@/lib/catalog-service';
import { SettingsService } from '@/lib/settings-service';
import { buildBulkTiersFromSettings } from '@/lib/bulk-pricing';
import { safeJsonLd } from '@/lib/json-ld';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Corporate Hampers & Wedding Return Gifts Bengaluru | NAVA CREATIONS',
  description:
    'Book handcrafted silk-thread return gift bangles, cushioned hamper sets, and saree-matched wedding favours from 10+ sets. Transparent volume discounts, GST invoices, and pan-India dispatch.',
  alternates: {
    canonical: '/corporate-gifting',
  },
  openGraph: {
    title: 'Corporate Hampers & Wedding Return Gifts | NAVA CREATIONS Bengaluru',
    description:
      'Volume pricing from 10 to 500+ bangle sets, mixed Indian wrist sizes (2.2–2.8), private saree colour-match uploads, and formal studio quotations.',
    type: 'website',
    locale: 'en_IN',
    images: [
      {
        url: '/branding/nava-og-default.png',
        width: 1200,
        height: 630,
        alt: 'NAVA CREATIONS Bengaluru — Corporate & Wedding Return Gifting',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Corporate Hampers & Wedding Return Gifts | NAVA CREATIONS',
    description:
      'Order 10 to 500+ handcrafted bangle hampers and wedding return gifts from Bengaluru with mixed sizes and GST invoices.',
    images: ['/branding/nava-og-default.png'],
  },
};

const CORPORATE_GIFTING_FAQS = [
  {
    question: 'What is the minimum order quantity for corporate and wedding return gifts?',
    answer:
      'Bulk volume pricing starts at 10 sets (10% off), increasing to 15% off for 25–49 sets and 20% off for 50+ sets across single or assorted Indian bangle sizes.',
  },
  {
    question: 'Can I mix bangle sizes 2.2, 2.4, 2.6, and 2.8 in one bulk order?',
    answer:
      'Yes. You can order an assorted mix of sizes 2.2, 2.4, 2.6, and 2.8 directly on any product page or request a curated size ratio inside your formal studio quotation.',
  },
  {
    question: 'How does saree colour matching work for wedding favours?',
    answer:
      'Upload a reference photograph of your silk saree or mood board on this page. Your image stays private to NAVA atelier designers, with camera metadata stripped automatically.',
  },
  {
    question: 'Do you provide GST tax invoices and NEFT/RTGS bank transfer for bulk quotes?',
    answer:
      'Yes. Enter your 15-character company GSTIN on your quotation request or checkout. Orders and quotes above the studio threshold support direct NEFT/RTGS bank transfer as well as UPI.',
  },
];

export default async function CorporateGiftingPage() {
  const [catalogResult, settings] = await Promise.all([
    CatalogService.getPublishedProducts({ limit: 4, page: 1 }),
    SettingsService.getSettings(),
  ]);

  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://navacreations.com').replace(/\/+$/, '');
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
          { '@type': 'ListItem', position: 2, name: 'Corporate & Event Gifting', item: `${baseUrl}/corporate-gifting` },
        ],
      },
      {
        '@type': 'Service',
        name: 'Bespoke Corporate Hampers & Wedding Return Gift Bangles',
        provider: {
          '@type': 'Organization',
          name: 'NAVA CREATIONS',
          url: baseUrl,
        },
        areaServed: 'India',
        serviceType: 'Handcrafted Bangles & Corporate Gifting Atelier',
      },
      {
        '@type': 'FAQPage',
        mainEntity: CORPORATE_GIFTING_FAQS.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        data-testid="corporate-gifting-jsonld"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <CorporateGiftingClient
        featuredProducts={catalogResult.items}
        bankTransferThresholdPaise={settings.bankTransferThresholdPaise}
        bulkMinQty={settings.bulkMinQty}
        giftingMinOrderPaise={settings.giftingMinOrderPaise}
        quoteValidityDays={settings.quoteValidityDays}
        bulkTiers={buildBulkTiersFromSettings(settings)}
        faqs={CORPORATE_GIFTING_FAQS}
      />
    </>
  );
}
