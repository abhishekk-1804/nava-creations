import React from 'react';
import { AdminLoginForm } from '@/components/admin/admin-login-form';
import { isLoopbackTestDatabaseUrl } from '@/lib/env-validator';

export const dynamic = 'force-dynamic';

interface AdminLoginPageProps {
  searchParams: Promise<{ next?: string; redirect?: string }>;
}

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
  const params = await searchParams;
  const rawNext = params?.next ?? params?.redirect ?? null;

  const allowTokenTab =
    Boolean(process.env.ADMIN_BOOTSTRAP_TOKEN?.trim()) ||
    (process.env.APP_ENV === 'test' &&
      Boolean(process.env.ADMIN_AUTH_SECRET?.trim().startsWith('test-only-e2e-admin-')) &&
      isLoopbackTestDatabaseUrl(process.env.DATABASE_URL));

  return <AdminLoginForm initialNext={rawNext} showTokenTab={allowTokenTab} />;
}
