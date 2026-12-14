import React from 'react';
import { loadAuthenticatedAccountContext } from '@/lib/account-page-helper';
import { CustomerAccountClient } from '@/components/account/customer-account-client';

export const dynamic = 'force-dynamic';

export default async function CustomerAccountPage() {
  const { session, counts } = await loadAuthenticatedAccountContext('/account');

  return (
    <CustomerAccountClient
      initialUser={{
        id: session.userId,
        name: session.name,
        email: session.email,
        phone: session.phone,
        role: session.role,
      }}
      initialCounts={counts}
    />
  );
}
