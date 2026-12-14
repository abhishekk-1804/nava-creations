'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCart } from '@/lib/cart-context';
import { buildWhatsAppLink } from '@/lib/config';
import { readGuestWishlist, WISHLIST_UPDATED_EVENT } from '@/lib/wishlist-client';
import {
  ShoppingBagIcon,
  SearchIcon,
  MenuIcon,
  CloseIcon,
  ChevronRightIcon,
  ChevronDownIcon,
  WhatsAppIcon,
  UserIcon,
  HeartIcon,
} from './icons';
import { StudioAdminLink } from './studio-admin-link';

export function Header() {
  const pathname = usePathname();
  const isContactPage = pathname === '/contact';
  const router = useRouter();
  const { totalItems, openDrawer } = useCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCustomerSignedIn, setIsCustomerSignedIn] = useState(false);
  const [customerFirstName, setCustomerFirstName] = useState<string | null>(null);
  const [wishlistCount, setWishlistCount] = useState<number>(0);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [studioWhatsappNumber, setStudioWhatsappNumber] = useState<string | undefined>(undefined);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const refreshHeaderState = React.useCallback(async () => {
    try {
      const res = await fetch('/api/auth/session-status', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const data: {
        authenticated?: boolean;
        user?: { firstName?: string | null; name?: string | null } | null;
        wishlistCount?: number;
      } = res.ok ? await res.json() : { authenticated: false };

      const signedIn = Boolean(data?.authenticated);
      setIsCustomerSignedIn(signedIn);
      const first =
        data?.user?.firstName ||
        (data?.user?.name ? String(data.user.name).trim().split(/\s+/)[0] : null);
      setCustomerFirstName(first || null);
      if (signedIn) {
        setWishlistCount(typeof data.wishlistCount === 'number' ? data.wishlistCount : 0);
      } else {
        setWishlistCount(readGuestWishlist().length);
      }
    } catch {
      setIsCustomerSignedIn(false);
      setCustomerFirstName(null);
      setWishlistCount(readGuestWishlist().length);
    }
  }, []);

  useEffect(() => {
    refreshHeaderState();
    setAccountMenuOpen(false);
  }, [pathname, refreshHeaderState]);

  useEffect(() => {
    const onWishlistUpdated = () => {
      refreshHeaderState();
    };
    window.addEventListener(WISHLIST_UPDATED_EVENT, onWishlistUpdated);
    return () => window.removeEventListener(WISHLIST_UPDATED_EVENT, onWishlistUpdated);
  }, [refreshHeaderState]);

  useEffect(() => {
    fetch('/api/settings', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.settings?.whatsappDisplay) {
          setStudioWhatsappNumber(data.settings.whatsappDisplay);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountMenuOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, [accountMenuOpen]);

  const navLinks = [
    { label: 'Shop All', href: '/shop' },
    { label: 'Handmade Bangles', href: '/shop?category=handmade-bangles' },
    { label: 'Bridal Sets', href: '/collections/bridal-edit-2026' },
    { label: 'Kundan Artistry', href: '/collections/kundan-artistry' },
    { label: 'Track Order', href: '/track' },
    { label: 'Return Gifts', href: '/shop?category=return-gifts' },
    { label: 'Contact & Studio', href: '/contact' },
  ];

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      router.push(`/shop?search=${encodeURIComponent(searchQuery.trim())}`);
      setSearchOpen(false);
    }
  };

  return (
    <>
      <header
        className={`${
          isContactPage ? 'relative' : 'sticky top-0'
        } z-40 bg-brand-ivory border-b border-brand-sand/80 shadow-sm transition-colors print:hidden`}
      >
        <div className="max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-20 gap-2 flex-nowrap">
            {/* Mobile menu trigger */}
            <div className="flex items-center lg:hidden flex-shrink-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-stone-700 hover:text-brand-maroon hover:bg-brand-cream/80 focus:outline-none transition-colors"
                aria-label="Open mobile menu"
              >
                <MenuIcon className="w-6 h-6" />
              </button>
            </div>

            {/* Brand Logo / Wordmark */}
            <div className="min-w-0 flex-1 lg:flex-none text-center lg:text-left lg:flex-shrink-0">
              <Link
                href="/"
                className="inline-block group focus:outline-none cursor-pointer"
              >
                <span className="font-serif text-[15px] sm:text-lg xl:text-xl tracking-[0.06em] sm:tracking-[0.12em] font-medium text-brand-maroon block whitespace-nowrap group-hover:text-stone-800 transition-colors">
                  NAVA CREATIONS
                </span>
                <span className="text-[10px] tracking-[0.22em] sm:tracking-[0.26em] uppercase text-brand-darkGold font-medium block -mt-0.5 whitespace-nowrap">
                  Bengaluru &bull; Atelier
                </span>
              </Link>
            </div>

            {/* Desktop Navigation Links */}
            <nav data-testid="desktop-primary-nav" className="hidden lg:flex items-center gap-2 xl:gap-3 min-w-0 flex-shrink">
              {navLinks.map((link) => {
                const isActive = pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    className={`text-xs tracking-normal transition-colors py-1 whitespace-nowrap flex-shrink-0 ${
                      isActive
                        ? 'text-brand-maroon font-semibold border-b-2 border-brand-gold'
                        : 'text-stone-700 hover:text-brand-maroon font-normal'
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>

            {/* Right Action Icons */}
            <div data-testid="header-actions-bar" className="flex items-center gap-0.5 sm:gap-1 flex-shrink-0">
              {/* Search Toggle (hidden on /contact to avoid sticky/floating search distraction) */}
              {!isContactPage && (
                <button
                  type="button"
                  onClick={() => setSearchOpen(!searchOpen)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-stone-700 hover:text-brand-maroon hover:bg-brand-cream/80 transition-colors focus:outline-none"
                  aria-label="Search accessories"
                  title="Search accessories"
                >
                  <SearchIcon className="w-5 h-5" />
                </button>
              )}

              {/* Wishlist Shortcut & Live Counter */}
              <Link
                href="/account/wishlist"
                prefetch={false}
                data-testid="header-wishlist-link"
                className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-stone-700 hover:text-brand-maroon hover:bg-brand-cream/80 transition-colors focus:outline-none"
                aria-label="Saved Wishlist"
                title="Saved Wishlist"
              >
                <HeartIcon className="w-5 h-5" />
                {wishlistCount > 0 && (
                  <span
                    data-testid="header-wishlist-count"
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1 right-0 inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-bold leading-none text-white transform translate-x-1/4 -translate-y-1/4 bg-brand-maroon rounded-full"
                  >
                    {wishlistCount}
                  </span>
                )}
              </Link>

              {/* Customer Account + Signed-in Portal Menu */}
              <div className="relative flex items-center" ref={accountMenuRef}>
                <Link
                  href="/account"
                  prefetch={false}
                  data-testid="header-account-link"
                  data-authenticated={isCustomerSignedIn ? 'true' : 'false'}
                  className="relative min-w-[44px] min-h-[44px] px-1.5 flex items-center justify-center gap-1.5 rounded-full text-stone-700 hover:text-brand-maroon hover:bg-brand-cream/80 transition-colors focus:outline-none"
                  aria-label={
                    isCustomerSignedIn
                      ? `My Account${customerFirstName ? ` (${customerFirstName})` : ''}`
                      : 'My Account'
                  }
                  title={isCustomerSignedIn ? 'My Account (Signed in)' : 'My Account / Sign in'}
                >
                  <UserIcon className="w-5 h-5 flex-shrink-0" />
                  {isCustomerSignedIn && customerFirstName && (
                    <span
                      data-testid="header-account-first-name"
                      className="hidden xl:inline text-[12px] font-medium text-stone-800 max-w-[68px] truncate"
                    >
                      {customerFirstName}
                    </span>
                  )}
                  {isCustomerSignedIn && (
                    <span
                      aria-hidden="true"
                      data-testid="header-account-active-dot"
                      className="absolute top-2 right-1.5 w-2 h-2 rounded-full bg-emerald-600 ring-2 ring-brand-ivory"
                    />
                  )}
                </Link>

                {isCustomerSignedIn && (
                  <button
                    type="button"
                    onClick={() => setAccountMenuOpen((o) => !o)}
                    aria-expanded={accountMenuOpen}
                    aria-label="Toggle account shortcuts menu"
                    data-testid="header-account-menu-trigger"
                    className="hidden md:flex min-w-[32px] min-h-[44px] items-center justify-center rounded-full text-stone-600 hover:text-brand-maroon hover:bg-brand-cream/80 transition-colors"
                  >
                    <ChevronDownIcon className="w-3.5 h-3.5" />
                  </button>
                )}

                {accountMenuOpen && isCustomerSignedIn && (
                  <div
                    data-testid="header-account-dropdown"
                    className="absolute right-0 top-full mt-2 w-56 bg-white rounded-xl border border-brand-sand shadow-lg py-2 z-50"
                  >
                    <div className="px-4 py-2 border-b border-stone-100">
                      <p className="text-[11px] uppercase tracking-wider text-stone-500 font-medium">
                        Patron Portal
                      </p>
                      <p className="text-[13px] font-semibold text-stone-900 truncate">
                        {customerFirstName || 'My Account'}
                      </p>
                    </div>
                    {[
                      { href: '/account', label: 'Overview' },
                      { href: '/account/orders', label: 'My Orders' },
                      { href: '/account/size-profiles', label: 'Saved Bangle Sizes' },
                      { href: '/account/wishlist', label: `Wishlist (${wishlistCount})` },
                      { href: '/account/addresses', label: 'Addresses' },
                      { href: '/account/enquiries', label: 'Bridal & Bulk Enquiries' },
                      { href: '/account/rewards', label: 'Wallet & Referrals' },
                      { href: '/account/profile', label: 'Profile & Security' },
                    ].map((item) => (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setAccountMenuOpen(false)}
                        className="block px-4 py-2 text-[13px] text-stone-700 hover:bg-brand-cream/60 hover:text-brand-maroon transition-colors"
                      >
                        {item.label}
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              {/* Studio Admin Link (Hydrated only for signed-in Admin sessions) */}
              <StudioAdminLink variant="desktop" />

              {/* Shopping Bag Trigger */}
              <div className="relative">
                <button
                  type="button"
                  onClick={openDrawer}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-stone-800 hover:text-brand-maroon hover:bg-brand-cream/80 transition-colors focus:outline-none"
                  aria-label="View shopping cart"
                  title="View shopping cart"
                >
                  <ShoppingBagIcon className="w-6 h-6" />
                </button>
                {totalItems > 0 && (
                  <span
                    data-testid="header-bag-count"
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1 right-0 inline-flex items-center justify-center px-1.5 py-0.5 text-[10px] font-bold leading-none text-white transform translate-x-1/4 -translate-y-1/4 bg-brand-maroon rounded-full"
                  >
                    {totalItems}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Quick Search Dropdown */}
          {searchOpen && !isContactPage && (
            <div className="py-4 border-t border-brand-sand animate-fadeIn">
              <form onSubmit={handleSearchSubmit} className="max-w-2xl mx-auto flex items-center gap-2">
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search bangles, bridal sets, Kundan kadas..."
                  aria-label="Search bangles, bridal sets, and accessories"
                  className="flex-1 px-4 py-2 text-sm border border-stone-300 rounded focus:border-brand-maroon focus:outline-none bg-stone-50"
                  autoFocus
                />
                <button
                  type="submit"
                  className="px-5 py-2 text-sm bg-brand-maroon text-white rounded hover:bg-brand-deepMaroon transition-colors font-medium"
                >
                  Search
                </button>
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="p-2 text-stone-500 hover:text-stone-800"
                >
                  <CloseIcon className="w-5 h-5" />
                </button>
              </form>
            </div>
          )}
        </div>
      </header>

      {/* Mobile Menu Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-sm transition-opacity"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 max-w-xs w-full bg-brand-ivory shadow-xl z-50 flex flex-col justify-between p-6 overflow-y-auto">
            <div>
              <div className="flex items-center justify-between pb-6 border-b border-brand-sand">
                <Link
                  href="/"
                  onClick={() => setMobileMenuOpen(false)}
                  className="block focus:outline-none cursor-pointer"
                >
                  <span className="font-serif text-xl tracking-[0.18em] font-semibold text-brand-maroon block">
                    NAVA CREATIONS
                  </span>
                  <span className="text-[9px] tracking-widest uppercase text-brand-darkGold block">
                    Bengaluru Atelier
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 text-stone-500 hover:text-stone-800"
                >
                  <CloseIcon className="w-6 h-6" />
                </button>
              </div>

              <nav className="mt-6 space-y-2">
                <Link
                  href="/account"
                  prefetch={false}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between py-3 px-3 rounded bg-brand-cream/50 hover:bg-brand-cream text-brand-maroon font-medium text-base transition-colors min-h-[44px]"
                >
                  <span className="flex items-center gap-2.5">
                    <UserIcon className="w-4 h-4 text-brand-maroon" />
                    <span>
                      {isCustomerSignedIn
                        ? `My Account${customerFirstName ? ` (${customerFirstName})` : ''}`
                        : 'My Account / Login'}
                    </span>
                  </span>
                  <ChevronRightIcon className="w-4 h-4 text-brand-maroon" />
                </Link>
                <Link
                  href="/account/wishlist"
                  prefetch={false}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between py-3 px-3 rounded hover:bg-brand-cream text-stone-800 hover:text-brand-maroon text-base font-medium transition-colors min-h-[44px]"
                >
                  <span className="flex items-center gap-2.5">
                    <HeartIcon className="w-4 h-4 text-brand-maroon" />
                    <span>Saved Wishlist ({wishlistCount})</span>
                  </span>
                  <ChevronRightIcon className="w-4 h-4 text-stone-400" />
                </Link>
                {isCustomerSignedIn && (
                  <Link
                    href="/account/size-profiles"
                    prefetch={false}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center justify-between py-3 px-3 rounded hover:bg-brand-cream text-stone-800 hover:text-brand-maroon text-base font-medium transition-colors min-h-[44px]"
                  >
                    <span>Saved Bangle Sizes</span>
                    <ChevronRightIcon className="w-4 h-4 text-stone-400" />
                  </Link>
                )}
                <StudioAdminLink
                  variant="mobile"
                  onNavigate={() => setMobileMenuOpen(false)}
                />
                {navLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center justify-between py-3 px-3 rounded hover:bg-brand-cream text-stone-800 hover:text-brand-maroon text-base font-medium transition-colors"
                  >
                    <span>{link.label}</span>
                    <ChevronRightIcon className="w-4 h-4 text-stone-400" />
                  </Link>
                ))}
              </nav>

              <div className="mt-8 pt-6 border-t border-brand-sand space-y-3">
                <span className="text-xs uppercase tracking-wider text-stone-500 block">
                  Curated Collections
                </span>
                <Link
                  href="/collections/bridal-edit-2026"
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm text-stone-700 hover:text-brand-maroon py-1.5"
                >
                  &bull; Bridal Edit 2026
                </Link>
                <Link
                  href="/collections/kundan-artistry"
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm text-stone-700 hover:text-brand-maroon py-1.5"
                >
                  &bull; Kundan Artistry
                </Link>
                <Link
                  href="/collections/bestsellers"
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm text-stone-700 hover:text-brand-maroon py-1.5"
                >
                  &bull; Bengaluru Bestsellers
                </Link>
                <Link
                  href="/collections/festive-return-gifts"
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm text-stone-700 hover:text-brand-maroon py-2 min-h-[44px]"
                >
                  &bull; Festive Return Gifts
                </Link>
                <Link
                  href="/corporate-gifting"
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm font-semibold text-brand-maroon hover:underline py-2 min-h-[44px]"
                >
                  &bull; Corporate &amp; Event Gifting
                </Link>
              </div>
            </div>

            <div className="pt-6 border-t border-brand-sand space-y-3">
              <a
                href={buildWhatsAppLink(
                  'Hello NAVA Creations Bengaluru, I would like to enquire about your handcrafted accessories',
                  studioWhatsappNumber
                )}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full min-h-[44px] flex items-center justify-center gap-2 py-3 px-4 bg-emerald-700 text-white rounded-xl text-sm font-semibold hover:bg-emerald-800 transition-colors shadow-sm"
              >
                <WhatsAppIcon className="w-4 h-4" />
                <span>WhatsApp Bridal Concierge</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
