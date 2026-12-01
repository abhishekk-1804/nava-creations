'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AdminResponsiveTable, type ResponsiveColumn } from '@/components/admin/admin-responsive-table';
import { formatIndianDate } from '@/lib/format-utils';

type CustomerSegmentKey =
  | 'ALL'
  | 'VIP_HIGH_VALUE'
  | 'REPEAT_BUYERS'
  | 'NEW_FIRST_TIME'
  | 'COD_ONLY'
  | 'AT_RISK_LAPSED';

interface CustomerRow {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  isTest: boolean;
  ordersCount: number;
  verifiedSpendPaise?: number;
  lastOrderAt?: string | null;
  primarySegment?: CustomerSegmentKey;
  segments?: CustomerSegmentKey[];
  createdAt: string;
}

const SEGMENT_TABS: Array<{ key: CustomerSegmentKey; label: string; rule: string }> = [
  { key: 'ALL', label: 'All Customers', rule: 'Registered non-test accounts' },
  { key: 'VIP_HIGH_VALUE', label: 'VIP Collectors', rule: 'Verified spend ≥ ₹15,000 or 3+ verified orders' },
  { key: 'REPEAT_BUYERS', label: 'Repeat Buyers', rule: '2+ verified non-cancelled orders' },
  { key: 'NEW_FIRST_TIME', label: 'New / First-Time', rule: '0 or 1 verified order' },
  { key: 'COD_ONLY', label: 'COD Preferred', rule: '100% COD across active orders' },
  { key: 'AT_RISK_LAPSED', label: 'Lapsed (90d+)', rule: 'Last verified order > 90 days ago' },
];

const SEGMENT_BADGE: Record<string, { label: string; cls: string }> = {
  VIP_HIGH_VALUE: { label: 'VIP Collector', cls: 'bg-amber-50 text-amber-950 border-amber-300' },
  REPEAT_BUYERS: { label: 'Repeat Buyer', cls: 'bg-emerald-50 text-emerald-900 border-emerald-200' },
  AT_RISK_LAPSED: { label: 'Lapsed 90d+', cls: 'bg-rose-50 text-rose-900 border-rose-200' },
  COD_ONLY: { label: 'COD Only', cls: 'bg-sky-50 text-sky-900 border-sky-200' },
  NEW_FIRST_TIME: { label: 'New / 1st Order', cls: 'bg-stone-100 text-stone-700 border-stone-200' },
};

export function AdminCustomersClient() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [segmentCounts, setSegmentCounts] = useState<Record<CustomerSegmentKey, number>>({
    ALL: 0,
    VIP_HIGH_VALUE: 0,
    REPEAT_BUYERS: 0,
    NEW_FIRST_TIME: 0,
    COD_ONLY: 0,
    AT_RISK_LAPSED: 0,
  });
  const [segment, setSegment] = useState<CustomerSegmentKey>('ALL');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [includeTestData, setIncludeTestData] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (search.trim()) sp.set('search', search.trim());
      if (includeTestData) sp.set('includeTestData', 'true');
      if (segment !== 'ALL') sp.set('segment', segment);
      sp.set('page', String(page));
      sp.set('pageSize', '50');
      const res = await fetch(`/api/admin/customers?${sp.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setCustomers(data.customers || []);
        if (data.segmentCounts) setSegmentCounts(data.segmentCounts);
        setTotalPages(data.totalPages || 1);
        setTotalCount(data.totalCount ?? 0);
      }
    } catch {
      // handled cleanly in empty state
    } finally {
      setLoading(false);
    }
  }, [search, includeTestData, segment, page]);

  useEffect(() => {
    setPage(1);
  }, [search, includeTestData, segment]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const activeSegmentMeta = SEGMENT_TABS.find((t) => t.key === segment) || SEGMENT_TABS[0]!;

  const exportCsvUrl = (() => {
    const sp = new URLSearchParams();
    if (search.trim()) sp.set('search', search.trim());
    if (includeTestData) sp.set('includeTestData', 'true');
    if (segment !== 'ALL') sp.set('segment', segment);
    sp.set('export', 'csv');
    return `/api/admin/customers?${sp.toString()}`;
  })();

  const columns: ResponsiveColumn<CustomerRow>[] = [
    {
      key: 'customer',
      header: 'Customer',
      stickyLeft: true,
      locked: true,
      priority: 'primary',
      renderCell: (c) => (
        <div className="space-y-0.5 min-w-[180px]" data-testid={`customer-row-${c.id}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[13px] text-stone-900">
              {c.name || 'Customer'}
            </span>
            {c.isTest && (
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-semibold uppercase">
                Test
              </span>
            )}
          </div>
          <p className="text-[13px] text-stone-600">{c.email || 'No email on file'}</p>
        </div>
      ),
    },
    {
      key: 'segment',
      header: 'Segment',
      priority: 'primary',
      renderCell: (c) => {
        const badge = SEGMENT_BADGE[c.primarySegment || 'NEW_FIRST_TIME'] || SEGMENT_BADGE.NEW_FIRST_TIME!;
        return (
          <span
            data-testid={`customer-segment-${c.id}`}
            className={`inline-flex px-2.5 py-0.5 rounded-full text-[12px] font-semibold border whitespace-nowrap ${badge.cls}`}
          >
            {badge.label}
          </span>
        );
      },
    },
    {
      key: 'phone',
      header: 'Phone',
      priority: 'primary',
      renderCell: (c) => (
        <span className="text-[13px] text-stone-800">{c.phone || 'Not provided'}</span>
      ),
    },
    {
      key: 'orders',
      header: 'Verified Orders & Spend',
      priority: 'primary',
      renderCell: (c) => (
        <div className="text-[13px]">
          <span className="font-semibold text-stone-900">{c.ordersCount} order(s)</span>
          <span className="block text-xs font-mono text-brand-maroon">
            ₹{Math.round((c.verifiedSpendPaise || 0) / 100).toLocaleString('en-IN')}
          </span>
        </div>
      ),
    },
    {
      key: 'joined',
      header: 'Joined',
      priority: 'secondary',
      renderExpanderValue: (c) => formatIndianDate(c.createdAt),
      renderCell: (c) => (
        <span className="text-[13px] text-stone-700 whitespace-nowrap">
          {formatIndianDate(c.createdAt)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Account',
      priority: 'secondary',
      renderCell: (c) => (
        <span
          className={`inline-flex px-2.5 py-0.5 rounded-full text-[12px] font-semibold border ${
            c.isActive
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-stone-100 text-stone-700 border-stone-200'
          }`}
        >
          {c.isActive ? 'Active' : 'Inactive / Anonymized'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-stone-900">Customers &amp; Segments</h1>
          <p className="text-[13px] text-stone-600 mt-1">
            Authorized registered accounts grouped transparently by verified non-test order history (guest orders are never auto-linked). For DPDP erasure, use{' '}
            <Link href="/admin/danger-zone" className="text-brand-maroon font-semibold underline">
              Danger Zone
            </Link>
            .
          </p>
        </div>

        <a
          href={exportCsvUrl}
          data-testid="export-customer-segment-csv"
          className="min-h-[44px] px-4 py-2 rounded-lg border border-stone-300 bg-white hover:bg-brand-cream text-stone-900 text-[13px] font-semibold inline-flex items-center justify-center whitespace-nowrap"
        >
          Export Segment CSV
        </a>
      </div>

      {/* Live Segment Tabs */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {SEGMENT_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              data-testid={`customer-segment-tab-${t.key}`}
              onClick={() => setSegment(t.key)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                segment === t.key
                  ? 'bg-brand-maroon text-white'
                  : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
              }`}
            >
              {t.label} ({segmentCounts[t.key] ?? 0})
            </button>
          ))}
        </div>
        <p className="text-xs text-stone-600" data-testid="customer-segment-rule-note">
          Segment Rule ({activeSegmentMeta.label}): {activeSegmentMeta.rule}
        </p>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <label className="inline-flex items-center gap-2 min-h-[44px] px-3 py-1.5 rounded-md border border-stone-200 bg-white text-[13px] font-medium text-stone-800 cursor-pointer w-fit">
          <input
            type="checkbox"
            checked={includeTestData}
            onChange={(e) => setIncludeTestData(e.target.checked)}
            data-testid="toggle-show-test-data"
            className="h-4 w-4 rounded border-stone-300 text-brand-maroon"
          />
          <span>Show test data</span>
        </label>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search customer name, email, phone..."
          data-testid="customers-search-input"
          className="px-3.5 py-2 text-base sm:text-[13px] min-h-[44px] bg-white border border-stone-300 rounded-md w-full sm:w-72"
        />
      </div>

      <AdminResponsiveTable<CustomerRow>
        tableId="admin-customers"
        caption="Registered storefront customer directory"
        columns={columns}
        rows={customers}
        getRowId={(c) => c.id}
        loading={loading}
        loadingText="Loading customer directory..."
        emptyText="No customer records found matching your filter."
        renderMobileCard={(c) => {
          const badge = SEGMENT_BADGE[c.primarySegment || 'NEW_FIRST_TIME'] || SEGMENT_BADGE.NEW_FIRST_TIME!;
          return (
            <div
              key={c.id}
              data-testid={`customer-row-${c.id}`}
              className="bg-white rounded-xl border border-stone-200 p-4 space-y-2 shadow-sm"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-sm text-stone-900">{c.name || 'Customer'}</p>
                  <p className="text-[13px] text-stone-600 truncate">
                    {c.email || 'No email on file'}
                  </p>
                  <p className="text-[13px] text-stone-700">{c.phone || 'Not provided'}</p>
                </div>
                <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border shrink-0 ${badge.cls}`}>
                  {badge.label}
                </span>
              </div>
              <p className="text-[13px] text-stone-700">
                {c.ordersCount} verified order(s) &bull; ₹
                {Math.round((c.verifiedSpendPaise || 0) / 100).toLocaleString('en-IN')} &bull; Joined{' '}
                {formatIndianDate(c.createdAt)}
              </p>
            </div>
          );
        }}
      />

      <div
        data-testid="customers-pagination"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-stone-200 rounded-lg px-4 py-3 text-[13px] text-stone-700"
      >
        <span>
          Page {page} of {totalPages} ({totalCount} customers)
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[40px] px-3 py-1 rounded border border-stone-300 disabled:opacity-40 cursor-pointer"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="min-h-[40px] px-3 py-1 rounded border border-stone-300 disabled:opacity-40 cursor-pointer"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
