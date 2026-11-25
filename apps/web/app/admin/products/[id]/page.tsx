import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminEditProductPageClient from '@/components/admin/admin-edit-product-client';

export const dynamic = 'force-dynamic';

export default async function WrappedPage() {
  await requireAdminPageSession();
  return <AdminEditProductPageClient />;
}
