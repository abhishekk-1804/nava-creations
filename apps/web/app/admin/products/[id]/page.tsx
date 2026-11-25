import React from 'react';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminEditProductPageClient, { AdminEditProductInitial } from '@/components/admin/admin-edit-product-client';

export const dynamic = 'force-dynamic';

export default async function WrappedPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdminPageSession();
  const { id } = await params;

  let initialProduct: AdminEditProductInitial | null = null;
  try {
    const dbProduct = await prisma.product.findUnique({
      where: { id },
      select: {
        id: true,
        name: true,
        description: true,
        pricePaise: true,
        compareAtPricePaise: true,
        status: true,
        isFeatured: true,
        isGenuineMrp: true,
      },
    });
    if (dbProduct) {
      initialProduct = {
        id: dbProduct.id,
        name: dbProduct.name,
        description: dbProduct.description || '',
        pricePaise: dbProduct.pricePaise,
        compareAtPricePaise: dbProduct.compareAtPricePaise,
        status: dbProduct.status,
        isFeatured: dbProduct.isFeatured,
        isGenuineMrp: Boolean(dbProduct.isGenuineMrp),
      };
    }
  } catch (err) {
    console.warn('[AdminEditProductPage] Could not preload DB product:', err);
  }

  return <AdminEditProductPageClient initialProduct={initialProduct} />;
}
