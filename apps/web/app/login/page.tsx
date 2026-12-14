import React from 'react';
import { redirect } from 'next/navigation';
import { CustomerLoginForm } from '@/components/auth/customer-login-form';
import { verifyCustomerServerSession } from '@/lib/customer-auth';
import { sanitizeRedirectPath } from '@/lib/redirect-utils';

export const dynamic = 'force-dynamic';

interface LoginPageProps {
  searchParams: Promise<{
    redirect?: string;
    next?: string;
    error?: string;
    reauth?: string;
    resetToken?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const redirectUrl = sanitizeRedirectPath(params?.redirect ?? params?.next, '/account');

  if (!params?.reauth && !params?.error && !params?.resetToken) {
    const existingSession = await verifyCustomerServerSession();
    if (existingSession) {
      redirect(redirectUrl);
    }
  }

  return (
    <CustomerLoginForm
      initialRedirect={redirectUrl}
      initialError={params?.error ?? null}
      initialResetToken={params?.resetToken ?? null}
    />
  );
}
