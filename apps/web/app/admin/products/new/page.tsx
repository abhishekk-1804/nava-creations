import React from 'react';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { ProductForm } from '@/components/admin/product-form';

export const dynamic = 'force-dynamic';

export default async function AdminNewProductPage() {
  const session = await requireAdminPageSession();

  const [categories, collections] = await Promise.all([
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
  ]);

  return (
    <ProductForm
      mode="create"
      categories={categories}
      collections={collections}
      actorRole={session.role}
    />
  );
}
