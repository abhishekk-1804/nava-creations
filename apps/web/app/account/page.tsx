import React from 'react';
import { redirect } from 'next/navigation';
import { verifyCustomerServerSession } from '@/lib/customer-auth';
import { CustomerAccountClient } from '@/components/account/customer-account-client';

export const dynamic = 'force-dynamic';

export default async function CustomerAccountPage() {
  const session = await verifyCustomerServerSession();

  if (!session) {
    redirect('/login?redirect=%2Faccount&reauth=1');
  }

  return (
    <CustomerAccountClient
      initialUser={{
        id: session.userId,
        name: session.name,
        email: session.email,
        phone: session.phone,
        role: session.role,
      }}
    />
  );
}
