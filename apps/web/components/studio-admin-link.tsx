'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldCheckIcon, ChevronRightIcon } from './icons';

export function shouldHideStudioAdminLink(pathname: string | null): boolean {
  if (!pathname) return false;
  return (
    pathname === '/checkout' ||
    pathname.startsWith('/checkout/') ||
    pathname.startsWith('/orders') ||
    pathname.startsWith('/quote') ||
    pathname.startsWith('/admin')
  );
}

interface StudioAdminLinkProps {
  variant: 'desktop' | 'mobile' | 'account';
  onNavigate?: () => void;
}

export function StudioAdminLink({ variant, onNavigate }: StudioAdminLinkProps) {
  const pathname = usePathname();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    let active = true;
    if (shouldHideStudioAdminLink(pathname)) {
      setIsAdmin(false);
      return;
    }

    fetch('/api/admin/session-status', {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
    })
      .then((res) => (res.ok ? res.json() : { isAdmin: false }))
      .then((data: { isAdmin?: boolean }) => {
        if (active) {
          setIsAdmin(Boolean(data?.isAdmin));
        }
      })
      .catch(() => {
        if (active) setIsAdmin(false);
      });

    return () => {
      active = false;
    };
  }, [pathname]);

  if (shouldHideStudioAdminLink(pathname)) {
    return null;
  }

  if (!isAdmin) {
    if (variant === 'desktop') {
      return (
        <Link
          href="/admin/login"
          data-testid="storefront-studio-signin-link"
          aria-label="Studio Sign In"
          title="Studio Sign In"
          className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[44px] rounded-full text-stone-600 hover:text-brand-maroon hover:bg-brand-cream/80 text-xs font-medium transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-maroon"
        >
          <ShieldCheckIcon className="w-4 h-4 flex-shrink-0" />
          <span className="hidden xl:inline">Studio</span>
        </Link>
      );
    }

    if (variant === 'mobile') {
      return (
        <Link
          href="/admin/login"
          onClick={onNavigate}
          data-testid="mobile-drawer-studio-signin-link"
          className="flex items-center justify-between py-3 px-3 min-h-[44px] rounded border border-stone-200 bg-white/70 text-stone-700 hover:bg-brand-cream hover:text-brand-maroon font-medium text-sm transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <ShieldCheckIcon className="w-4 h-4 flex-shrink-0" />
            <span>Studio Sign In</span>
          </span>
          <ChevronRightIcon className="w-4 h-4 flex-shrink-0" />
        </Link>
      );
    }

    return null;
  }

  if (variant === 'desktop') {
    return (
      <Link
        href="/admin"
        data-testid="storefront-studio-admin-link"
        className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-full border border-brand-gold/60 bg-brand-cream/80 text-brand-maroon hover:bg-brand-maroon hover:text-white text-xs font-semibold transition-colors whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-maroon"
      >
        <ShieldCheckIcon className="w-4 h-4 flex-shrink-0" />
        <span>Studio Admin</span>
      </Link>
    );
  }

  if (variant === 'account') {
    return (
      <Link
        href="/admin"
        data-testid="account-studio-admin-link"
        className="inline-flex items-center justify-between gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-brand-gold/60 bg-brand-cream text-brand-maroon hover:bg-brand-maroon hover:text-white text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-maroon"
      >
        <span className="flex items-center gap-2">
          <ShieldCheckIcon className="w-4 h-4 flex-shrink-0" />
          <span>Studio Admin</span>
        </span>
        <ChevronRightIcon className="w-4 h-4 flex-shrink-0" />
      </Link>
    );
  }

  return (
    <Link
      href="/admin"
      onClick={onNavigate}
      data-testid="mobile-drawer-studio-admin-link"
      className="flex items-center justify-between py-3 px-3 min-h-[44px] rounded border border-brand-gold/50 bg-brand-cream text-brand-maroon hover:bg-brand-maroon hover:text-white font-semibold text-base transition-colors"
    >
      <span className="flex items-center gap-2.5">
        <ShieldCheckIcon className="w-4 h-4 flex-shrink-0" />
        <span>Studio Admin</span>
      </span>
      <ChevronRightIcon className="w-4 h-4 flex-shrink-0" />
    </Link>
  );
}
