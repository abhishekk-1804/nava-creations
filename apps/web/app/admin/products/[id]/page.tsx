import React from 'react';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { createProductTestToken } from '@/lib/test-product-link';
import AdminEditProductPageClient, { AdminEditProductInitial } from '@/components/admin/admin-edit-product-client';

export const dynamic = 'force-dynamic';

export default async function WrappedPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireAdminPageSession();
  const { id } = await params;

  let initialProduct: AdminEditProductInitial | null = null;
  try {
    const dbProduct = await prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        slug: true,
        shortDescription: true,
        description: true,
        materialsFinish: true,
        pricePaise: true,
        compareAtPricePaise: true,
        costPricePaise: true,
        status: true,
        isFeatured: true,
        isGenuineMrp: true,
        isMadeToOrder: true,
        leadTimeDays: true,
        isCustomisable: true,
        codEligibility: true,
        publishAt: true,
        seoTitle: true,
        seoDescription: true,
        occasionTags: true,
        images: {
          orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }],
          select: { id: true, url: true, altText: true, isPrimary: true },
        },
        variants: {
          take: 1,
          orderBy: { createdAt: 'asc' },
          select: { weightGrams: true },
        },
      },
    });
    if (dbProduct) {
      initialProduct = {
        id: dbProduct.id,
        name: dbProduct.name,
        slug: dbProduct.slug,
        shortDescription: dbProduct.shortDescription || '',
        description: dbProduct.description || '',
        materialsFinish: dbProduct.materialsFinish || '',
        pricePaise: dbProduct.pricePaise,
        compareAtPricePaise: dbProduct.compareAtPricePaise,
        costPricePaise: dbProduct.costPricePaise,
        status: dbProduct.status,
        isFeatured: dbProduct.isFeatured,
        isGenuineMrp: Boolean(dbProduct.isGenuineMrp),
        isMadeToOrder: dbProduct.isMadeToOrder,
        leadTimeDays: dbProduct.leadTimeDays,
        isCustomisable: dbProduct.isCustomisable,
        codEligibility: (dbProduct.codEligibility as 'INHERIT' | 'ALLOWED' | 'BLOCKED') || 'INHERIT',
        publishAt: dbProduct.publishAt ? dbProduct.publishAt.toISOString().slice(0, 16) : '',
        seoTitle: dbProduct.seoTitle || '',
        seoDescription: dbProduct.seoDescription || '',
        tags: Array.isArray(dbProduct.occasionTags) ? dbProduct.occasionTags : [],
        weightGrams: dbProduct.variants?.[0]?.weightGrams ?? null,
        testLink: `/products/${dbProduct.slug}?testToken=${createProductTestToken(dbProduct.slug)}`,
        images: dbProduct.images,
      };
    }
  } catch (err) {
    console.warn('[AdminEditProductPage] Could not preload DB product:', err);
  }

  return <AdminEditProductPageClient initialProduct={initialProduct} actorRole={session.role} />;
}
