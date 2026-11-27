import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { AdminDangerZoneClient } from '@/components/admin/admin-danger-zone-client';

export const dynamic = 'force-dynamic';

export default async function AdminDangerZonePage() {
  await requireAdminPageSession(['SUPER_ADMIN']);
  return <AdminDangerZoneClient />;
}
