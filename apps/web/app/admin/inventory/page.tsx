import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminInventoryPageClient from '@/components/admin/admin-inventory-client';

export const dynamic = 'force-dynamic';

export default async function WrappedPage() {
  await requireAdminPageSession();
  return <AdminInventoryPageClient />;
}
