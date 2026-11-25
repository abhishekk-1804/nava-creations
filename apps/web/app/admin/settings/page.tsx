import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminSettingsPageClient from '@/components/admin/admin-settings-client';

export const dynamic = 'force-dynamic';

export default async function WrappedPage() {
  await requireAdminPageSession();
  return <AdminSettingsPageClient />;
}
