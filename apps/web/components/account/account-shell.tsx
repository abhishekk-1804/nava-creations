'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface AccountNavCounts {
  orders?: number;
  addresses?: number;
  sizeProfiles?: number;
  wishlist?: number;
}

interface AccountShellProps {
  user: {
    name?: string | null;
    email?: string | null;
  };
  counts?: AccountNavCounts;
  children: React.ReactNode;
}

const ACCOUNT_NAV_ITEMS = [
  { href: '/account', label: 'Overview', testId: 'account-nav-overview' },
  { href: '/account/orders', label: 'My Orders', testId: 'account-nav-orders' },
  { href: '/account/size-profiles', label: 'Saved Sizes', testId: 'account-nav-size-profiles' },
  { href: '/account/wishlist', label: 'Wishlist', testId: 'account-nav-wishlist' },
  { href: '/account/addresses', label: 'Addresses', testId: 'account-nav-addresses' },
  { href: '/account/enquiries', label: 'Enquiries', testId: 'account-nav-enquiries' },
  { href: '/account/rewards', label: 'Rewards & Wallet', testId: 'account-nav-rewards' },
  { href: '/account/profile', label: 'Profile & Security', testId: 'account-nav-profile' },
] as const;

export function AccountShell({ user, counts, children }: AccountShellProps) {
  const pathname = usePathname() || '/account';
  const [signingOut, setSigningOut] = useState(false);

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      window.location.assign('/login');
    }
  };

  const countFor = (href: string): number | null => {
    if (!counts) return null;
    if (href === '/account/orders' && typeof counts.orders === 'number') return counts.orders;
    if (href === '/account/addresses' && typeof counts.addresses === 'number') return counts.addresses;
    if (href === '/account/size-profiles' && typeof counts.sizeProfiles === 'number') return counts.sizeProfiles;
    if (href === '/account/wishlist' && typeof counts.wishlist === 'number') return counts.wishlist;
    return null;
  };

  return (
    <div className="min-h-screen bg-brand-ivory py-6 sm:py-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Top Mobile 390px Pill Navigation */}
        <nav
          aria-label="Account sections mobile navigation"
          data-testid="account-mobile-pill-nav"
          className="lg:hidden -mx-4 px-4 flex items-center gap-2 overflow-x-auto pb-2"
        >
          {ACCOUNT_NAV_ITEMS.map((item) => {
            const active =
              item.href === '/account' ? pathname === '/account' : pathname.startsWith(item.href);
            const badge = countFor(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                data-testid={`${item.testId}-mobile`}
                className={`min-h-[44px] px-3.5 py-2 rounded-full text-[13px] font-medium whitespace-nowrap flex items-center gap-1.5 border transition-colors ${
                  active
                    ? 'bg-brand-maroon text-white border-brand-maroon shadow-xs'
                    : 'bg-white text-stone-800 border-stone-200 hover:border-brand-maroon/40'
                }`}
              >
                <span>{item.label}</span>
                {badge !== null && (
                  <span
                    className={`px-1.5 py-0.5 text-[11px] rounded-full ${
                      active ? 'bg-white/20 text-white' : 'bg-stone-100 text-stone-700'
                    }`}
                  >
                    {badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Desktop Left Sidebar */}
          <aside
            aria-label="Account navigation sidebar"
            data-testid="account-desktop-sidebar"
            className="hidden lg:block lg:col-span-3 bg-white rounded-2xl border border-brand-sand shadow-xs p-4 space-y-4 sticky top-24"
          >
            <div className="pb-3 border-b border-stone-100">
              <span className="text-[11px] uppercase tracking-widest text-brand-darkGold font-semibold block">
                NAVA Patron Hub
              </span>
              <div className="font-serif text-base font-medium text-stone-900 mt-0.5 truncate">
                {user.name || 'Patron Account'}
              </div>
              <div className="text-xs text-stone-500 truncate">
                Personal Shopping Space
              </div>
            </div>

            <nav className="space-y-1">
              {ACCOUNT_NAV_ITEMS.map((item) => {
                const active =
                  item.href === '/account' ? pathname === '/account' : pathname.startsWith(item.href);
                const badge = countFor(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    data-testid={item.testId}
                    className={`min-h-[44px] px-3.5 py-2.5 rounded-xl text-[13px] font-medium flex items-center justify-between transition-colors ${
                      active
                        ? 'bg-brand-cream text-brand-maroon font-semibold border border-brand-sand'
                        : 'text-stone-700 hover:bg-stone-50 hover:text-stone-900'
                    }`}
                  >
                    <span>{item.label}</span>
                    {badge !== null && (
                      <span className="px-2 py-0.5 text-xs rounded-full bg-white border border-stone-200 text-stone-700">
                        {badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </nav>

            <div className="pt-3 border-t border-stone-100">
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                data-testid="account-sidebar-logout-btn"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-stone-200 text-[13px] font-medium text-stone-700 hover:text-brand-maroon hover:border-brand-maroon/40 transition-colors"
              >
                {signingOut ? 'Signing Out...' : 'Sign Out'}
              </button>
            </div>
          </aside>

          {/* Main Account View */}
          <div className="lg:col-span-9 min-w-0">{children}</div>
        </div>
      </div>
    </div>
  );
}
