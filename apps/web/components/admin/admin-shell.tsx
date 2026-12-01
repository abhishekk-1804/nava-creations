'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { formatIndianDate, formatIndianDateTime } from '@/lib/format-utils';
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
      { label: 'Customers', href: '/admin/customers', icon: ShieldCheckIcon },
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
  const [alertsHasMore, setAlertsHasMore] = useState(false);
  const [loadingMoreAlerts, setLoadingMoreAlerts] = useState(false);
  const [globalQuery, setGlobalQuery] = useState('');
  const [counts, setCounts] = useState<{
    ordersToPack: number;
    paymentsWaiting: number;
    newEnquiries: number;
  }>({ ordersToPack: 0, paymentsWaiting: 0, newEnquiries: 0 });
  const [notifications, setNotifications] = useState<
    {
      id: string;
      eventType?: string;
      eventKey?: string | null;
      occurrenceCount?: number;
      title: string;
      message: string;
      severity?: string;
      linkUrl: string | null;
      isRead: boolean;
      createdAt: string;
    }[]
  >([]);

  const bellButtonRef = useRef<HTMLButtonElement | null>(null);
  const bellContainerRef = useRef<HTMLDivElement | null>(null);
  const bellPanelRef = useRef<HTMLDivElement | null>(null);
  const wasAlertsOpenRef = useRef(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const [searchResults, setSearchResults] = useState<{
    orders: Array<{ id: string; label: string; sublabel: string; href: string }>;
    enquiries: Array<{ id: string; label: string; sublabel: string; href: string }>;
    customers: Array<{ id: string; label: string; sublabel: string; href: string }>;
    products: Array<{ id: string; label: string; sublabel: string; href: string }>;
  }>({ orders: [], enquiries: [], customers: [], products: [] });
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [activeSearchIndex, setActiveSearchIndex] = useState(-1);

  const loadAlerts = useCallback(async (offset = 0, append = false) => {
    try {
      const res = await fetch(`/api/admin/notifications?limit=15&offset=${offset}`, {
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = await res.json();
      setUnreadAlerts(Number(data.unreadCount) || 0);
      setAlertsHasMore(Boolean(data.hasMore));
      const rows = Array.isArray(data.notifications) ? data.notifications : [];
      if (append) {
        setNotifications((prev) => {
          const seen = new Set(prev.map((x) => x.id));
          return [...prev, ...rows.filter((x: { id: string }) => !seen.has(x.id))];
        });
      } else {
        setNotifications(rows);
      }
      if (data.counts) {
        setCounts({
          ordersToPack: Number(data.counts.ordersToPack) || 0,
          paymentsWaiting: Number(data.counts.paymentsWaiting) || 0,
          newEnquiries: Number(data.counts.newEnquiries) || 0,
        });
      }
    } catch {
      // Ignore network errors on background poll
    }
  }, []);

  useEffect(() => {
    if (pathname === '/admin/login') return;
    loadAlerts(0, false);
    const timer = setInterval(() => loadAlerts(0, false), 30000);
    return () => {
      clearInterval(timer);
    };
  }, [pathname, loadAlerts]);

  useEffect(() => {
    setMobileNavOpen(false);
    setAlertsOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (alertsOpen) {
      wasAlertsOpenRef.current = true;
      const raf = requestAnimationFrame(() => {
        const panel = bellPanelRef.current;
        if (!panel) return;
        const firstFocusable = panel.querySelector<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
        );
        firstFocusable?.focus();
      });
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setAlertsOpen(false);
          bellButtonRef.current?.focus();
        }
      };
      const onPointerDown = (e: MouseEvent) => {
        if (bellContainerRef.current && !bellContainerRef.current.contains(e.target as Node)) {
          setAlertsOpen(false);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      document.addEventListener('mousedown', onPointerDown);
      return () => {
        cancelAnimationFrame(raf);
        window.removeEventListener('keydown', onKeyDown);
        document.removeEventListener('mousedown', onPointerDown);
      };
    } else if (wasAlertsOpenRef.current) {
      wasAlertsOpenRef.current = false;
    }
    return undefined;
  }, [alertsOpen]);

  const handleMarkAllRead = async () => {
    await fetch('/api/admin/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mark_all_read' }),
    }).catch(() => {});
    setUnreadAlerts(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const handleMarkOneRead = async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
    setUnreadAlerts((c) => Math.max(0, c - 1));
    await fetch('/api/admin/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'mark_read', id }),
    }).catch(() => {});
  };

  const handleLoadMoreAlerts = async () => {
    if (loadingMoreAlerts) return;
    setLoadingMoreAlerts(true);
    try {
      await loadAlerts(notifications.length, true);
    } finally {
      setLoadingMoreAlerts(false);
    }
  };

  const groupedNotifications = useMemo(() => {
    const todayKey = formatIndianDate(new Date());
    const yestKey = formatIndianDate(new Date(Date.now() - 86400000));
    const groups: Array<{ dayLabel: string; items: typeof notifications }> = [];
    for (const item of notifications) {
      const stamp = formatIndianDate(item.createdAt);
      const dayLabel = stamp === todayKey ? 'Today' : stamp === yestKey ? 'Yesterday' : stamp;
      const last = groups[groups.length - 1];
      if (last && last.dayLabel === dayLabel) {
        last.items.push(item);
      } else {
        groups.push({ dayLabel, items: [item] });
      }
    }
    return groups;
  }, [notifications]);

  useEffect(() => {
    const q = globalQuery.trim();
    if (q.length < 2) {
      setSearchResults({ orders: [], enquiries: [], customers: [], products: [] });
      setSearchOpen(false);
      setSearchLoading(false);
      setActiveSearchIndex(-1);
      return;
    }

    const controller = new AbortController();
    setSearchLoading(true);
    setSearchOpen(true);

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/search?q=${encodeURIComponent(q)}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (res.ok) {
          const data = await res.json();
          setSearchResults({
            orders: Array.isArray(data.orders) ? data.orders : [],
            enquiries: Array.isArray(data.enquiries) ? data.enquiries : [],
            customers: Array.isArray(data.customers) ? data.customers : [],
            products: Array.isArray(data.products) ? data.products : [],
          });
        }
      } catch {
        // Abort/network ignored safely
      } finally {
        setSearchLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [globalQuery]);

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTypingField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileSearchOpen(true);
        } else {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }
        return;
      }

      if (e.key === '/' && !isTypingField && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setMobileSearchOpen(true);
        } else {
          searchInputRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, []);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (!mobileNavOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  const flatSearchItems = useMemo(() => {
    const out: Array<{ group: string; id: string; label: string; sublabel: string; href: string }> = [];
    for (const o of searchResults.orders) out.push({ group: 'Orders', ...o });
    for (const e of searchResults.enquiries) out.push({ group: 'Enquiries', ...e });
    for (const c of searchResults.customers) out.push({ group: 'Customers', ...c });
    for (const p of searchResults.products) out.push({ group: 'Products', ...p });
    return out;
  }, [searchResults]);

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
    if (searchOpen && activeSearchIndex >= 0 && flatSearchItems[activeSearchIndex]) {
      const picked = flatSearchItems[activeSearchIndex]!;
      setSearchOpen(false);
      setMobileSearchOpen(false);
      router.push(picked.href);
      return;
    }
    const q = globalQuery.trim();
    if (!q) return;
    setSearchOpen(false);
    setMobileSearchOpen(false);
    if (/^NAV-/i.test(q) || /^\d{10}$/.test(q.replace(/\D/g, ''))) {
      router.push(`/admin/orders?q=${encodeURIComponent(q)}`);
    } else if (/^ENQ-/i.test(q)) {
      router.push(`/admin/enquiries?q=${encodeURIComponent(q)}`);
    } else {
      router.push(`/admin/products?q=${encodeURIComponent(q)}`);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setSearchOpen(false);
      setMobileSearchOpen(false);
      return;
    }
    if (!searchOpen || flatSearchItems.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSearchIndex((idx) => (idx + 1) % flatSearchItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSearchIndex((idx) => (idx <= 0 ? flatSearchItems.length - 1 : idx - 1));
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
    <div className="min-h-screen bg-stone-100 flex flex-col md:flex-row text-[13px]">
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
        <header className="sticky top-0 z-30 h-14 md:h-16 bg-stone-900 text-white md:bg-white md:text-stone-900 border-b border-stone-800 md:border-stone-200 px-3 md:px-6 flex items-center justify-between gap-2 md:gap-4">
          {/* Mobile menu + section title (< 768px) */}
          <div className="flex md:hidden items-center gap-2 min-w-0">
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
                NAVA Studio
              </span>
              <span className="text-sm font-semibold text-white truncate block" data-testid="admin-mobile-section-title">
                {currentSectionLabel}
              </span>
            </div>
          </div>

          {/* Desktop left cluster */}
          <div className="hidden md:flex items-center gap-3 text-[13px] text-stone-700 shrink-0">
            <span className="font-semibold text-stone-900">Bengaluru Studio</span>
            <span aria-hidden="true">&bull;</span>
            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 font-semibold text-xs">
              Active Session
            </span>
          </div>

          <div ref={searchContainerRef} className="hidden md:block flex-1 max-w-md min-w-0 relative">
            <form onSubmit={handleGlobalSearch}>
              <input
                ref={searchInputRef}
                type="search"
                role="combobox"
                aria-expanded={searchOpen && globalQuery.trim().length >= 2}
                aria-controls="admin-global-search-listbox"
                aria-autocomplete="list"
                aria-activedescendant={
                  activeSearchIndex >= 0 && flatSearchItems[activeSearchIndex]
                    ? `admin-search-opt-${activeSearchIndex}`
                    : undefined
                }
                data-testid="admin-global-search"
                aria-label="Global admin search"
                value={globalQuery}
                onFocus={() => {
                  if (globalQuery.trim().length >= 2) setSearchOpen(true);
                }}
                onChange={(e) => {
                  setGlobalQuery(e.target.value);
                  setActiveSearchIndex(-1);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder="Search Orders, Enquiries, Customers, Products (/ or Ctrl+K)..."
                className="w-full px-3.5 py-2 text-[13px] bg-stone-50 border border-stone-300 rounded-lg text-stone-900 placeholder:text-stone-500 focus:outline-none focus:ring-2 focus:ring-brand-maroon/30"
              />
            </form>

            {searchOpen && globalQuery.trim().length >= 2 && (
              <div
                id="admin-global-search-listbox"
                role="listbox"
                data-testid="admin-global-search-results"
                className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white border border-stone-200 rounded-xl shadow-2xl max-h-[70vh] overflow-y-auto py-2 text-stone-900"
              >
                {searchLoading ? (
                  <div className="px-4 py-3 text-xs text-stone-500">Searching studio records...</div>
                ) : flatSearchItems.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-stone-600">No matches found for &ldquo;{globalQuery.trim()}&rdquo;.</div>
                ) : (
                  (['Orders', 'Enquiries', 'Customers', 'Products'] as const).map((grp) => {
                    const items = flatSearchItems.filter((x) => x.group === grp);
                    if (items.length === 0) return null;
                    return (
                      <div key={grp} className="pb-1">
                        <div className="px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-stone-500 bg-stone-50">
                          {grp}
                        </div>
                        {items.map((item) => {
                          const flatIdx = flatSearchItems.indexOf(item);
                          const isActive = flatIdx === activeSearchIndex;
                          return (
                            <button
                              key={`${grp}-${item.id}`}
                              id={`admin-search-opt-${flatIdx}`}
                              role="option"
                              aria-selected={isActive}
                              type="button"
                              onClick={() => {
                                setSearchOpen(false);
                                router.push(item.href);
                              }}
                              className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-2 text-xs transition-colors ${
                                isActive ? 'bg-brand-cream text-brand-maroon' : 'hover:bg-stone-50 text-stone-800'
                              }`}
                            >
                              <span className="font-semibold truncate">{item.label}</span>
                              <span className="text-[11px] text-stone-500 truncate">{item.sublabel}</span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* Right cluster: Mobile Search + Role + Topbar Bell (desktop & mobile) */}
          <div className="flex items-center gap-2 sm:gap-3 text-[13px] shrink-0">
            <button
              type="button"
              data-testid="admin-mobile-search-btn"
              aria-label="Search studio records"
              onClick={() => setMobileSearchOpen(true)}
              className="md:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-stone-700 bg-stone-800 text-stone-100 hover:bg-stone-700"
            >
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 105.65 5.65a7.5 7.5 0 0010.6 10.6z" />
              </svg>
            </button>
            <span data-testid="admin-topbar-role" className="text-stone-700 hidden lg:inline-block whitespace-nowrap">
              Role: {humanizeRole(adminRole)}
            </span>

            <div className="relative" ref={bellContainerRef}>
              <button
                ref={bellButtonRef}
                type="button"
                data-testid="admin-notification-bell"
                onClick={() => setAlertsOpen((v) => !v)}
                aria-label="Studio owner notifications"
                aria-haspopup="dialog"
                aria-expanded={alertsOpen}
                aria-controls="admin-notification-dialog"
                className="relative min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-stone-700 bg-stone-800 text-stone-100 hover:bg-stone-700 md:border-stone-300 md:bg-stone-50 md:text-stone-800 md:hover:bg-stone-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-maroon"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                {unreadAlerts > 0 && (
                  <span
                    data-testid="admin-notification-badge"
                    className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1.5 text-[10px] font-bold bg-brand-maroon text-white rounded-full leading-none flex items-center justify-center border border-white"
                  >
                    {unreadAlerts > 99 ? '99+' : unreadAlerts}
                  </span>
                )}
              </button>

              {alertsOpen && (
                <div
                  id="admin-notification-dialog"
                  ref={bellPanelRef}
                  role="dialog"
                  aria-modal="false"
                  aria-label="Studio notifications"
                  data-testid="admin-notification-dropdown"
                  className="fixed inset-x-3 top-16 z-50 w-auto min-w-[360px] max-w-[calc(100vw-24px)] max-h-[75vh] md:absolute md:inset-auto md:right-0 md:top-full md:mt-2 md:w-[390px] md:min-w-[360px] md:max-w-[calc(100vw-2rem)] bg-white text-stone-900 rounded-xl shadow-2xl border border-stone-200 flex flex-col overflow-hidden"
                >
                  <div className="px-4 py-3 border-b border-stone-200 bg-stone-50 flex items-center justify-between gap-2 shrink-0">
                    <div>
                      <h2 className="text-sm font-semibold text-stone-900">
                        Studio Alerts
                      </h2>
                      <p className="text-xs text-stone-600">
                        {unreadAlerts} unread
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {unreadAlerts > 0 && (
                        <button
                          type="button"
                          data-testid="notifications-mark-all-btn"
                          onClick={handleMarkAllRead}
                          className="min-h-[36px] px-2.5 py-1 text-xs font-semibold text-brand-maroon hover:bg-brand-cream rounded-lg transition-colors"
                        >
                          Mark all read
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="notifications-close-btn"
                        aria-label="Close notifications"
                        onClick={() => {
                          setAlertsOpen(false);
                          bellButtonRef.current?.focus();
                        }}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-stone-600 hover:bg-stone-200/70"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto overflow-x-hidden divide-y divide-stone-100 text-[13px]">
                    {groupedNotifications.length === 0 ? (
                      <p className="text-stone-600 p-6 text-center">No studio alerts at the moment.</p>
                    ) : (
                      groupedNotifications.map((group) => (
                        <div key={group.dayLabel} data-testid="notifications-day-group" className="divide-y divide-stone-100">
                          <div className="px-4 py-1.5 bg-stone-50/80 text-[11px] font-semibold uppercase tracking-wider text-stone-600 sticky top-0 z-10">
                            {group.dayLabel}
                          </div>
                          {group.items.map((n) => (
                            <div
                              key={n.id}
                              data-testid="admin-notification-item"
                              className={`p-3.5 transition-colors ${
                                n.isRead ? 'bg-white' : 'bg-amber-50/70'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <Link
                                  href={n.linkUrl || '/admin'}
                                  onClick={() => {
                                    if (!n.isRead) void handleMarkOneRead(n.id);
                                    setAlertsOpen(false);
                                  }}
                                  className="min-w-0 flex-1 group"
                                >
                                  <div className="font-semibold text-stone-900 group-hover:text-brand-maroon break-words leading-snug">
                                    {n.title}
                                    {(n.occurrenceCount ?? 1) > 1 && (
                                      <span
                                        data-testid="notification-occurrence-count"
                                        className="ml-1.5 inline-block px-1.5 py-0.5 text-[10px] font-bold bg-stone-200 text-stone-800 rounded-full align-middle"
                                      >
                                        x{n.occurrenceCount}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-stone-700 mt-1 break-words leading-relaxed">
                                    {n.message}
                                  </p>
                                  <span className="text-[11px] text-stone-500 mt-1 block">
                                    {formatIndianDateTime(n.createdAt)} IST
                                  </span>
                                </Link>
                                {!n.isRead && (
                                  <button
                                    type="button"
                                    data-testid={`notification-mark-read-${n.id}`}
                                    onClick={() => handleMarkOneRead(n.id)}
                                    className="shrink-0 min-h-[36px] px-2 py-1 text-xs font-semibold text-brand-maroon border border-brand-sand bg-white hover:bg-brand-cream rounded-lg"
                                  >
                                    Mark read
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      ))
                    )}
                  </div>

                  {alertsHasMore && (
                    <div className="p-2.5 border-t border-stone-200 bg-stone-50 shrink-0">
                      <button
                        type="button"
                        data-testid="notifications-load-more-btn"
                        disabled={loadingMoreAlerts}
                        onClick={handleLoadMoreAlerts}
                        className="w-full min-h-[44px] text-xs font-semibold text-stone-800 bg-white border border-stone-300 hover:bg-stone-100 rounded-lg disabled:opacity-50"
                      >
                        {loadingMoreAlerts ? 'Loading alerts...' : 'Load more'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <Link
              href="/admin/payments"
              data-testid="admin-mobile-payments-link"
              className="md:hidden min-h-[44px] px-3 inline-flex items-center rounded-lg bg-brand-maroon hover:bg-brand-deepMaroon text-white text-xs font-semibold flex-shrink-0"
            >
              Payments {counts.paymentsWaiting > 0 ? `(${counts.paymentsWaiting})` : ''}
            </Link>

            <Link
              href="/"
              className="hidden md:inline-flex px-3 py-1.5 border border-stone-300 rounded text-stone-800 hover:bg-stone-50 font-medium whitespace-nowrap"
            >
              Customer Storefront &rarr;
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 md:p-8 overflow-y-auto min-w-0 text-[13px]">{children}</main>
      </div>

      {mobileSearchOpen && (
        <div
          data-testid="admin-mobile-search-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="Global Studio Search"
          className="md:hidden fixed inset-0 z-50 bg-stone-950/75 p-4 flex flex-col gap-3"
        >
          <div className="bg-white rounded-xl p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <span className="font-serif text-base font-bold text-stone-900">Search Studio</span>
              <button
                type="button"
                onClick={() => setMobileSearchOpen(false)}
                className="min-h-[40px] px-3 text-xs font-semibold text-stone-700 border border-stone-300 rounded-lg"
              >
                Close
              </button>
            </div>
            <form onSubmit={handleGlobalSearch}>
              <input
                type="search"
                autoFocus
                data-testid="admin-mobile-search-input"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Order (NAV-...), Enquiry, Phone, or Product..."
                className="w-full px-3.5 py-2.5 text-base border border-stone-300 rounded-lg text-stone-900"
              />
            </form>
            {globalQuery.trim().length >= 2 && (
              <div className="max-h-[55vh] overflow-y-auto divide-y divide-stone-100">
                {searchLoading ? (
                  <p className="py-2 text-xs text-stone-500">Searching...</p>
                ) : flatSearchItems.length === 0 ? (
                  <p className="py-2 text-xs text-stone-600">No matches found.</p>
                ) : (
                  flatSearchItems.map((item) => (
                    <button
                      key={`${item.group}-${item.id}`}
                      type="button"
                      onClick={() => {
                        setMobileSearchOpen(false);
                        router.push(item.href);
                      }}
                      className="w-full py-2.5 text-left flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-semibold text-stone-900 truncate">
                        [{item.group}] {item.label}
                      </span>
                      <span className="text-[11px] text-stone-500 truncate">{item.sublabel}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
