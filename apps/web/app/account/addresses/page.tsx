import React from 'react';
import { loadAuthenticatedAccountContext } from '@/lib/account-page-helper';
import { AccountShell } from '@/components/account/account-shell';
import { AccountAddressesView } from '@/components/account/account-addresses-view';

export const dynamic = 'force-dynamic';

export default async function AccountAddressesPage() {
  const { session, counts } = await loadAuthenticatedAccountContext('/account/addresses');
  return (
    <AccountShell user={{ name: session.name, email: session.email }} counts={counts}>
      <AccountAddressesView />
    </AccountShell>
  );
}
