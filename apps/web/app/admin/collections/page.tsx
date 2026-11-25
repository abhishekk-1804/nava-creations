import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminCollectionsPageClient from '@/components/admin/admin-collections-client';

export const dynamic = 'force-dynamic';

export default async function WrappedPage() {
  await requireAdminPageSession();
  return <AdminCollectionsPageClient />;
}
