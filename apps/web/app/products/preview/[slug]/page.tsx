import React from 'react';
import type { Metadata } from 'next';
import { notFound, permanentRedirect } from 'next/navigation';
import { prisma } from '@nava/db';
import { CatalogService } from '@/lib/catalog-service';
import { ProductPageContent, buildProductMetadata } from '@/components/product-page-content';

export const dynamic = 'force-dynamic';

interface PreviewProductPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ testToken?: string }>;
}

async function resolveDraftPreviewProduct(slug: string, testToken?: string) {
  if (process.env.DATABASE_URL) {
    const statusRow = await prisma.product.findUnique({
      where: { slug },
      select: { slug: true, status: true, publishAt: true },
    });
    if (
      statusRow &&
      statusRow.status === 'PUBLISHED' &&
      (!statusRow.publishAt || statusRow.publishAt <= new Date())
    ) {
      permanentRedirect(`/products/${encodeURIComponent(statusRow.slug)}`);
    }
  }
  if (!testToken) {
    return null;
  }
  return CatalogService.getProductBySlug(slug, { testToken });
}

export async function generateMetadata({
  params,
  searchParams,
}: PreviewProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const product = await resolveDraftPreviewProduct(slug, sp?.testToken);
  if (!product) {
    notFound();
  }
  return buildProductMetadata(product, slug, { isPreview: true });
}

export default async function ProductPreviewPage({
  params,
  searchParams,
}: PreviewProductPageProps) {
  const { slug } = await params;
  const sp = await searchParams;
  const product = await resolveDraftPreviewProduct(slug, sp?.testToken);
  if (!product) {
    notFound();
  }
  return <ProductPageContent product={product} isPreview={true} />;
}
