import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminNewProductPageClient from '@/components/admin/admin-new-product-client';

export const dynamic = 'force-dynamic';

export default async function WrappedPage() {
  await requireAdminPageSession();
  return <AdminNewProductPageClient />;
}
