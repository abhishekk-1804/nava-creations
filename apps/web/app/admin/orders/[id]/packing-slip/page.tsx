import React from 'react';
import type { Metadata } from 'next';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AtelierPackingSlipPage from '@/components/admin/packing-slip-client';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Atelier Packing Slip',
};

export default async function AdminPackingSlipPage() {
  await requireAdminPageSession();
  return <AtelierPackingSlipPage />;
}
