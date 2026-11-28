'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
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
import { humanizeRole } from '@/lib/human-labels';

interface NavGroup {
  id: string;
  title: string;
  items: {
    label: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeKey?: 'ordersToPack' | 'paymentsWaiting' | 'newEnquiries';
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'sell',
    title: 'Sell',
    items: [
      { label: 'Overview', href: '/admin', icon: ShieldCheckIcon },
      { label: 'Orders Queue', href: '/admin/orders', icon: ShoppingBagIcon, badgeKey: 'ordersToPack' },
      { label: 'Payment Review', href: '/admin/payments', icon: ShieldCheckIcon, badgeKey: 'paymentsWaiting' },
      { label: 'Enquiries', href: '/admin/enquiries', icon: TagIcon, badgeKey: 'newEnquiries' },
    ],
  },
  {
    id: 'catalogue',
    title: 'Catalogue',
    items: [
      { label: 'Products', href: '/admin/products', icon: PackageIcon },
      { label: 'Add Product', href: '/admin/products/new', icon: PlusIcon },
      { label: 'Categories', href: '/admin/categories', icon: LayersIcon },
      { label: 'Collections', href: '/admin/collections', icon: TagIcon },
      { label: 'Inventory Stock', href: '/admin/inventory', icon: RefreshCwIcon },
    ],
  },
  {
    id: 'marketing',
    title: 'Marketing',
    items: [
      { label: 'Promotions', href: '/admin/promotions', icon: TagIcon },
      { label: 'Reviews Queue', href: '/admin/reviews', icon: ShieldCheckIcon },
      { label: 'Content & Appearance', href: '/admin/content', icon: LayersIcon },
    ],
  },
  {
    id: 'safety',
    title: 'Settings & Safety',
    items: [
      { label: 'Studio Settings', href: '/admin/settings', icon: RefreshCwIcon },
      { label: 'Staff & Roles', href: '/admin/staff', icon: ShieldCheckIcon },
      { label: 'Security & 2FA', href: '/admin/security', icon: ShieldCheckIcon },
      { label: 'Audit Logs', href: '/admin/audit', icon: ExternalLinkIcon },
      { label: 'System Health', href: '/admin/system', icon: ExternalLinkIcon },
      { label: 'Go-Live Readiness', href: '/admin/readiness', icon: ShieldCheckIcon },
      { label: 'Danger Zone', href: '/admin/danger-zone', icon: ExternalLinkIcon },
    ],
  },
];

export function AdminShell({
  children,
  adminRole,
}: {
  children: React.ReactNode;
  adminRole?: string;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [counts, setCounts] = useState<{
    ordersToPack: number;
    paymentsWaiting: number;
    newEnquiries: number;
  }>({ ordersToPack: 0, paymentsWaiting: 0, newEnquiries: 0 });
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
          if (data.counts) {
            setCounts({
              ordersToPack: Number(data.counts.ordersToPack) || 0,
              paymentsWaiting: Number(data.counts.paymentsWaiting) || 0,
              newEnquiries: Number(data.counts.newEnquiries) || 0,
            });
          }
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

  if (pathname === '/admin/login') {
    return <>{children}</>;
  }

  const allNavItems = NAV_GROUPS.flatMap((g) => g.items);
  const currentSectionLabel =
    allNavItems.find((item) => item.href === pathname)?.label ||
    allNavItems.find((item) => item.href !== '/admin' && pathname?.startsWith(item.href))?.label ||
    'Studio Overview';

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = globalQuery.trim();
    if (!q) return;
    if (/^NAV-/i.test(q) || /^\d{10}$/.test(q.replace(/\D/g, ''))) {
      router.push(`/admin/orders?q=${encodeURIComponent(q)}`);
    } else if (/^ENQ-/i.test(q)) {
      router.push(`/admin/enquiries?q=${encodeURIComponent(q)}`);
    } else {
      router.push(`/admin/products?q=${encodeURIComponent(q)}`);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/auth', { method: 'DELETE' });
    } catch (_e) {
      // Ignore network errors on logout
    }
    window.location.href = '/admin/login';
  };

  return (
    <div className="min-h-screen bg-stone-100 flex flex-col md:flex-row overflow-x-hidden text-[13px]">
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
            <span className="text-[11px] uppercase tracking-widest text-brand-lightGold block leading-none">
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
          Payments {counts.paymentsWaiting > 0 ? `(${counts.paymentsWaiting})` : ''}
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

      {/* Sidebar Navigation */}
      <aside
        id="admin-sidebar-nav"
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-stone-900 text-stone-100 flex-shrink-0 flex flex-col justify-between border-r border-stone-800 transition-transform duration-200 overflow-y-auto md:static md:translate-x-0 md:z-auto ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="p-5 border-b border-stone-800 flex items-center justify-between gap-2">
            <Link href="/admin" className="block">
              <span className="font-serif text-xl tracking-[0.2em] font-semibold text-white block">
                NAVA
              </span>
              <span className="text-[11px] tracking-widest uppercase text-brand-lightGold block">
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
                    <span className="text-[13px] font-semibold">Alerts ({unreadAlerts} unread)</span>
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
                      className="text-xs text-brand-maroon font-semibold hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto space-y-2 text-[13px]">
                    {notifications.length === 0 ? (
                      <p className="text-stone-600 py-2">No notifications yet.</p>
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
                          <div className="text-xs text-stone-700 line-clamp-2">{n.message}</div>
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
              className="md:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-stone-200 hover:text-white hover:bg-stone-800"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          {/* Grouped Navigation Links */}
          <nav className="p-3 space-y-4">
            {NAV_GROUPS.map((group) => (
              <div key={group.id} data-testid={`admin-nav-group-${group.id}`} className="space-y-1">
                <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                  {group.title}
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href;
                  const badgeVal = item.badgeKey ? counts[item.badgeKey] : 0;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors min-h-[40px] ${
                        isActive
                          ? 'bg-brand-maroon text-white shadow'
                          : 'text-stone-200 hover:text-white hover:bg-stone-800'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 flex-shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {badgeVal > 0 && (
                        <span
                          data-testid={`nav-badge-${item.badgeKey}`}
                          className="px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-amber-500 text-stone-950 leading-none"
                        >
                          {badgeVal}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-stone-800 space-y-2">
          <Link
            href="/"
            data-testid="admin-back-to-store-link"
            className="flex items-center justify-between px-3 py-2 min-h-[44px] rounded text-[13px] text-stone-200 hover:text-white hover:bg-stone-800 transition-colors"
          >
            <span>Back to store</span>
            <ExternalLinkIcon className="w-4 h-4" />
          </Link>

          <button
            type="button"
            onClick={handleLogout}
            data-testid="admin-sign-out-btn"
            title="Sign out"
            className="w-full flex items-center gap-2 px-3 py-2 min-h-[44px] rounded text-[13px] text-red-300 hover:text-red-200 hover:bg-red-950/40 transition-colors"
          >
            <LogOutIcon className="w-4 h-4" />
            <span>End Session</span>
          </button>
        </div>
      </aside>

      {/* Main Administrative Content Canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="hidden md:flex h-16 bg-white border-b border-stone-200 px-6 items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-[13px] text-stone-700">
            <span className="font-semibold text-stone-900">Bengaluru Studio</span>
            <span aria-hidden="true">&bull;</span>
            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-semibold text-xs">
              Active Session
            </span>
          </div>

          <form onSubmit={handleGlobalSearch} className="flex-1 max-w-md">
            <input
              type="search"
              data-testid="admin-global-search"
              aria-label="Global admin search"
              value={globalQuery}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Jump to Order (NAV-...), Enquiry (ENQ-...), Phone, or Product..."
              className="w-full px-3.5 py-2 text-[13px] bg-stone-50 border border-stone-300 rounded-lg text-stone-900 placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-brand-maroon/30"
            />
          </form>

          <div className="flex items-center gap-4 text-[13px]">
            <span data-testid="admin-topbar-role" className="text-stone-700 hidden lg:inline-block">Role: {humanizeRole(adminRole)}</span>
            <Link
              href="/"
              className="px-3 py-1.5 border border-stone-300 rounded text-stone-800 hover:bg-stone-50 font-medium"
            >
              Customer Storefront &rarr;
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 md:p-8 overflow-y-auto min-w-0 text-[13px]">{children}</main>
      </div>
    </div>
  );
}
