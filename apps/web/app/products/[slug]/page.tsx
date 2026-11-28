import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { CatalogService } from '@/lib/catalog-service';
import { ReviewService } from '@/lib/review-service';
import { SettingsService } from '@/lib/settings-service';
import { buildBulkTiersFromSettings } from '@/lib/bulk-pricing';
import { ProductDetailView } from '@/components/product-detail-view';
import { ChevronRightIcon } from '@/components/icons';
import { safeJsonLd } from '@/lib/json-ld';

// Time-based ISR (1 hour) paired with on-demand revalidatePath() on product/image/stock mutations
export const revalidate = 3600;

interface ProductPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ testToken?: string }>;
}

export async function generateMetadata({ params, searchParams }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const product = await CatalogService.getProductBySlug(slug, { testToken: sp?.testToken });

  if (!product) {
    const redirectedSlug = await CatalogService.getSlugRedirect(slug);
    if (redirectedSlug) {
      permanentRedirect(`/products/${redirectedSlug}`);
    }
    notFound();
  }

  return {
    title: `${product.name} | NAVA CREATIONS — Bengaluru`,
    description:
      product.description ||
      `Discover handcrafted ${product.name} with bespoke sizing and authentic artisan finishes from NAVA CREATIONS Bengaluru.`,
    alternates: {
      canonical: `/products/${slug}`,
    },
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

export default async function ProductDetailPage({ params, searchParams }: ProductPageProps) {
  const { slug } = await params;
  const sp = await searchParams;
  const product = await CatalogService.getProductBySlug(slug, { testToken: sp?.testToken });

  if (!product) {
    const redirectedSlug = await CatalogService.getSlugRedirect(slug);
    if (redirectedSlug) {
      permanentRedirect(`/products/${redirectedSlug}`);
    }
    notFound();
  }

  // Fetch related items from the same category
  const relatedResult = await CatalogService.getPublishedProducts({
    categoryId: product.categoryId,
    limit: 5,
  });

  const relatedProducts = relatedResult.items.filter((p) => p.id !== product.id);

  // Fetch verified reviews & studio settings cleanly
  const [initialReviewSummary, studioSettings] = await Promise.all([
    ReviewService.getProductReviews(product.slug),
    SettingsService.getSettings(),
  ]);

  const productJsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.description || `Handcrafted artisanal ${product.name} from NAVA Creations Bengaluru atelier.`,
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
      {/* Schema.org Product Structured Data */}
      <script
        type="application/ld+json"
        data-testid="product-jsonld"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(productJsonLd),
        }}
      />

      {/* Schema.org BreadcrumbList Structured Data */}
      <script
        type="application/ld+json"
        data-testid="breadcrumb-jsonld"
        dangerouslySetInnerHTML={{
          __html: safeJsonLd(breadcrumbJsonLd),
        }}
      />

      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" prefetch={true} className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <Link href="/shop" prefetch={true} className="hover:text-brand-maroon">
          Shop
        </Link>
        {product.category && (
          <>
            <ChevronRightIcon className="w-3.5 h-3.5" />
            <Link
              href={`/categories/${product.category.slug}`}
              prefetch={true}
              className="hover:text-brand-maroon"
            >
              {product.category.name}
            </Link>
          </>
        )}
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium truncate max-w-xs">{product.name}</span>
      </nav>

      {/* Main Interactive Product Detail View */}
      <ProductDetailView
        product={product}
        relatedProducts={relatedProducts}
        initialReviewSummary={initialReviewSummary}
        standardLeadTimeDays={studioSettings.standardLeadTimeDays}
        bulkTiers={buildBulkTiersFromSettings(studioSettings)}
      />
    </div>
  );
}
