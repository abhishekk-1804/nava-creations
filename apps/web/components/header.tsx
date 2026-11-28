'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCart } from '@/lib/cart-context';
import { buildWhatsAppLink } from '@/lib/config';
import {
  ShoppingBagIcon,
  SearchIcon,
  MenuIcon,
  CloseIcon,
  ChevronRightIcon,
  WhatsAppIcon,
  UserIcon,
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

  useEffect(() => {
    let active = true;
    fetch('/api/auth/session-status', { method: 'GET', cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : { authenticated: false }))
      .then((data: { authenticated?: boolean }) => {
        if (active) setIsCustomerSignedIn(Boolean(data?.authenticated));
      })
      .catch(() => {
        if (active) setIsCustomerSignedIn(false);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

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
        } z-40 bg-brand-ivory/95 backdrop-blur-md border-b border-brand-sand/80 shadow-sm transition-all print:hidden`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-20 gap-2 xl:gap-4">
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
                prefetch={true}
                className="inline-block group focus:outline-none cursor-pointer"
              >
                <span className="font-serif text-base sm:text-xl xl:text-2xl tracking-[0.08em] sm:tracking-[0.15em] font-medium text-brand-maroon block whitespace-nowrap group-hover:text-stone-800 transition-colors">
                  NAVA CREATIONS
                </span>
                <span className="text-[10px] tracking-[0.24em] sm:tracking-[0.3em] uppercase text-brand-darkGold font-medium block -mt-0.5 whitespace-nowrap">
                  Bengaluru &bull; Atelier
                </span>
              </Link>
            </div>

            {/* Desktop Navigation Links */}
            <nav className="hidden lg:flex items-center gap-3 xl:gap-4 min-w-0">
              {navLinks.map((link) => {
                const isActive = pathname === link.href;
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    prefetch={true}
                    className={`text-xs xl:text-[13px] tracking-wide transition-all py-1 whitespace-nowrap flex-shrink-0 ${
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
            <div className="flex items-center space-x-1 sm:space-x-2 flex-shrink-0">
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

              {/* Customer Account */}
              <Link
                href="/account"
                prefetch={true}
                data-testid="header-account-link"
                data-authenticated={isCustomerSignedIn ? 'true' : 'false'}
                className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-stone-700 hover:text-brand-maroon hover:bg-brand-cream/80 transition-colors focus:outline-none"
                aria-label="My Account"
                title={isCustomerSignedIn ? 'My Account (Signed in)' : 'My Account / Sign in'}
              >
                <UserIcon className="w-5 h-5" />
                {isCustomerSignedIn && (
                  <span
                    aria-hidden="true"
                    data-testid="header-account-active-dot"
                    className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-600 ring-2 ring-brand-ivory"
                  />
                )}
              </Link>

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
                  prefetch={true}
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
                  prefetch={true}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between py-3 px-3 rounded bg-brand-cream/50 hover:bg-brand-cream text-brand-maroon font-medium text-base transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <UserIcon className="w-4 h-4 text-brand-maroon" />
                    <span>{isCustomerSignedIn ? 'My Account' : 'My Account / Login'}</span>
                  </span>
                  <ChevronRightIcon className="w-4 h-4 text-brand-maroon" />
                </Link>
                <StudioAdminLink
                  variant="mobile"
                  onNavigate={() => setMobileMenuOpen(false)}
                />
                {navLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    prefetch={true}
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
                  prefetch={true}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm text-stone-700 hover:text-brand-maroon py-1.5"
                >
                  &bull; Bridal Edit 2026
                </Link>
                <Link
                  href="/collections/kundan-artistry"
                  prefetch={true}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm text-stone-700 hover:text-brand-maroon py-1.5"
                >
                  &bull; Kundan Artistry
                </Link>
                <Link
                  href="/collections/bestsellers"
                  prefetch={true}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm text-stone-700 hover:text-brand-maroon py-1.5"
                >
                  &bull; Bengaluru Bestsellers
                </Link>
                <Link
                  href="/collections/festive-return-gifts"
                  prefetch={true}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm text-stone-700 hover:text-brand-maroon py-2 min-h-[44px]"
                >
                  &bull; Festive Return Gifts
                </Link>
                <Link
                  href="/corporate-gifting"
                  prefetch={true}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block text-sm font-semibold text-brand-maroon hover:underline py-2 min-h-[44px]"
                >
                  &bull; Corporate &amp; Event Gifting
                </Link>
              </div>
            </div>

            <div className="pt-6 border-t border-brand-sand space-y-3">
              <a
                href={buildWhatsAppLink('Hello NAVA Creations Bengaluru, I would like to enquire about your handcrafted accessories')}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-emerald-700 text-white rounded-xl text-sm font-semibold hover:bg-emerald-800 transition-colors shadow-sm"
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
