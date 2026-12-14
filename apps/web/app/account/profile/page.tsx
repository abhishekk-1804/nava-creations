import React from 'react';
import { loadAuthenticatedAccountContext } from '@/lib/account-page-helper';
import { AccountShell } from '@/components/account/account-shell';
import { AccountProfileView } from '@/components/account/account-profile-view';

export const dynamic = 'force-dynamic';

export default async function AccountProfilePage() {
  const { session, counts } = await loadAuthenticatedAccountContext('/account/profile');
  return (
    <AccountShell user={{ name: session.name, email: session.email }} counts={counts}>
      <AccountProfileView />
    </AccountShell>
  );
}
