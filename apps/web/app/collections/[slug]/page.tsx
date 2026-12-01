import React from 'react';
import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { prisma } from '@nava/db';
import { CatalogService } from '@/lib/catalog-service';
import { isActiveLookbookAvailable } from '@/lib/lookbook-utils';
import { ProductCard } from '@/components/product-card';
import { ChevronRightIcon, ArrowRightIcon, WhatsAppIcon } from '@/components/icons';
import { buildWhatsAppLink } from '@/lib/config';
import { safeJsonLd } from '@/lib/json-ld';

// Edge-cached ISR: Revalidate curated collection queries every hour
export const revalidate = 3600;
export const dynamicParams = true;

export async function generateStaticParams() {
  try {
    if (!process.env.DATABASE_URL) return [];
    const rows = await prisma.collection.findMany({
      where: {
        status: 'PUBLISHED',
        OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }],
      },
      select: { slug: true },
      orderBy: { displayOrder: 'asc' },
      take: 30,
    });
    return rows.map((r) => ({ slug: r.slug }));
  } catch {
    return [];
  }
}

interface CollectionPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: CollectionPageProps): Promise<Metadata> {
  const { slug } = await params;
  const result = await CatalogService.getCollectionProducts(slug, { limit: 1 });
  const title = result?.collection?.name || slug.replace(/-/g, ' ');
  const description =
    result?.collection?.description ||
    `Explore the curated ${title} bangle and bridal chuda collection from NAVA CREATIONS Bengaluru.`;

  return {
    title: `${title} | NAVA CREATIONS Bengaluru`,
    description,
    alternates: { canonical: `/collections/${slug}` },
    openGraph: {
      title: `${title} | NAVA CREATIONS Bengaluru`,
      description,
      type: 'website',
      images: result?.collection?.coverImageUrl ? [{ url: result.collection.coverImageUrl }] : [],
    },
    twitter: { card: 'summary_large_image', title: `${title} | NAVA CREATIONS`, description },
  };
}

export default async function CollectionPage({ params }: CollectionPageProps) {
  const { slug } = await params;
  const result = await CatalogService.getCollectionProducts(slug, { limit: 24 });

  if (!result) {
    notFound();
  }

  const { collection, products } = result;
  const hasLookbookPdf = await isActiveLookbookAvailable();
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://navacreations.com';
  const breadcrumbJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
      { '@type': 'ListItem', position: 2, name: 'Shop', item: `${baseUrl}/shop` },
      { '@type': 'ListItem', position: 3, name: collection.name, item: `${baseUrl}/collections/${collection.slug}` },
    ],
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-12">
      <script
        type="application/ld+json"
        data-testid="collection-breadcrumb-jsonld"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbJsonLd) }}
      />
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" prefetch={true} className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <Link href="/shop" prefetch={true} className="hover:text-brand-maroon">
          Collections
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium">{collection.name}</span>
      </nav>

      {/* Collection Hero Banner */}
      <div className="bg-brand-deepMaroon rounded-2xl overflow-hidden text-white grid grid-cols-1 lg:grid-cols-2 items-center">
        <div className="p-8 sm:p-12 lg:p-16 space-y-6">
          <span className="text-xs uppercase tracking-widest text-brand-lightGold font-semibold">
            Curated Merchandising Edit
          </span>
          <h1 className="font-serif text-3xl sm:text-5xl font-normal leading-tight">
            {collection.name}
          </h1>
          {collection.description && (
            <p className="text-sm text-stone-300 leading-relaxed max-w-lg">
              {collection.description}
            </p>
          )}
          <div className="pt-2 flex flex-wrap gap-4 items-center">
            {slug === 'bridal-edit-2026' && hasLookbookPdf && (
              <>
                <a
                  href="/nava-bridal-edit-2026.pdf"
                  download="nava-bridal-edit-2026.pdf"
                  data-testid="collection-download-lookbook-pdf"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-full border-2 border-brand-gold bg-brand-gold text-stone-900 hover:bg-brand-lightGold text-xs font-bold transition-all shadow-md min-h-[44px] group"
                >
                  <span>Download 2026 Lookbook (PDF)</span>
                  <ArrowRightIcon className="w-3.5 h-3.5 transition-transform motion-safe:group-hover:translate-x-1 motion-reduce:transform-none" />
                </a>
                <Link
                  href="/lookbook/bridal-edit-2026"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-lightGold hover:text-white underline underline-offset-4 py-2 min-h-[44px]"
                >
                  <span>Online Trousseau Guide &rarr;</span>
                </Link>
              </>
            )}

            <a
              href={buildWhatsAppLink(`Hello NAVA Creations Bengaluru, I would like to enquire about bespoke pieces from the ${collection.name} collection.`)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-6 py-3 bg-emerald-700 text-white rounded-lg text-xs font-semibold hover:bg-emerald-800 transition-colors shadow-sm"
            >
              <WhatsAppIcon className="w-4 h-4" />
              <span>WhatsApp Bridal Concierge</span>
            </a>
          </div>
        </div>

        <div className="h-64 lg:h-full min-h-[320px] bg-[#250812] relative flex items-center justify-center p-6 border-t lg:border-t-0 lg:border-l border-brand-gold/30">
          {collection.coverImageUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={collection.coverImageUrl}
              alt={collection.name}
              className="w-full h-full object-cover rounded-xl"
            />
          ) : (
            <div className="text-center space-y-3 p-6 bg-white/5 rounded-2xl border border-brand-gold/40">
              <span className="font-serif text-2xl text-brand-lightGold block">NAVA CREATIONS</span>
              <span className="text-xs tracking-widest uppercase text-stone-300 block">Bengaluru Atelier Trousseau</span>
              <p className="text-[11px] text-stone-400 max-w-xs mx-auto">
                Hand-finished Jadau Kundan stonework &bull; Custom sized 2.2 to 2.10
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Collection Products */}
      <div className="space-y-6">
        <div className="flex items-center justify-between border-b border-brand-sand pb-4">
          <h2 className="font-serif text-2xl font-medium text-stone-900">
            Pieces in this Collection ({products.items.length})
          </h2>
          <Link
            href="/shop"
            className="text-xs font-semibold uppercase tracking-wider text-brand-maroon hover:text-brand-deepMaroon flex items-center gap-1"
          >
            <span>All Collections</span>
            <ArrowRightIcon className="w-3.5 h-3.5" />
          </Link>
        </div>

        {products.items.length === 0 ? (
          <div className="py-16 text-center bg-white rounded-lg border border-stone-200 p-8">
            <p className="text-xs text-stone-500">
              No products are currently published in this collection.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
            {products.items.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
