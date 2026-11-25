import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminAuditClient from '@/components/admin/admin-audit-client';

export const dynamic = 'force-dynamic';

export default async function AdminAuditPage() {
  await requireAdminPageSession();
  return <AdminAuditClient />;
}
