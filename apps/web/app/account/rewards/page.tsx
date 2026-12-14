import React from 'react';
import { loadAuthenticatedAccountContext } from '@/lib/account-page-helper';
import { AccountShell } from '@/components/account/account-shell';
import { AccountRewardsView } from '@/components/account/account-rewards-view';

export const dynamic = 'force-dynamic';

export default async function AccountRewardsPage() {
  const { session, counts } = await loadAuthenticatedAccountContext('/account/rewards');
  return (
    <AccountShell user={{ name: session.name, email: session.email }} counts={counts}>
      <AccountRewardsView />
    </AccountShell>
  );
}
