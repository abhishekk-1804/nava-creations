import React from 'react';
import Link from 'next/link';
import { prisma } from '@nava/db';
import { CatalogService, isDatabaseAvailable } from '@/lib/catalog-service';
import { PlusIcon } from '@/components/admin-icons';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { AdminProductsBulkBar } from '@/components/admin/admin-products-bulk-bar';
import { AdminProductsListClient, type AdminProductRow } from '@/components/admin/admin-products-list-client';

export const dynamic = 'force-dynamic';

export default async function AdminProductsPage({
  searchParams,
}: {
  searchParams?: Promise<{ missingCost?: string; q?: string }>;
}) {
  const session = await requireAdminPageSession();
  const sp = (await searchParams) || {};
  const canSeeCost = session.role === 'SUPER_ADMIN' || session.role === 'STORE_MANAGER';
  const initialMissingCost = sp.missingCost === 'true';
  const initialSearch = sp.q ? String(sp.q).trim() : '';

  let rows: AdminProductRow[] = [];
  let categories: { id: string; name: string }[] = [];

  if (isDatabaseAvailable()) {
    const [dbProducts, dbCats] = await Promise.all([
      prisma.product.findMany({
        include: {
          category: { select: { id: true, name: true } },
          images: { orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }], take: 5 },
          variants: { include: { inventoryItem: { select: { availableQty: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      prisma.category.findMany({
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    categories = dbCats;
    rows = dbProducts.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      sku: p.variants[0]?.sku || '',
      pricePaise: p.pricePaise,
      compareAtPricePaise: p.compareAtPricePaise,
      ...(canSeeCost ? { costPricePaise: p.costPricePaise } : {}),
      status: p.status,
      isTest: Boolean(p.isTest),
      codEligibility: p.codEligibility,
      categoryId: p.categoryId,
      categoryName: p.category?.name || 'Uncategorized',
      photoCount: p.images.length,
      thumbUrl: p.images[0]?.url || null,
      variantCount: p.variants.length,
      totalStock: p.variants.reduce((sum, v) => sum + (v.inventoryItem?.availableQty ?? 0), 0),
    }));
  } else {
    const result = await CatalogService.getPublishedProducts({ limit: 100 });
    rows = result.items.map((p) => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      sku: p.sku || '',
      pricePaise: p.pricePaise,
      compareAtPricePaise: p.compareAtPricePaise ?? null,
      status: p.status,
      isTest: false,
      codEligibility: 'INHERIT',
      categoryId: p.categoryId || null,
      categoryName: p.category?.name || 'Uncategorized',
      photoCount: p.images?.length || 0,
      thumbUrl: p.images?.[0]?.url || null,
      variantCount: p.variants?.length || 1,
      totalStock: p.variants?.reduce((sum, v) => sum + (v.availableStock || 0), 0) ?? 0,
    }));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
            Products Catalogue
          </h1>
          <p className="text-xs text-stone-600 mt-1">
            Manage jewellery pieces, bangle sizes, MRP pricing, COD rules, photos, and publication status.
          </p>
        </div>

        <Link
          href="/admin/products/new"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-maroon text-white rounded text-xs font-semibold hover:bg-brand-deepMaroon transition-colors shadow-sm"
        >
          <PlusIcon className="w-4 h-4" />
          <span>Add New Piece</span>
        </Link>
      </div>

      <AdminProductsBulkBar
        products={rows.map((p) => ({
          id: p.id,
          name: p.name,
          pricePaise: p.pricePaise,
          status: p.status,
        }))}
      />

      <AdminProductsListClient
        initialProducts={rows}
        categories={categories}
        canSeeCost={canSeeCost}
        initialMissingCost={initialMissingCost}
        initialSearch={initialSearch}
      />
    </div>
  );
}
