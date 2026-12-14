import React from 'react';
import { loadAuthenticatedAccountContext } from '@/lib/account-page-helper';
import { AccountShell } from '@/components/account/account-shell';
import { AccountEnquiriesView } from '@/components/account/account-enquiries-view';

export const dynamic = 'force-dynamic';

export default async function AccountEnquiriesPage() {
  const { session, counts } = await loadAuthenticatedAccountContext('/account/enquiries');
  return (
    <AccountShell user={{ name: session.name, email: session.email }} counts={counts}>
      <AccountEnquiriesView />
    </AccountShell>
  );
}
