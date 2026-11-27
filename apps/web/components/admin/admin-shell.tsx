'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  PackageIcon,
  LayersIcon,
  TagIcon,
  RefreshCwIcon,
  ShoppingBagIcon,
  ShieldCheckIcon,
  LogOutIcon,
  ExternalLinkIcon,
  PlusIcon,
} from '@/components/admin-icons';

export function AdminShell({
  children,
  adminRole,
}: {
  children: React.ReactNode;
  adminRole?: string;
}) {
  const pathname = usePathname();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [notifications, setNotifications] = useState<
    { id: string; title: string; message: string; linkUrl: string | null; isRead: boolean; createdAt: string }[]
  >([]);

  useEffect(() => {
    if (pathname === '/admin/login') return;
    let active = true;
    const loadAlerts = async () => {
      try {
        const res = await fetch('/api/admin/notifications', { cache: 'no-store' });
        if (!res.ok || !active) return;
        const data = await res.json();
        if (active) {
          setUnreadAlerts(Number(data.unreadCount) || 0);
          setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
        }
      } catch {
        // Ignore network errors on background poll
      }
    };
    loadAlerts();
    const timer = setInterval(loadAlerts, 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [pathname]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  // If on login page, render clean full-screen layout
  if (pathname === '/admin/login') {
    return <>{children}</>;
  }

  const navItems = [
    { label: 'Overview', href: '/admin', icon: ShieldCheckIcon },
    { label: 'Payment Review', href: '/admin/payments', icon: ShieldCheckIcon },
    { label: 'Products', href: '/admin/products', icon: PackageIcon },
    { label: 'Add Product', href: '/admin/products/new', icon: PlusIcon },
    { label: 'Categories', href: '/admin/categories', icon: LayersIcon },
    { label: 'Collections', href: '/admin/collections', icon: TagIcon },
    { label: 'Inventory Stock', href: '/admin/inventory', icon: RefreshCwIcon },
    { label: 'Orders Queue', href: '/admin/orders', icon: ShoppingBagIcon },
    { label: 'Reviews Queue', href: '/admin/reviews', icon: ShieldCheckIcon },
    { label: 'Promotions', href: '/admin/promotions', icon: TagIcon },
    { label: 'Enquiries', href: '/admin/enquiries', icon: TagIcon },
    { label: 'Content & Appearance', href: '/admin/content', icon: LayersIcon },
    { label: 'Studio Settings', href: '/admin/settings', icon: RefreshCwIcon },
    { label: 'Staff & Roles', href: '/admin/staff', icon: ShieldCheckIcon },
    { label: 'Security & 2FA', href: '/admin/security', icon: ShieldCheckIcon },
    { label: 'Danger Zone', href: '/admin/danger-zone', icon: ExternalLinkIcon },
    { label: 'Audit Logs', href: '/admin/audit', icon: ExternalLinkIcon },
    { label: 'System Health', href: '/admin/system', icon: ExternalLinkIcon },
  ];

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/auth', { method: 'DELETE' });
    } catch (_e) {
      // Ignore network errors on logout
    }
    window.location.href = '/admin/login';
  };

  const currentSectionLabel =
    navItems.find((item) => item.href === pathname)?.label ||
    navItems.find((item) => item.href !== '/admin' && pathname?.startsWith(item.href))?.label ||
    'Studio Overview';

  return (
    <div className="min-h-screen bg-stone-100 flex flex-col md:flex-row overflow-x-hidden">
      {/* Mobile Compact Header */}
      <div className="md:hidden sticky top-0 z-30 h-14 bg-stone-900 text-white px-3 flex items-center justify-between border-b border-stone-800 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open admin menu"
            aria-expanded={mobileNavOpen}
            aria-controls="admin-sidebar-nav"
            data-testid="admin-mobile-menu-btn"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-stone-200 hover:bg-stone-800 focus:outline-none focus:ring-2 focus:ring-brand-gold"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <div className="min-w-0">
            <span className="text-[10px] uppercase tracking-widest text-brand-lightGold block leading-none">
              NAVA Admin
            </span>
            <span className="text-sm font-semibold text-white truncate block" data-testid="admin-mobile-section-title">
              {currentSectionLabel}
            </span>
          </div>
        </div>

        <Link
          href="/admin/payments"
          data-testid="admin-mobile-payments-link"
          className="min-h-[44px] px-3 inline-flex items-center rounded-lg bg-brand-maroon hover:bg-brand-deepMaroon text-white text-xs font-semibold flex-shrink-0"
        >
          Payments
        </Link>
      </div>

      {/* Mobile Slide-Out Backdrop */}
      {mobileNavOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-stone-950/60 backdrop-blur-xs"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Navigation (Slide-out drawer on mobile, static sidebar on desktop) */}
      <aside
        id="admin-sidebar-nav"
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-stone-900 text-stone-200 flex-shrink-0 flex flex-col justify-between border-r border-stone-800 transition-transform duration-200 overflow-y-auto md:static md:translate-x-0 md:z-auto ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          {/* Admin Header */}
          <div className="p-5 sm:p-6 border-b border-stone-800 flex items-center justify-between gap-2">
            <Link href="/admin" className="block">
              <span className="font-serif text-xl tracking-[0.2em] font-semibold text-white block">
                NAVA
              </span>
              <span className="text-[10px] tracking-widest uppercase text-brand-lightGold block">
                Studio Administration
              </span>
            </Link>
            <div className="relative">
              <button
                type="button"
                data-testid="admin-notification-bell"
                onClick={() => setAlertsOpen((v) => !v)}
                aria-label="Owner notifications"
                className="relative min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-stone-200 hover:bg-stone-800"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                {unreadAlerts > 0 && (
                  <span
                    data-testid="admin-notification-badge"
                    className="absolute top-1.5 right-1.5 px-1.5 py-0.5 text-[10px] font-bold bg-red-600 text-white rounded-full leading-none"
                  >
                    {unreadAlerts}
                  </span>
                )}
              </button>
              {alertsOpen && (
                <div
                  data-testid="admin-notification-dropdown"
                  className="absolute left-0 mt-2 w-72 bg-white text-stone-900 rounded-xl shadow-xl border border-stone-200 z-50 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between border-b border-stone-100 pb-2">
                    <span className="text-xs font-semibold">Alerts ({unreadAlerts} unread)</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await fetch('/api/admin/notifications', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ action: 'mark_all_read' }),
                        });
                        setUnreadAlerts(0);
                        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
                      }}
                      className="text-[11px] text-brand-maroon font-semibold hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-2 text-xs">
                    {notifications.length === 0 ? (
                      <p className="text-stone-500 py-2">No notifications yet.</p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <Link
                          key={n.id}
                          href={n.linkUrl || '/admin'}
                          onClick={() => setAlertsOpen(false)}
                          className={`block p-2 rounded border ${
                            n.isRead ? 'bg-stone-50 border-stone-100' : 'bg-amber-50 border-amber-200'
                          }`}
                        >
                          <div className="font-semibold text-stone-900">{n.title}</div>
                          <div className="text-[11px] text-stone-600 line-clamp-2">{n.message}</div>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close admin menu"
              data-testid="admin-mobile-menu-close"
              className="md:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-stone-300 hover:text-white hover:bg-stone-800"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Navigation Links */}
          <nav className="p-4 space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={true}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-brand-maroon text-white shadow'
                      : 'text-stone-400 hover:text-white hover:bg-stone-800'
                  }`}
                >
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-stone-800 space-y-2">
          <Link
            href="/"
            data-testid="admin-back-to-store-link"
            className="flex items-center justify-between px-3 py-2 min-h-[44px] rounded text-xs text-stone-300 hover:text-white hover:bg-stone-800 transition-colors"
          >
            <span>Back to store</span>
            <ExternalLinkIcon className="w-3.5 h-3.5" />
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            data-testid="admin-sign-out-btn"
            title="Sign out"
            className="w-full flex items-center gap-2 px-3 py-2 min-h-[44px] rounded text-xs text-red-400 hover:text-red-300 hover:bg-red-950/40 transition-colors"
          >
            <LogOutIcon className="w-3.5 h-3.5" />
            <span>End Session</span>
          </button>
        </div>
      </aside>

      {/* Main Administrative Content Canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="hidden md:flex h-16 bg-white border-b border-stone-200 px-6 items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-stone-500">
            <span className="font-medium text-stone-800">Bengaluru Studio</span>
            <span>&bull;</span>
            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[10px]">
              Active Session
            </span>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <span className="text-stone-500 hidden sm:inline-block">Role: {adminRole || 'ADMIN'}</span>
            <Link
              href="/"
              className="px-3 py-1.5 border border-stone-300 rounded text-stone-700 hover:bg-stone-50 font-medium"
            >
              Customer Storefront &rarr;
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 md:p-8 overflow-y-auto min-w-0">{children}</main>
      </div>
    </div>
  );
}
