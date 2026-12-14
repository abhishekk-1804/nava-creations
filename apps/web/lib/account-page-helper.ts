import { redirect } from 'next/navigation';
import { prisma } from '@nava/db';
import { verifyCustomerServerSession } from '@/lib/customer-auth';
import type { AccountNavCounts } from '@/components/account/account-shell';

export async function loadAuthenticatedAccountContext(redirectPath: string) {
  const session = await verifyCustomerServerSession();
  if (!session) {
    redirect(`/login?redirect=${encodeURIComponent(redirectPath)}&reauth=1`);
  }

  const [orders, addresses, sizeProfiles, wishlist] = await Promise.all([
    prisma.order.count({ where: { userId: session.userId } }),
    prisma.customerAddress.count({ where: { userId: session.userId } }),
    prisma.bangleSizeProfile.count({ where: { userId: session.userId } }),
    prisma.wishlistItem.count({
      where: { userId: session.userId, product: { status: 'PUBLISHED', isTest: false, archivedAt: null } },
    }),
  ]);

  const counts: AccountNavCounts = { orders, addresses, sizeProfiles, wishlist };
  return { session, counts };
}
