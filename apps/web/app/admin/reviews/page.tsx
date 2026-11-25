import React from 'react';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import AdminReviewsClient from '@/components/admin/admin-reviews-client';

export const dynamic = 'force-dynamic';

export default async function AdminReviewsPage() {
  const session = await requireAdminPageSession();
  return <AdminReviewsClient adminRole={session.role} />;
}
