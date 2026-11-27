import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { AdminStaffClient } from '@/components/admin/admin-staff-client';

export const dynamic = 'force-dynamic';

export default async function AdminStaffPage() {
  const session = await requireAdminPageSession(['SUPER_ADMIN']);
  return <AdminStaffClient currentUserId={session.userId} />;
}
