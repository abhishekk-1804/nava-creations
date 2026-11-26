'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCart } from '@/lib/cart-context';
import {
  ShoppingBagIcon,
  UserIcon,
  SparklesIcon,
  LayersIcon,
} from '@/components/icons';

function HomeOutlineIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1v-10.5Z" />
    </svg>
  );
}

export function shouldShowMobileBottomNav(pathname: string): boolean {
  if (!pathname) return false;
  if (
    pathname.startsWith('/admin') ||
    pathname === '/checkout' ||
    pathname.startsWith('/orders') ||
    pathname.startsWith('/quote') ||
    pathname.startsWith('/products/')
  ) {
    return false;
  }
  return true;
}

export function MobileBottomNav() {
  const pathname = usePathname() || '/';
  const { totalItems, openDrawer } = useCart();

  if (!shouldShowMobileBottomNav(pathname)) {
    return null;
  }

  return (
    <nav
      aria-label="Mobile Quick Navigation"
      data-testid="mobile-bottom-nav"
      className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-brand-sand shadow-[0_-4px_16px_rgba(28,25,23,0.06)] safe-area-pb"
    >
      <div className="grid grid-cols-5 items-center max-w-md mx-auto">
        <Link
          href="/"
          prefetch={true}
          className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            pathname === '/' ? 'text-brand-maroon font-semibold' : 'text-stone-700'
          }`}
        >
          <HomeOutlineIcon className="w-5 h-5" />
          <span>Home</span>
        </Link>

        <Link
          href="/shop"
          prefetch={true}
          className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            pathname.startsWith('/shop') ? 'text-brand-maroon font-semibold' : 'text-stone-700'
          }`}
        >
          <LayersIcon className="w-5 h-5" />
          <span>Shop</span>
        </Link>

        <Link
          href="/corporate-gifting"
          prefetch={true}
          className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            pathname.startsWith('/corporate-gifting') ? 'text-brand-maroon font-semibold' : 'text-stone-700'
          }`}
        >
          <SparklesIcon className="w-5 h-5" />
          <span>Gifting</span>
        </Link>

        <button
          type="button"
          onClick={openDrawer}
          data-testid="mobile-nav-bag-btn"
          aria-label="Open shopping bag"
          className="relative min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-stone-700"
        >
          <ShoppingBagIcon className="w-5 h-5" />
          <span>Bag</span>
          {totalItems > 0 && (
            <span className="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-brand-maroon text-white text-[10px] font-bold flex items-center justify-center">
              {totalItems}
            </span>
          )}
        </button>

        <Link
          href="/account"
          prefetch={true}
          className={`min-h-[52px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            pathname.startsWith('/account') || pathname.startsWith('/login')
              ? 'text-brand-maroon font-semibold'
              : 'text-stone-700'
          }`}
        >
          <UserIcon className="w-5 h-5" />
          <span>Account</span>
        </Link>
      </div>
    </nav>
  );
}
