import React from 'react';
import { notFound } from 'next/navigation';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { createProductTestToken } from '@/lib/test-product-link';
import { ProductForm, ProductFormInitialData } from '@/components/admin/product-form';

export const dynamic = 'force-dynamic';

export default async function AdminEditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireAdminPageSession();
  const { id } = await params;

  const [categories, collections, dbProduct] = await Promise.all([
    prisma.category
      .findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, slug: true },
      })
      .catch(() => []),
    prisma.collection
      .findMany({
        orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
        select: { id: true, name: true, slug: true },
      })
      .catch(() => []),
    prisma.product
      .findUnique({
        where: { id },
        select: {
          id: true,
          name: true,
          slug: true,
          categoryId: true,
          shortDescription: true,
          description: true,
          materialsFinish: true,
          highlights: true,
          careInstructions: true,
          boxContents: true,
          occasionTags: true,
          colourTags: true,
          pricePaise: true,
          compareAtPricePaise: true,
          costPricePaise: true,
          status: true,
          isFeatured: true,
          isGenuineMrp: true,
          isMadeToOrder: true,
          leadTimeDays: true,
          isCustomisable: true,
          weightGrams: true,
          packageSize: true,
          giftEligible: true,
          bulkEligible: true,
          codEligibility: true,
          hideSoldOutSizes: true,
          publishAt: true,
          seoTitle: true,
          seoDescription: true,
          collections: {
            select: { collectionId: true },
          },
          images: {
            orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }],
            select: { id: true, url: true, altText: true, isPrimary: true },
          },
          variants: {
            where: { isActive: true },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              title: true,
              size: true,
              sku: true,
              pricePaise: true,
              lowStockThreshold: true,
              weightGrams: true,
              inventoryItem: { select: { availableQty: true } },
            },
          },
        },
      })
      .catch(() => null),
  ]);

  if (!dbProduct) {
    notFound();
  }

  const initialProduct: ProductFormInitialData = {
    id: dbProduct.id,
    name: dbProduct.name,
    slug: dbProduct.slug,
    categoryId: dbProduct.categoryId,
    collectionIds: dbProduct.collections.map((c) => c.collectionId),
    shortDescription: dbProduct.shortDescription || '',
    description: dbProduct.description || '',
    materialsFinish: dbProduct.materialsFinish || '',
    highlights: Array.isArray(dbProduct.highlights) ? dbProduct.highlights : [],
    careInstructions: dbProduct.careInstructions || '',
    boxContents: dbProduct.boxContents || '',
    occasionTags: Array.isArray(dbProduct.occasionTags) ? dbProduct.occasionTags : [],
    colourTags: Array.isArray(dbProduct.colourTags) ? dbProduct.colourTags : [],
    pricePaise: dbProduct.pricePaise,
    compareAtPricePaise: dbProduct.compareAtPricePaise,
    costPricePaise: dbProduct.costPricePaise,
    status: dbProduct.status,
    isFeatured: dbProduct.isFeatured,
    isGenuineMrp: Boolean(dbProduct.isGenuineMrp),
    isMadeToOrder: dbProduct.isMadeToOrder,
    leadTimeDays: dbProduct.leadTimeDays,
    isCustomisable: dbProduct.isCustomisable,
    weightGrams: dbProduct.weightGrams ?? dbProduct.variants?.[0]?.weightGrams ?? null,
    packageSize: dbProduct.packageSize || 'Single Velvet Box',
    giftEligible: dbProduct.giftEligible,
    bulkEligible: dbProduct.bulkEligible,
    codEligibility: (dbProduct.codEligibility as 'INHERIT' | 'ALLOWED' | 'BLOCKED') || 'INHERIT',
    hideSoldOutSizes: Boolean(dbProduct.hideSoldOutSizes),
    publishAt: dbProduct.publishAt ? dbProduct.publishAt.toISOString().slice(0, 16) : '',
    seoTitle: dbProduct.seoTitle || '',
    seoDescription: dbProduct.seoDescription || '',
    testLink: `/products/${dbProduct.slug}?testToken=${createProductTestToken(dbProduct.slug)}`,
    images: dbProduct.images,
    variants: dbProduct.variants.map((v) => ({
      id: v.id,
      title: v.title,
      size: v.size,
      sku: v.sku,
      pricePaise: v.pricePaise,
      availableQty: v.inventoryItem?.availableQty ?? 0,
      lowStockThreshold: v.lowStockThreshold,
      weightGrams: v.weightGrams,
    })),
  };

  return (
    <ProductForm
      mode="edit"
      categories={categories}
      collections={collections}
      initialProduct={initialProduct}
      actorRole={session.role}
    />
  );
}
