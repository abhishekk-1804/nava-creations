import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { CatalogService } from '@/lib/catalog-service';
import { SettingsService } from '@/lib/settings-service';
import { DEFAULT_STOREFRONT_CONTENT, isPromoBannerActiveAt, resolveContentTokens } from '@/lib/content-settings';
import { isActiveLookbookAvailable } from '@/lib/lookbook-utils';
import { ProductCard } from '@/components/product-card';
import { HeroShowcase } from '@/components/hero-showcase';
import { PromoBannerSpotlight } from '@/components/promo-banner-spotlight';
import { HomeBangleSizingStrip } from '@/components/home-bangle-sizing-strip';
import { BridalEditBanner } from '@/components/bridal-edit-banner';
import { CraftsmanshipSection } from '@/components/craftsmanship-section';
import { SafeImage } from '@/components/safe-image';
import {
  ArrowRightIcon,
  InstagramIcon,
  WhatsAppIcon,
} from '@/components/icons';
import { CONFIG, buildWhatsAppLink } from '@/lib/config';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'NAVA CREATIONS Bengaluru | Bespoke Bridal Bangles & Kundan Jewellery',
  description:
    'Shop handcrafted bridal bangles, Jadau Kundan kadas, silk-thread bangles, and Bengaluru wedding return gifts in exact sizes 2.2 to 2.10.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'NAVA CREATIONS Bengaluru | Bespoke Bridal Bangles & Kundan Jewellery',
    description:
      'Bespoke handcrafted bridal chudas, Kundan kadas, and wedding gift boxes from our Bengaluru atelier.',
    type: 'website',
    locale: 'en_IN',
    images: [
      {
        url: '/branding/nava-og-default.png',
        width: 1200,
        height: 630,
        alt: 'NAVA CREATIONS Bengaluru — Bespoke Bridal Bangles & Kundan Jewellery',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'NAVA CREATIONS Bengaluru | Bespoke Bridal Bangles & Kundan Jewellery',
    description:
      'Bespoke handcrafted bridal chudas and Kundan kadas crafted in Bengaluru.',
    images: ['/branding/nava-og-default.png'],
  },
};

const CATEGORY_FALLBACK_IMAGES: Record<string, string> = {
  bridal: '/branding/sample-chuda-1.jpg',
  handmade: '/branding/sample-silk-1.jpg',
  kundan: '/branding/sample-chuda-2.jpg',
  kada: '/branding/sample-kada-1.jpg',
};

function resolveCategoryThumb(slug: string, products: Array<{ category?: { slug: string } | null; images?: Array<{ url: string }> }>): string {
  const matchedProd = products.find((p) => p.category?.slug === slug && p.images?.[0]?.url);
  if (matchedProd?.images?.[0]?.url) return matchedProd.images[0].url;
  const key = Object.keys(CATEGORY_FALLBACK_IMAGES).find((k) => slug.toLowerCase().includes(k));
  return (key && CATEGORY_FALLBACK_IMAGES[key]) || '/branding/sample-chuda-1.jpg';
}

export default async function HomePage() {
  const [featuredResult, allCatalogResult, categories, collections, settings] = await Promise.all([
    CatalogService.getPublishedProducts({ isFeatured: true, limit: 4 }),
    CatalogService.getPublishedProducts({ limit: 50 }),
    CatalogService.getCategories(),
    CatalogService.getPublishedCollections(),
    SettingsService.getSettings(),
  ]);

  const featuredProducts = featuredResult.items;
  const totalCatalogCount = allCatalogResult.total || featuredProducts.length;
  const bridalCollection = collections.length > 0 ? collections[0] : null;
  const hasLookbookPdf = await isActiveLookbookAvailable();
  const leadTimeDays = settings.standardLeadTimeDays;
  const heroContent = {
    heading: resolveContentTokens(settings.heroHeading, settings),
    subheading: resolveContentTokens(settings.heroSubheading, settings),
    primaryCtaLabel: resolveContentTokens(settings.heroPrimaryCtaLabel, settings),
    primaryCtaPath: settings.heroPrimaryCtaPath || DEFAULT_STOREFRONT_CONTENT.heroPrimaryCtaPath,
    secondaryCtaLabel: resolveContentTokens(settings.heroSecondaryCtaLabel, settings),
    secondaryCtaPath: settings.heroSecondaryCtaPath || DEFAULT_STOREFRONT_CONTENT.heroSecondaryCtaPath,
  };

  return (
    <div className="space-y-14 sm:space-y-20 pb-0">
      {/* Elevated Editorial Hero with Arched Luxury Showcase Card */}
      <HeroShowcase content={heroContent} />

      {/* Scheduled Promotional Banner Spotlight */}
      {isPromoBannerActiveAt(settings) && (
        <PromoBannerSpotlight
          eyebrow={resolveContentTokens(settings.promoBannerEyebrow, settings)}
          title={resolveContentTokens(settings.promoBannerTitle, settings)}
          subtitle={resolveContentTokens(settings.promoBannerSubtitle, settings)}
          desktopImageUrl={settings.promoBannerDesktopImageUrl}
          mobileImageUrl={settings.promoBannerMobileImageUrl}
          ctaLabel={resolveContentTokens(settings.promoBannerCtaLabel, settings)}
          ctaPath={settings.promoBannerCtaPath}
        />
      )}

      {/* Interactive 30-Second Wrist Sizing Strip */}
      <HomeBangleSizingStrip />

      {/* Featured Categories with Real Photography Cards */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
          <div>
            <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block mb-1">
              Curated Categories
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
              Shop by Category
            </h2>
          </div>
          <Link
            href="/shop"
            prefetch={true}
            className="text-xs font-semibold uppercase tracking-wider text-brand-maroon hover:text-brand-deepMaroon flex items-center gap-1 group"
          >
            <span>View All</span>
            <ArrowRightIcon className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 sm:gap-6">
          {categories.slice(0, 4).map((cat) => {
            const thumbUrl = resolveCategoryThumb(cat.slug, allCatalogResult.items);
            return (
              <Link
                key={cat.id}
                href={`/shop?category=${cat.slug}`}
                prefetch={true}
                data-testid={`home-category-card-${cat.slug}`}
                className="group relative flex flex-col bg-white rounded-xl border border-stone-200/90 shadow-sm hover:shadow-md hover:border-brand-gold/50 transition-all overflow-hidden"
              >
                <div className="aspect-[4/3] w-full bg-brand-cream/50 overflow-hidden relative">
                  <SafeImage
                    src={thumbUrl}
                    alt={`${cat.name} collection`}
                    width={400}
                    height={300}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="p-4 text-center space-y-1">
                  <h3 className="font-serif text-base font-medium text-stone-900 group-hover:text-brand-maroon transition-colors">
                    {cat.name}
                  </h3>
                  <p className="text-xs text-stone-600 line-clamp-2">
                    {cat.description || 'Explore handcrafted designs'}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* Featured Pieces Grid */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between mb-8 gap-4">
          <div>
            <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block mb-1">
              Bengaluru Studio Favourites
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
              Featured Pieces
            </h2>
          </div>
          <Link
            href="/shop"
            prefetch={true}
            className="text-xs font-semibold uppercase tracking-wider text-brand-maroon hover:text-brand-deepMaroon flex items-center gap-1 group"
          >
            <span>Browse All ({totalCatalogCount})</span>
            <ArrowRightIcon className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {featuredProducts.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </section>

      {/* Merchandising Spotlight: Bridal Edit 2026 Split Banner */}
      <BridalEditBanner
        collectionSlug={bridalCollection?.slug || 'bridal-edit-2026'}
        collectionName={bridalCollection?.name || 'Bridal Edit 2026'}
        hasLookbookPdf={hasLookbookPdf}
        leadTimeDays={leadTimeDays}
      />

      {/* Craftsmanship & Custom Sizing Section */}
      <CraftsmanshipSection leadTimeDays={leadTimeDays} />

      {/* Social / Workshop Section */}
      <section className="bg-[#FAF7F2] py-12 pb-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <div className="max-w-xl mx-auto space-y-4">
            <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold">
              Bengaluru Workshop &bull; Connect With Us
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
              Follow Our Creative Journey
            </h2>
            <p className="text-xs sm:text-sm text-stone-600">
              See behind-the-scenes bangle crafting, client wedding photos, and new limited festival releases.
            </p>
            <div className="flex items-center justify-center gap-4 pt-4 flex-wrap">
              <a
                href={CONFIG.social.instagramUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800 transition-colors shadow-sm"
              >
                <InstagramIcon className="w-4 h-4" />
                <span>@{CONFIG.social.instagramHandle}</span>
              </a>
              <a
                href={buildWhatsAppLink('Hello NAVA Creations! I would like to enquire about your jewellery collections.')}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-6 py-2.5 bg-emerald-700 text-white rounded-lg text-xs font-semibold hover:bg-emerald-800 transition-colors shadow-sm"
              >
                <WhatsAppIcon className="w-4 h-4" />
                <span>WhatsApp Studio ({CONFIG.whatsapp.displayNumber})</span>
              </a>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
