import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { AdminCustomersClient } from '@/components/admin/admin-customers-client';

export const dynamic = 'force-dynamic';

export default async function AdminCustomersPage() {
  await requireAdminPageSession(['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR']);
  return <AdminCustomersClient />;
}
