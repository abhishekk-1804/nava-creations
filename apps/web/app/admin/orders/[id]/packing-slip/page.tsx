import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AtelierPackingSlipPage from '@/components/admin/packing-slip-client';

export const dynamic = 'force-dynamic';

export default async function AdminPackingSlipPage() {
  await requireAdminPageSession();
  return <AtelierPackingSlipPage />;
}
