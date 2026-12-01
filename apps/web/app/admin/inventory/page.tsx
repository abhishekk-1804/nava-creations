import React from 'react';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { isDatabaseAvailable } from '@/lib/catalog-service';
import { SAMPLE_PRODUCTS } from '@/lib/sample-data';
import AdminInventoryPageClient, { AdminInventoryItem } from '@/components/admin/admin-inventory-client';

export const dynamic = 'force-dynamic';

export default async function WrappedPage() {
  const session = await requireAdminPageSession();
  let initialItems: AdminInventoryItem[] = [];

  if (isDatabaseAvailable()) {
    try {
      const variants = await prisma.productVariant.findMany({
        include: {
          product: { select: { name: true, slug: true, isMadeToOrder: true } },
          inventoryItem: true,
        },
        orderBy: [{ product: { name: 'asc' } }, { size: 'asc' }],
      });
      initialItems = variants.map((v) => ({
        id: v.id,
        productName: v.product?.name || v.title || 'Piece',
        productSlug: v.product?.slug || '',
        isMadeToOrder: Boolean(v.product?.isMadeToOrder),
        size: v.size || null,
        sku: v.sku,
        availableQty: v.inventoryItem?.availableQty ?? 0,
        reservedQty: v.inventoryItem?.reservedQty ?? 0,
        safetyStock: v.inventoryItem?.safetyStock ?? 0,
        version: v.inventoryItem?.version ?? 0,
        lowStockThreshold: v.lowStockThreshold ?? 3,
      }));
    } catch {
      initialItems = [];
    }
  }

  if (initialItems.length === 0) {
    initialItems = SAMPLE_PRODUCTS.flatMap((p) =>
      (p.variants || []).map((v) => ({
        id: v.id,
        productName: p.name,
        productSlug: p.slug,
        size: v.size,
        sku: v.sku,
        availableQty: v.availableStock ?? 10,
        reservedQty: 0,
        safetyStock: 2,
      }))
    );
  }

  return <AdminInventoryPageClient initialItems={initialItems} adminRole={session.role} />;
}
