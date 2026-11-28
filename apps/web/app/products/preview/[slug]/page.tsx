import React from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CatalogService } from '@/lib/catalog-service';
import { ProductPageContent, buildProductMetadata } from '@/components/product-page-content';

export const dynamic = 'force-dynamic';

interface PreviewProductPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ testToken?: string }>;
}

export async function generateMetadata({
  params,
  searchParams,
}: PreviewProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const sp = await searchParams;
  const product = await CatalogService.getProductBySlug(slug, { testToken: sp?.testToken });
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
  const product = await CatalogService.getProductBySlug(slug, { testToken: sp?.testToken });
  if (!product) {
    notFound();
  }
  return <ProductPageContent product={product} isPreview={true} />;
}
