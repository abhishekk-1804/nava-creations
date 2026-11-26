import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminContentClient from '@/components/admin/admin-content-client';

export const dynamic = 'force-dynamic';

export default async function AdminContentPage() {
  await requireAdminPageSession();
  return <AdminContentClient />;
}
