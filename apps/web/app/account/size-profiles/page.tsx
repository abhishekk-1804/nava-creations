import React from 'react';
import { loadAuthenticatedAccountContext } from '@/lib/account-page-helper';
import { AccountShell } from '@/components/account/account-shell';
import { AccountSizeProfilesView } from '@/components/account/account-size-profiles-view';

export const dynamic = 'force-dynamic';

export default async function AccountSizeProfilesPage() {
  const { session, counts } = await loadAuthenticatedAccountContext('/account/size-profiles');
  return (
    <AccountShell user={{ name: session.name, email: session.email }} counts={counts}>
      <AccountSizeProfilesView />
    </AccountShell>
  );
}
