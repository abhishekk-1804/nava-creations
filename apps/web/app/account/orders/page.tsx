import React from 'react';
import { loadAuthenticatedAccountContext } from '@/lib/account-page-helper';
import { AccountShell } from '@/components/account/account-shell';
import { AccountOrdersView } from '@/components/account/account-orders-view';

export const dynamic = 'force-dynamic';

export default async function AccountOrdersPage() {
  const { session, counts } = await loadAuthenticatedAccountContext('/account/orders');
  return (
    <AccountShell user={{ name: session.name, email: session.email }} counts={counts}>
      <AccountOrdersView />
    </AccountShell>
  );
}
