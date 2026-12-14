import React from 'react';
import Link from 'next/link';
import { prisma } from '@nava/db';
import { verifyCustomerServerSession } from '@/lib/customer-auth';
import { AccountShell } from '@/components/account/account-shell';
import { AccountWishlistView } from '@/components/account/account-wishlist-view';

export const dynamic = 'force-dynamic';

export default async function AccountWishlistPage() {
  const session = await verifyCustomerServerSession();

  if (session) {
    const [orders, addresses, sizeProfiles, wishlist] = await Promise.all([
      prisma.order.count({ where: { userId: session.userId } }),
      prisma.customerAddress.count({ where: { userId: session.userId } }),
      prisma.bangleSizeProfile.count({ where: { userId: session.userId } }),
      prisma.wishlistItem.count({
        where: { userId: session.userId, product: { status: 'PUBLISHED', isTest: false, archivedAt: null } },
      }),
    ]);

    return (
      <AccountShell
        user={{ name: session.name, email: session.email }}
        counts={{ orders, addresses, sizeProfiles, wishlist }}
      >
        <AccountWishlistView isAuthenticated={true} />
      </AccountShell>
    );
  }

  return (
    <div className="min-h-screen bg-brand-ivory py-8 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="bg-white border border-stone-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs">
          <div>
            <p className="text-[14px] font-semibold text-stone-900">Guest Saved Wishlist</p>
            <p className="text-[13px] text-stone-600">
              Sign in to sync your saved bangles across devices and checkout faster.
            </p>
          </div>
          <Link
            href="/login?redirect=%2Faccount%2Fwishlist"
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-brand-maroon text-white text-[13px] font-medium inline-flex items-center justify-center hover:bg-brand-deepMaroon transition-colors"
          >
            Sign In to Sync
          </Link>
        </div>
        <AccountWishlistView isAuthenticated={false} />
      </div>
    </div>
  );
}
