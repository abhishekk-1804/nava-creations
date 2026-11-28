'use client';

import React, { useState, useEffect, useCallback } from 'react';
import type { CouponComputedStatus } from '@/lib/promotion-status';
import {
  AdminResponsiveTable,
  type ResponsiveColumn,
} from '@/components/admin/admin-responsive-table';

interface CouponRow {
  id: string;
  code: string;
  description: string;
  type: 'PERCENTAGE' | 'FLAT_AMOUNT';
  value: number;
  minOrderPaise: number;
  maxDiscountPaise?: number | null;
  isActive: boolean;
  usageCount: number;
  usageLimit?: number | null;
  validFrom?: string | null;
  validUntil?: string | null;
  computedStatus: CouponComputedStatus;
}

const FILTER_TABS: { value: 'ALL' | CouponComputedStatus; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'EXHAUSTED', label: 'Exhausted' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'DISABLED', label: 'Disabled' },
];

function getBadgeStyle(status: CouponComputedStatus): { label: string; className: string } {
  switch (status) {
    case 'ACTIVE':
      return { label: 'Active', className: 'bg-emerald-50 text-emerald-900 border-emerald-200' };
    case 'SCHEDULED':
      return { label: 'Scheduled', className: 'bg-sky-50 text-sky-900 border-sky-200' };
    case 'EXHAUSTED':
      return { label: 'Exhausted', className: 'bg-amber-50 text-amber-900 border-amber-300' };
    case 'EXPIRED':
      return { label: 'Expired', className: 'bg-rose-50 text-rose-900 border-rose-200' };
    case 'DISABLED':
    default:
      return { label: 'Disabled', className: 'bg-stone-100 text-stone-700 border-stone-200' };
  }
}

function toDateTimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatIstShort(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

export default function AdminPromotionsPage() {
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | CouponComputedStatus>('ALL');
  const [search, setSearch] = useState('');
  const [includeTestData, setIncludeTestData] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);

  const [modalMode, setModalMode] = useState<'create' | 'edit' | 'duplicate' | null>(null);
  const [editingCouponId, setEditingCouponId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<'PERCENTAGE' | 'FLAT_AMOUNT'>('PERCENTAGE');
  const [valueInput, setValueInput] = useState('');
  const [minOrderRupees, setMinOrderRupees] = useState('');
  const [maxDiscountRupees, setMaxDiscountRupees] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fetchCoupons = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (statusFilter !== 'ALL') sp.set('status', statusFilter);
      if (search.trim()) sp.set('search', search.trim());
      if (includeTestData) sp.set('includeTestData', 'true');
      sp.set('page', String(page));
      sp.set('pageSize', '50');
      const res = await fetch(`/api/admin/promotions?${sp.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setCoupons(data.coupons || []);
        setTotalPages(data.totalPages || 1);
        setTotalCount(data.totalCount ?? (data.coupons?.length || 0));
      }
    } catch {
      // handled cleanly via UI
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, includeTestData, page]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, search, includeTestData]);

  useEffect(() => {
    fetchCoupons();
  }, [fetchCoupons]);

  const openCreateModal = () => {
    setModalMode('create');
    setEditingCouponId(null);
    setCode('');
    setDescription('');
    setType('PERCENTAGE');
    setValueInput('');
    setMinOrderRupees('');
    setMaxDiscountRupees('');
    setUsageLimit('');
    setValidFrom('');
    setValidUntil('');
  };

  const openEditOrDuplicateModal = (c: CouponRow, mode: 'edit' | 'duplicate') => {
    setModalMode(mode);
    setEditingCouponId(mode === 'edit' ? c.id : null);
    setCode(mode === 'duplicate' ? `${c.code}_COPY` : c.code);
    setDescription(c.description || '');
    setType(c.type);
    setValueInput(c.type === 'PERCENTAGE' ? String(c.value) : String(Math.round(c.value / 100)));
    setMinOrderRupees(c.minOrderPaise ? String(Math.round(c.minOrderPaise / 100)) : '0');
    setMaxDiscountRupees(
      c.maxDiscountPaise ? String(Math.round(c.maxDiscountPaise / 100)) : ''
    );
    setUsageLimit(c.usageLimit ? String(c.usageLimit) : '');
    setValidFrom(toDateTimeLocal(c.validFrom));
    setValidUntil(toDateTimeLocal(c.validUntil));
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);

    try {
      const numericValue = Number(valueInput);
      const value =
        type === 'PERCENTAGE' ? Math.round(numericValue) : Math.round(numericValue * 100);
      const minOrderPaise = minOrderRupees ? Math.round(Number(minOrderRupees) * 100) : 0;
      const maxDiscountPaise = maxDiscountRupees
        ? Math.round(Number(maxDiscountRupees) * 100)
        : null;
      const limit = usageLimit ? Math.round(Number(usageLimit)) : null;

      if (modalMode === 'edit' && editingCouponId) {
        const res = await fetch(`/api/admin/promotions/${editingCouponId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            description: description.trim(),
            type,
            value,
            minOrderPaise,
            maxDiscountPaise,
            usageLimit: limit,
            validFrom: validFrom ? new Date(validFrom).toISOString() : null,
            validUntil: validUntil ? new Date(validUntil).toISOString() : null,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setMessage({ type: 'err', text: data.message || data.error || 'Could not save coupon.' });
        } else {
          setMessage({ type: 'ok', text: `Coupon ${code.toUpperCase()} updated.` });
          setModalMode(null);
          await fetchCoupons();
        }
      } else {
        const res = await fetch('/api/admin/promotions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: code.trim().toUpperCase(),
            description: description.trim(),
            type,
            value,
            minOrderPaise,
            maxDiscountPaise,
            usageLimit: limit,
            validFrom: validFrom ? new Date(validFrom).toISOString() : null,
            validUntil: validUntil ? new Date(validUntil).toISOString() : null,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setMessage({
            type: 'err',
            text: data.message || data.error || 'Could not create coupon.',
          });
        } else {
          setMessage({
            type: 'ok',
            text: `Coupon ${data.coupon?.code || code.toUpperCase()} created.`,
          });
          setModalMode(null);
          await fetchCoupons();
        }
      }
    } catch {
      setMessage({ type: 'err', text: 'Network error saving coupon.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (c: CouponRow) => {
    try {
      const res = await fetch(`/api/admin/promotions/${c.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !c.isActive }),
      });
      if (res.ok) {
        await fetchCoupons();
      }
    } catch {
      setMessage({ type: 'err', text: 'Could not update coupon status.' });
    }
  };

  const columns: ResponsiveColumn<CouponRow>[] = [
    {
      key: 'code',
      header: 'Code & Status',
      stickyLeft: true,
      locked: true,
      priority: 'primary',
      renderCell: (c) => {
        const badge = getBadgeStyle(c.computedStatus);
        return (
          <div className="space-y-1 min-w-[175px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[13px] font-bold tracking-wider bg-stone-100 text-stone-900 px-2.5 py-0.5 rounded border border-stone-200">
                {c.code}
              </span>
              <span
                data-testid={`coupon-status-${c.code}`}
                className={`text-[12px] font-bold px-2 py-0.5 rounded-full border ${badge.className}`}
              >
                {badge.label}
              </span>
            </div>
            <p className="text-[13px] text-stone-700 line-clamp-2">
              {c.description || 'Promotional offer'}
            </p>
          </div>
        );
      },
    },
    {
      key: 'benefit',
      header: 'Offer Value',
      priority: 'primary',
      renderCell: (c) => (
        <span className="font-semibold text-[13px] text-brand-maroon">
          {c.type === 'PERCENTAGE'
            ? `${c.value}% OFF${c.maxDiscountPaise ? ` (Max ₹${(c.maxDiscountPaise / 100).toLocaleString('en-IN')})` : ''}`
            : `Flat ₹${(c.value / 100).toLocaleString('en-IN')} OFF`}
        </span>
      ),
    },
    {
      key: 'minOrder',
      header: 'Min Spend',
      priority: 'secondary',
      renderExpanderValue: (c) =>
        c.minOrderPaise > 0
          ? `₹${(c.minOrderPaise / 100).toLocaleString('en-IN')}`
          : 'No minimum',
      renderCell: (c) => (
        <span className="text-[13px] text-stone-700">
          {c.minOrderPaise > 0
            ? `₹${(c.minOrderPaise / 100).toLocaleString('en-IN')}`
            : 'No minimum'}
        </span>
      ),
    },
    {
      key: 'usageAndSchedule',
      header: 'Usage & Schedule',
      priority: 'secondary',
      renderExpanderValue: (c) =>
        `${c.usageCount} / ${c.usageLimit ?? 'Unlimited'} used${c.validFrom || c.validUntil ? ` (${c.validFrom ? `Starts ${formatIstShort(c.validFrom)}` : ''}${c.validUntil ? ` Ends ${formatIstShort(c.validUntil)}` : ''})` : ''}`,
      renderCell: (c) => (
        <div className="space-y-1 text-[13px] text-stone-700 min-w-[160px]">
          <p className="font-medium text-stone-900">
            {c.usageCount} / {c.usageLimit ?? 'Unlimited'} used
          </p>
          {(c.validFrom || c.validUntil) && (
            <p className="text-[12px] text-stone-600">
              {c.validFrom ? `Starts ${formatIstShort(c.validFrom)}` : 'Starts immediately'}
              {c.validUntil ? ` · Ends ${formatIstShort(c.validUntil)}` : ''}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      alignRight: true,
      locked: true,
      priority: 'primary',
      renderCell: (c) => (
        <div className="inline-flex flex-wrap justify-end gap-2">
          <button
            type="button"
            data-testid={`edit-coupon-btn-${c.code}`}
            onClick={() => openEditOrDuplicateModal(c, 'edit')}
            className="min-h-[36px] px-3 py-1 rounded border border-stone-300 bg-white text-stone-800 text-[13px] font-semibold hover:bg-stone-50 cursor-pointer"
          >
            Edit
          </button>
          <button
            type="button"
            data-testid={`duplicate-coupon-btn-${c.code}`}
            onClick={() => openEditOrDuplicateModal(c, 'duplicate')}
            className="min-h-[36px] px-3 py-1 rounded border border-stone-300 bg-white text-stone-800 text-[13px] font-semibold hover:bg-stone-50 cursor-pointer"
          >
            Duplicate
          </button>
          <button
            type="button"
            data-testid={`toggle-coupon-btn-${c.code}`}
            onClick={() => handleToggleActive(c)}
            className={`min-h-[36px] px-3 py-1 rounded border text-[13px] font-semibold cursor-pointer ${
              c.isActive
                ? 'border-stone-300 bg-white text-stone-700 hover:bg-stone-100'
                : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
            }`}
          >
            {c.isActive ? 'Disable' : 'Enable'}
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-stone-900">Promotions &amp; Coupons</h1>
          <p className="text-[13px] text-stone-600 mt-1">
            Create timed festival offers, track redemption limits, edit active codes, and duplicate seasonal campaigns.
          </p>
        </div>
        <button
          type="button"
          data-testid="open-create-coupon-btn"
          onClick={openCreateModal}
          className="min-h-[44px] px-5 py-2.5 bg-brand-maroon hover:bg-brand-maroon-dark text-white rounded-md text-[13px] font-semibold shadow-sm transition-colors cursor-pointer"
        >
          + Create Coupon
        </button>
      </div>

      {message && (
        <div
          className={`p-3 rounded-lg text-[13px] border ${
            message.type === 'ok'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-rose-50 text-rose-900 border-rose-200'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Filters & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              data-testid={`promo-filter-${tab.value}`}
              onClick={() => setStatusFilter(tab.value)}
              className={`min-h-[40px] px-3.5 py-1.5 rounded-full text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                statusFilter === tab.value
                  ? 'bg-brand-maroon text-white'
                  : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 min-h-[44px] px-3 py-1.5 rounded-md border border-stone-200 bg-white text-[13px] font-medium text-stone-800 cursor-pointer whitespace-nowrap">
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
            placeholder="Search code or description..."
            data-testid="promotions-search-input"
            className="px-3.5 py-2 text-base sm:text-[13px] min-h-[44px] bg-white border border-stone-300 rounded-md w-full lg:w-64"
          />
        </div>
      </div>

      <AdminResponsiveTable<CouponRow>
        tableId="admin-promotions"
        caption="Promotional coupons and discount codes"
        columns={columns}
        rows={coupons}
        getRowId={(c) => c.id}
        loading={loading}
        loadingText="Loading promotional coupons..."
        emptyText="No promotional codes match the current filter."
        renderMobileCard={(c) => {
          const badge = getBadgeStyle(c.computedStatus);
          return (
            <div
              key={c.id}
              className="bg-white rounded-xl border border-stone-200 p-4 space-y-3 shadow-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-bold tracking-wider bg-stone-100 text-stone-900 px-2.5 py-0.5 rounded border border-stone-200">
                  {c.code}
                </span>
                <span
                  data-testid={`coupon-status-${c.code}`}
                  className={`text-[12px] font-bold px-2.5 py-0.5 rounded-full border ${badge.className}`}
                >
                  {badge.label}
                </span>
              </div>
              <p className="text-[13px] font-semibold text-brand-maroon">
                {c.type === 'PERCENTAGE'
                  ? `${c.value}% OFF${c.maxDiscountPaise ? ` (Max ₹${(c.maxDiscountPaise / 100).toLocaleString('en-IN')})` : ''}`
                  : `Flat ₹${(c.value / 100).toLocaleString('en-IN')} OFF`}
              </p>
              <p className="text-[13px] text-stone-700">{c.description}</p>
              <p className="text-[13px] text-stone-600">
                Used: {c.usageCount} / {c.usageLimit ?? 'Unlimited'} · Min ₹
                {Math.round(c.minOrderPaise / 100).toLocaleString('en-IN')}
              </p>
              {(c.validFrom || c.validUntil) && (
                <p className="text-[13px] text-stone-600">
                  {c.validFrom ? `Starts ${formatIstShort(c.validFrom)}` : ''}
                  {c.validUntil ? ` · Ends ${formatIstShort(c.validUntil)}` : ''}
                </p>
              )}
              <div className="flex flex-wrap gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  data-testid={`edit-coupon-btn-${c.code}`}
                  onClick={() => openEditOrDuplicateModal(c, 'edit')}
                  className="min-h-[44px] flex-1 px-3 rounded border border-stone-300 text-[13px] font-semibold text-stone-800 cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  data-testid={`duplicate-coupon-btn-${c.code}`}
                  onClick={() => openEditOrDuplicateModal(c, 'duplicate')}
                  className="min-h-[44px] flex-1 px-3 rounded border border-stone-300 text-[13px] font-semibold text-stone-800 cursor-pointer"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleActive(c)}
                  className="min-h-[44px] px-3 rounded border border-stone-300 text-[13px] font-semibold text-stone-700 cursor-pointer"
                >
                  {c.isActive ? 'Disable' : 'Enable'}
                </button>
              </div>
            </div>
          );
        }}
      />

      {/* Server Pagination Footer */}
      <div
        data-testid="promotions-pagination"
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-stone-200 rounded-lg px-4 py-3 text-[13px] text-stone-700"
      >
        <span>
          Page {page} of {totalPages} ({totalCount} promotions)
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

      {/* Create / Edit / Duplicate Modal */}
      {modalMode && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div
            data-testid="coupon-editor-modal"
            className="bg-white rounded-xl shadow-2xl max-w-lg w-full overflow-hidden border border-stone-200 my-auto"
          >
            <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between">
              <h3 className="font-serif text-lg font-bold text-stone-900">
                {modalMode === 'edit'
                  ? `Edit Coupon (${code})`
                  : modalMode === 'duplicate'
                    ? 'Duplicate Coupon'
                    : 'Create Promotional Code'}
              </h3>
              <button
                type="button"
                onClick={() => setModalMode(null)}
                className="min-h-[40px] px-3 text-[13px] font-semibold text-stone-600 hover:text-stone-900 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleSaveCoupon} className="p-6 space-y-4 text-[13px]">
              <div>
                <label className="block font-semibold text-stone-800 mb-1">Coupon Code *</label>
                <input
                  type="text"
                  required
                  disabled={modalMode === 'edit'}
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="FESTIVE20"
                  data-testid="coupon-code-input"
                  className="w-full font-mono uppercase text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 disabled:bg-stone-100"
                />
              </div>

              <div>
                <label className="block font-semibold text-stone-800 mb-1">Description *</label>
                <input
                  type="text"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="20% off festive gold thread bangle collections"
                  data-testid="coupon-description-input"
                  className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Discount Type</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as 'PERCENTAGE' | 'FLAT_AMOUNT')}
                    data-testid="coupon-type-select"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 min-h-[44px]"
                  >
                    <option value="PERCENTAGE">Percentage (%)</option>
                    <option value="FLAT_AMOUNT">Flat Amount (INR)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">
                    {type === 'PERCENTAGE' ? 'Percentage (%) *' : 'Flat Amount (INR) *'}
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    max={type === 'PERCENTAGE' ? '90' : '50000'}
                    value={valueInput}
                    onChange={(e) => setValueInput(e.target.value)}
                    data-testid="coupon-value-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Min Order (INR)</label>
                  <input
                    type="number"
                    min="0"
                    value={minOrderRupees}
                    onChange={(e) => setMinOrderRupees(e.target.value)}
                    placeholder="1500"
                    data-testid="coupon-min-order-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Max Cap (INR)</label>
                  <input
                    type="number"
                    min="0"
                    disabled={type !== 'PERCENTAGE'}
                    value={maxDiscountRupees}
                    onChange={(e) => setMaxDiscountRupees(e.target.value)}
                    placeholder="750"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 disabled:bg-stone-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">Max Uses</label>
                  <input
                    type="number"
                    min="1"
                    value={usageLimit}
                    onChange={(e) => setUsageLimit(e.target.value)}
                    placeholder="Unlimited"
                    data-testid="coupon-usage-limit-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">
                    Schedule Start (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={validFrom}
                    onChange={(e) => setValidFrom(e.target.value)}
                    data-testid="coupon-valid-from-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-stone-800 mb-1">
                    Schedule End (Optional)
                  </label>
                  <input
                    type="datetime-local"
                    value={validUntil}
                    onChange={(e) => setValidUntil(e.target.value)}
                    data-testid="coupon-valid-until-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>

              <div className="pt-4 flex justify-end gap-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="min-h-[44px] px-4 py-2 rounded-md border border-stone-300 text-stone-700 font-semibold hover:bg-stone-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="save-coupon-submit-btn"
                  className="min-h-[44px] px-5 py-2 rounded-md bg-brand-maroon hover:bg-brand-maroon-dark text-white font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {submitting
                    ? 'Saving...'
                    : modalMode === 'edit'
                      ? 'Save Changes'
                      : 'Create Coupon'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
