import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { prisma } from '@nava/db';
import { CatalogService } from '@/lib/catalog-service';
import { ProductCard } from '@/components/product-card';
import { ChevronRightIcon, ArrowRightIcon } from '@/components/icons';
import { safeJsonLd } from '@/lib/json-ld';

// Edge-cached ISR: Revalidate category queries every hour
export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  try {
    if (!process.env.DATABASE_URL) return [];
    const rows = await prisma.category.findMany({
      where: { isActive: true },
      select: { slug: true },
      orderBy: { displayOrder: 'asc' },
      take: 30,
    });
    return rows.map((r) => ({ slug: r.slug }));
  } catch {
    return [];
  }
}

interface CategoryPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  const allCategories = await CatalogService.getAllCategoriesFlat(true);
  const currentCategory =
    allCategories.find((c) => c.slug === slug) ||
    (await CatalogService.getCategories()).find((c) => c.slug === slug);

  const name = currentCategory?.name || slug.replace(/-/g, ' ');
  const description =
    currentCategory?.description ||
    `Shop handcrafted ${name} made in Bengaluru by NAVA CREATIONS across sizes 2.2 to 2.10.`;

  return {
    title: `${name} | NAVA CREATIONS Bengaluru`,
    description,
    alternates: { canonical: `/categories/${slug}` },
    openGraph: {
      title: `${name} | NAVA CREATIONS Bengaluru`,
      description,
      type: 'website',
      images: [
        {
          url: '/branding/nava-og-default.png',
          width: 1200,
          height: 630,
          alt: `${name} — NAVA CREATIONS Bengaluru`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${name} | NAVA CREATIONS`,
      description,
      images: ['/branding/nava-og-default.png'],
    },
  };
}

export default async function CategoryPage({ params }: CategoryPageProps) {
  const { slug } = await params;
  const allCategories = await CatalogService.getAllCategoriesFlat(true);
  const currentCategory = allCategories.find((c) => c.slug === slug)
    || (await CatalogService.getCategories()).find((c) => c.slug === slug);

  if (!currentCategory) {
    // If slug matches a curated collection, safely redirect to the collection page
    const collections = await CatalogService.getPublishedCollections();
    if (collections.some((col) => col.slug === slug)) {
      redirect(`/collections/${slug}`);
    }
    // Otherwise fallback to canonical shop filtered by category slug (zero 404 guarantee)
    redirect(`/shop?category=${encodeURIComponent(slug)}`);
  }

  const productsResult = await CatalogService.getPublishedProducts({
    categoryId: currentCategory.id,
    limit: 24,
  });

  const products = productsResult.items;
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://navacreations.com';
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
      { '@type': 'ListItem', position: 2, name: 'Shop', item: `${baseUrl}/shop` },
      { '@type': 'ListItem', position: 3, name: currentCategory.name, item: `${baseUrl}/categories/${currentCategory.slug}` },
    ],
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8">
      <script
        type="application/ld+json"
        data-testid="category-breadcrumb-jsonld"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
      />
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" prefetch={true} className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <Link href="/shop" prefetch={true} className="hover:text-brand-maroon">
          Categories
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium">{currentCategory.name}</span>
      </nav>

      {/* Category Header */}
      <div className="bg-brand-cream border border-brand-sand rounded-xl p-8 sm:p-12 text-center max-w-4xl mx-auto">
        <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block mb-2">
          Curated Category
        </span>
        <h1 className="font-serif text-3xl sm:text-4xl font-normal text-stone-900">
          {currentCategory.name}
        </h1>
        {currentCategory.description && (
          <p className="mt-3 text-sm text-stone-600 max-w-xl mx-auto leading-relaxed">
            {currentCategory.description}
          </p>
        )}
        <div className="mt-6 flex justify-center">
          <Link
            href="/shop"
            prefetch={true}
            className="text-xs font-semibold uppercase tracking-wider text-brand-maroon hover:text-brand-deepMaroon flex items-center gap-1"
          >
            <span>Explore All Accessories</span>
            <ArrowRightIcon className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Product Grid */}
      {products.length === 0 ? (
        <div className="py-16 text-center bg-white rounded-lg border border-stone-200 p-8">
          <h3 className="font-serif text-lg text-stone-800 mb-2">
            No pieces currently listed in this category
          </h3>
          <p className="text-xs text-stone-500 max-w-sm mx-auto mb-6">
            Our artisans are handcrafting new items. Check back shortly or contact our workshop for bespoke orders.
          </p>
          <Link
            href="/shop"
            className="px-6 py-2 bg-brand-maroon text-white text-xs font-medium rounded hover:bg-brand-deepMaroon"
          >
            Explore All Pieces
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}
    </div>
  );
}
