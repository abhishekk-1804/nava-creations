import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import type { ProductDto } from '@nava/domain';
import { CatalogService } from '@/lib/catalog-service';
import { ReviewService } from '@/lib/review-service';
import { SettingsService } from '@/lib/settings-service';
import { buildBulkTiersFromSettings } from '@/lib/bulk-pricing';
import { shouldBypassNextImageOptimization } from '@/lib/image-optimization';
import { ProductDetailView } from '@/components/product-detail-view';
import { ProductReviewsSection } from '@/components/product-reviews-section';
import { ProductCard } from '@/components/product-card';
import { ChevronRightIcon } from '@/components/icons';
import { safeJsonLd } from '@/lib/json-ld';

export function buildProductMetadata(
  product: ProductDto,
  canonicalSlug: string,
  options?: { isPreview?: boolean }
): Metadata {
  return {
    title: `${product.name} | NAVA CREATIONS — Bengaluru`,
    description:
      product.description ||
      `Discover handcrafted ${product.name} with bespoke sizing and authentic artisan finishes from NAVA CREATIONS Bengaluru.`,
    alternates: {
      canonical: `/products/${canonicalSlug}`,
    },
    ...(options?.isPreview
      ? {
          robots: {
            index: false,
            follow: false,
          },
        }
      : {}),
    openGraph: {
      title: `${product.name} | NAVA CREATIONS`,
      description:
        product.description ||
        `Handcrafted ${product.name} from NAVA CREATIONS Bengaluru atelier.`,
      images: product.images?.[0]?.url
        ? [{ url: product.images[0].url, alt: product.name }]
        : [
            {
              url: '/branding/nava-og-default.png',
              width: 1200,
              height: 630,
              alt: product.name,
            },
          ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${product.name} | NAVA CREATIONS`,
      description:
        product.description ||
        `Handcrafted ${product.name} from NAVA CREATIONS Bengaluru atelier.`,
      images: [product.images?.[0]?.url || '/branding/nava-og-default.png'],
    },
  };
}

export async function ProductPageContent({
  product,
  isPreview = false,
}: {
  product: ProductDto;
  isPreview?: boolean;
}) {
  const relatedResult = await CatalogService.getPublishedProducts({
    categoryId: product.categoryId,
    limit: 5,
  });

  const relatedProducts = relatedResult.items.filter((p) => p.id !== product.id);

  const [initialReviewSummary, studioSettings] = await Promise.all([
    ReviewService.getProductReviews(product.slug),
    SettingsService.getSettings(),
  ]);

  const productJsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description:
      product.description ||
      `Handcrafted artisanal ${product.name} from NAVA Creations Bengaluru atelier.`,
    image: product.images?.map((img) => img.url) || [],
    sku: product.sku || product.id,
    brand: {
      '@type': 'Brand',
      name: 'NAVA CREATIONS',
    },
    ...(initialReviewSummary.meetsBadgeThreshold
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: initialReviewSummary.bayesianRating ?? initialReviewSummary.averageRating,
            reviewCount: initialReviewSummary.verifiedReviewCount ?? initialReviewSummary.totalReviews,
            bestRating: 5,
            worstRating: 1,
          },
          review: initialReviewSummary.reviews.slice(0, 5).map((r) => ({
            '@type': 'Review',
            author: { '@type': 'Person', name: r.reviewerName },
            reviewRating: {
              '@type': 'Rating',
              ratingValue: r.rating,
              bestRating: 5,
              worstRating: 1,
            },
            name: r.title,
            reviewBody: r.comment,
            datePublished: r.createdAt,
          })),
        }
      : {}),
    offers: {
      '@type': 'Offer',
      priceCurrency: 'INR',
      price: (product.pricePaise / 100).toFixed(2),
      availability: product.isAvailable
        ? 'https://schema.org/InStock'
        : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition',
      url: `https://nava-creations.com/products/${product.slug}`,
    },
  };

  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: 'https://nava-creations.com',
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Shop',
        item: 'https://nava-creations.com/shop',
      },
      ...(product.category
        ? [
            {
              '@type': 'ListItem',
              position: 3,
              name: product.category.name,
              item: `https://nava-creations.com/categories/${product.category.slug}`,
            },
            {
              '@type': 'ListItem',
              position: 4,
              name: product.name,
              item: `https://nava-creations.com/products/${product.slug}`,
            },
          ]
        : [
            {
              '@type': 'ListItem',
              position: 3,
              name: product.name,
              item: `https://nava-creations.com/products/${product.slug}`,
            },
          ]),
    ],
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8">
      <script
        type="application/ld+json"
        data-testid="product-jsonld"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(productJsonLd),
        }}
      />

      <script
        type="application/ld+json"
        data-testid="breadcrumb-jsonld"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(breadcrumbJsonLd),
        }}
      />

      {isPreview && (
        <div
          data-testid="product-preview-banner"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950"
        >
          Private verification preview — unlisted draft item. Not indexed or visible in public catalogue listings.
        </div>
      )}

      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" prefetch={false} className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <Link href="/shop" prefetch={false} className="hover:text-brand-maroon">
          Shop
        </Link>
        {product.category && (
          <>
            <ChevronRightIcon className="w-3.5 h-3.5" />
            <Link
              href={`/categories/${product.category.slug}`}
              prefetch={false}
              className="hover:text-brand-maroon"
            >
              {product.category.name}
            </Link>
          </>
        )}
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium truncate max-w-xs">{product.name}</span>
      </nav>

      <ProductDetailView
        product={product}
        heroImageSlot={(() => {
          const firstImage = product.images?.[0];
          const heroSrc = firstImage?.url || '/branding/nava-product-placeholder.jpg';
          return (
            <Image
              src={heroSrc}
              alt={firstImage?.altText || product.name}
              width={640}
              height={640}
              quality={70}
              priority
              fetchPriority="high"
              loading="eager"
              decoding="sync"
              sizes="(max-width: 768px) 360px, (max-width: 1200px) 46vw, 600px"
              unoptimized={shouldBypassNextImageOptimization(heroSrc)}
              className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
            />
          );
        })()}
        initialReviewSummary={initialReviewSummary}
        standardLeadTimeDays={studioSettings.standardLeadTimeDays}
        bulkTiers={buildBulkTiersFromSettings(studioSettings)}
      />

      {/* Verified Customer Reviews Section */}
      <ProductReviewsSection product={product} initialSummary={initialReviewSummary} />

      {/* Complete the Set / Related Pieces */}
      {relatedProducts.length > 0 && (
        <section className="pt-12 border-t border-brand-sand space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-2xl font-medium text-stone-900">
              Complete the Look &amp; Related Pieces
            </h2>
            <Link
              href="/shop"
              className="text-xs font-semibold uppercase tracking-wider text-brand-maroon hover:underline inline-flex items-center gap-1"
            >
              <span>Explore All</span>
              <ChevronRightIcon className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-6">
            {relatedProducts.slice(0, 4).map((rel) => (
              <ProductCard key={rel.id} product={rel} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
