import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { AdminSecurityClient } from '@/components/admin/admin-security-client';

export const dynamic = 'force-dynamic';

export default async function AdminSecurityPage() {
  const session = await requireAdminPageSession();
  return (
    <AdminSecurityClient
      mustChangePassword={Boolean(session.mustChangePassword)}
      role={session.role}
    />
  );
}
