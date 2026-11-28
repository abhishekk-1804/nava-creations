import React from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { prisma } from '@nava/db';
import { CatalogService } from '@/lib/catalog-service';
import { ProductPageContent, buildProductMetadata } from '@/components/product-page-content';

// Time-based ISR (1 hour) paired with on-demand revalidatePath() on product/image/stock mutations.
// Preview tokens rewrite internally to /products/preview/[slug] so public product pages stay statically ISR-cached.
export const revalidate = 3600;
export const dynamicParams = true;

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateStaticParams() {
  try {
    if (!process.env.DATABASE_URL) return [];
    const products = await prisma.product.findMany({
      where: {
        status: 'PUBLISHED',
        OR: [{ publishAt: null }, { publishAt: { lte: new Date() } }],
      },
      select: { slug: true },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    return products.map((p) => ({ slug: p.slug }));
  } catch {
    return [];
  }
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await CatalogService.getProductBySlug(slug);

  if (!product) {
    const redirectedSlug = await CatalogService.getSlugRedirect(slug);
    if (redirectedSlug) {
      permanentRedirect(`/products/${redirectedSlug}`);
    }
    notFound();
  }

  return buildProductMetadata(product, slug);
}

export default async function ProductDetailPage({ params }: ProductPageProps) {
  const { slug } = await params;
  const product = await CatalogService.getProductBySlug(slug);

  if (!product) {
    const redirectedSlug = await CatalogService.getSlugRedirect(slug);
    if (redirectedSlug) {
      permanentRedirect(`/products/${redirectedSlug}`);
    }
    notFound();
  }

  return <ProductPageContent product={product} />;
}
