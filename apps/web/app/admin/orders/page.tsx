import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminOrdersClient from '@/components/admin/admin-orders-client';

export const dynamic = 'force-dynamic';

export default async function AdminOrdersPage() {
  await requireAdminPageSession();
  return <AdminOrdersClient />;
}
