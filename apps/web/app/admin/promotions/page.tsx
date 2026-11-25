import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminPromotionsPageClient from '@/components/admin/admin-promotions-client';

export const dynamic = 'force-dynamic';

export default async function WrappedPage() {
  await requireAdminPageSession();
  return <AdminPromotionsPageClient />;
}
