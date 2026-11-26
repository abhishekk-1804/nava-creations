import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { CatalogService } from '@/lib/catalog-service';
import { CatalogSortOption, normalizeCatalogSort } from '@/lib/catalog-ranking';
import { buildWhatsAppLink } from '@/lib/config';
import { ProductCard } from '@/components/product-card';
import { ShopFiltersClient } from '@/components/shop-filters-client';
import { SearchIcon, ChevronRightIcon, ArrowRightIcon, WhatsAppIcon } from '@/components/icons';

export const revalidate = 3600;

export const metadata: Metadata = {
  title: 'Shop Bridal Bangles, Kundan Kadas & Return Gifts | NAVA CREATIONS Bengaluru',
  description:
    'Browse handcrafted Bengaluru bridal chudas, silk-thread bangles, temple Kundan kadas, and wedding return gifts by bangle size (2.2–2.10), occasion, craft, and price.',
  alternates: {
    canonical: '/shop',
  },
  openGraph: {
    title: 'Shop Bridal Bangles & Kundan Jewellery | NAVA CREATIONS Bengaluru',
    description:
      'Filter handmade bangles and bespoke bridal chudas by size, craft material, occasion, and colour.',
    type: 'website',
    images: [
      {
        url: '/branding/nava-og-default.png',
        width: 1200,
        height: 630,
        alt: 'NAVA CREATIONS Shop Bridal Bangles & Kundan Jewellery',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Shop Bridal Bangles & Kundan Jewellery | NAVA CREATIONS Bengaluru',
    description:
      'Browse Bengaluru-crafted bridal chudas, Kundan kadas, and handmade bangles.',
    images: ['/branding/nava-og-default.png'],
  },
};

interface ShopPageProps {
  searchParams: Promise<{
    category?: string;
    collection?: string;
    search?: string;
    featured?: string;
    size?: string;
    price?: string;
    occasion?: string;
    material?: string;
    colour?: string;
    sort?: string;
    page?: string;
  }>;
}

function parsePriceBounds(price?: string): { minPricePaise?: number; maxPricePaise?: number } {
  if (price === 'under-1500') return { maxPricePaise: 150000 };
  if (price === '1500-3000') return { minPricePaise: 150000, maxPricePaise: 300000 };
  if (price === 'above-3000') return { minPricePaise: 300000 };
  return {};
}

export default async function ShopPage({ searchParams }: ShopPageProps) {
  const params = await searchParams;
  const page = params.page ? Math.max(1, parseInt(params.page, 10) || 1) : 1;
  const search = params.search || undefined;
  const categoryId = params.category || undefined;
  const collectionId = params.collection || undefined;
  const isFeatured = params.featured === 'true' ? true : undefined;
  const size = params.size || undefined;
  const price = params.price || undefined;
  const occasion = params.occasion || undefined;
  const material = params.material || undefined;
  const colour = params.colour || undefined;
  const sort: CatalogSortOption | undefined = params.sort
    ? normalizeCatalogSort(params.sort)
    : undefined;
  const { minPricePaise, maxPricePaise } = parsePriceBounds(price);

  const [productsResult, categories, collections] = await Promise.all([
    CatalogService.getPublishedProducts({
      page,
      limit: 12,
      categoryId,
      collectionId,
      search,
      isFeatured,
      size,
      minPricePaise,
      maxPricePaise,
      occasion,
      material,
      colour,
      sort,
    }),
    CatalogService.getCategories(),
    CatalogService.getPublishedCollections(),
  ]);

  const { items: products, total, totalPages, hasNextPage, hasPrevPage } = productsResult;

  const activeCategoryValue = categories.find((c) => c.id === categoryId || c.slug === categoryId)?.slug || categoryId || '';
  const activeCollectionValue = collections.find((c) => c.id === collectionId || c.slug === collectionId)?.slug || collectionId || '';

  const buildPageHref = (targetPage: number) => {
    const qs = new URLSearchParams();
    qs.set('page', String(targetPage));
    if (categoryId) qs.set('category', categoryId);
    if (collectionId) qs.set('collection', collectionId);
    if (search) qs.set('search', search);
    if (isFeatured) qs.set('featured', 'true');
    if (size) qs.set('size', size);
    if (price) qs.set('price', price);
    if (occasion) qs.set('occasion', occasion);
    if (material) qs.set('material', material);
    if (colour) qs.set('colour', colour);
    if (sort) qs.set('sort', sort);
    return `/shop?${qs.toString()}`;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8">
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium">Shop All</span>
      </nav>

      {/* Page Header */}
      <div className="border-b border-brand-sand pb-6 space-y-2">
        <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block">
          Catalogue
        </span>
        <h1 className="font-serif text-3xl sm:text-4xl font-normal text-stone-900">
          Handcrafted Bengaluru Bangles &amp; Atelier Jewellery
        </h1>
        <p className="text-xs sm:text-sm text-stone-600 max-w-3xl leading-relaxed">
          Precision Indian bangle sizes (2.2&ndash;2.10), cushioned keepsake packaging, and 7-day size exchange.
        </p>
      </div>

      {/* Category Pills Navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
        <Link
          href="/shop"
          prefetch={true}
          className={`px-3.5 py-1.5 text-xs rounded-full whitespace-nowrap transition-colors min-h-[34px] flex items-center ${
            !categoryId
              ? 'bg-brand-maroon text-white font-semibold'
              : 'bg-white border border-stone-200 text-stone-700 hover:border-brand-maroon'
          }`}
        >
          All Items
        </Link>
        {categories.map((c) => {
          const isSelected = categoryId === c.id || categoryId === c.slug;
          return (
            <Link
              key={c.id}
              href={`/shop?category=${c.slug}`}
              prefetch={true}
              className={`px-3.5 py-1.5 text-xs rounded-full whitespace-nowrap transition-colors min-h-[34px] flex items-center ${
                isSelected
                  ? 'bg-brand-maroon text-white font-semibold'
                  : 'bg-white border border-stone-200 text-stone-700 hover:border-brand-maroon'
              }`}
            >
              {c.name}
            </Link>
          );
        })}
      </div>

      {/* Multi-Facet Search, Filters, Sort & Active Chips */}
      <ShopFiltersClient
        categories={categories}
        collections={collections}
        activeFilters={{
          search,
          category: activeCategoryValue || undefined,
          collection: activeCollectionValue || undefined,
          size,
          price,
          occasion,
          material,
          colour,
          sort,
        }}
        totalCount={total}
        shownCount={products.length}
      />

      {/* Product Grid or Empty State */}
      {products.length === 0 ? (
        <div
          data-testid="shop-empty-state"
          className="py-12 sm:py-16 text-center bg-brand-cream/40 rounded-2xl border border-brand-sand p-6 sm:p-10 max-w-2xl mx-auto space-y-6"
        >
          <div className="w-12 h-12 rounded-full bg-brand-gold/15 border border-brand-gold/30 flex items-center justify-center text-brand-darkGold mx-auto">
            <SearchIcon className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[11px] uppercase tracking-widest text-brand-darkGold font-semibold block mb-1">
              Atelier Catalogue Search
            </span>
            <h3 className="font-serif text-2xl sm:text-3xl text-stone-900 font-normal">
              No pieces found
            </h3>
          </div>
          <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
            Our Bengaluru artisans craft bespoke bridal chuda, kadas, and custom sizes (2.2&ndash;2.10) to order.{search ? ` No pieces matched “${search}”.` : ''}
          </p>

          {categories.length > 0 && (
            <div data-testid="shop-empty-suggestions" className="space-y-2.5">
              <span className="text-[11px] uppercase tracking-wider text-stone-600 font-semibold block">
                Popular Categories
              </span>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {categories.slice(0, 5).map((cat) => (
                  <Link
                    key={cat.id}
                    href={`/shop?category=${encodeURIComponent(cat.slug)}`}
                    className="min-h-[40px] px-4 py-2 rounded-full bg-white hover:bg-brand-cream border border-brand-sand text-xs font-medium text-stone-800 hover:border-brand-maroon transition-colors flex items-center"
                  >
                    {cat.name}
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
            <a
              href={buildWhatsAppLink(
                search
                  ? `Namaskara NAVA Atelier, I searched for "${search}" on your shop and would love assistance finding or customising a piece.`
                  : 'Namaskara NAVA Atelier, I need help finding handcrafted bangles or placing a custom order.'
              )}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="shop-empty-whatsapp"
              className="w-full sm:w-auto min-h-[44px] px-5 py-3 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold uppercase tracking-wider rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2"
            >
              <WhatsAppIcon className="w-4 h-4" />
              <span>Ask Atelier on WhatsApp</span>
            </a>
            <Link
              href="/contact"
              data-testid="shop-empty-quote"
              className="w-full sm:w-auto min-h-[44px] px-5 py-3 bg-brand-maroon hover:bg-brand-deepMaroon text-white text-xs font-semibold uppercase tracking-wider rounded-xl transition-colors shadow-sm flex items-center justify-center gap-2"
            >
              <span>Request Bespoke Order</span>
              <ArrowRightIcon className="w-3.5 h-3.5" />
            </Link>
            <Link
              href="/corporate-gifting#quote"
              data-testid="shop-empty-corporate-gifting"
              className="w-full sm:w-auto min-h-[44px] px-5 py-3 bg-amber-100 hover:bg-amber-200 border border-amber-300 text-stone-900 text-xs font-semibold uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center gap-2"
            >
              <span>Corporate &amp; Event Quotes</span>
            </Link>
            <Link
              href="/shop"
              className="w-full sm:w-auto min-h-[44px] px-5 py-3 bg-white hover:bg-brand-cream border border-brand-sand text-stone-800 text-xs font-medium uppercase tracking-wider rounded-xl transition-colors flex items-center justify-center"
            >
              Clear All Filters
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
          {products.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      )}

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="pt-8 border-t border-brand-sand flex items-center justify-between text-xs">
          <div>
            Page {page} of {totalPages}
          </div>
          <div className="flex items-center gap-2">
            {hasPrevPage && (
              <Link
                href={buildPageHref(page - 1)}
                className="px-4 py-2 border border-stone-300 rounded text-stone-800 hover:bg-stone-50"
              >
                Previous
              </Link>
            )}
            {hasNextPage && (
              <Link
                href={buildPageHref(page + 1)}
                className="px-4 py-2 bg-brand-maroon text-white rounded font-medium hover:bg-brand-deepMaroon"
              >
                Next Page
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
