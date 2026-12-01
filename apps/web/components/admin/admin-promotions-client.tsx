'use client';

import React, { useState, useEffect, useCallback } from 'react';
import type { CouponComputedStatus } from '@/lib/promotion-status';
import {
  AdminResponsiveTable,
  type ResponsiveColumn,
} from '@/components/admin/admin-responsive-table';

import type { PromoKind, PromoRulesConfig, StackingMode } from '@nava/domain';
import type { CampaignDto } from '@/lib/campaign-service';
import { AdminCampaignsTab } from '@/components/admin/admin-campaigns-tab';
import { AdminCouponSimulatorTab } from '@/components/admin/admin-coupon-simulator-tab';

interface CouponRow {
  id: string;
  campaignId?: string | null;
  code: string;
  title?: string | null;
  description: string;
  type: 'PERCENTAGE' | 'FLAT_AMOUNT';
  promoKind?: PromoKind;
  value: number;
  minOrderPaise: number;
  maxDiscountPaise?: number | null;
  isActive: boolean;
  usageCount: number;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  stackingMode?: StackingMode;
  autoApply?: boolean;
  firstOrderOnly?: boolean;
  eligiblePaymentMethods?: string[];
  rulesConfig?: PromoRulesConfig | null;
  marginFloorPct?: number;
  marginOverrideReason?: string | null;
  validFrom?: string | null;
  validUntil?: string | null;
  computedStatus: CouponComputedStatus;
}

const PROMO_KIND_OPTIONS: Array<{ value: PromoKind; label: string }> = [
  { value: 'PERCENTAGE', label: 'Percentage Off (%)' },
  { value: 'FLAT_AMOUNT', label: 'Flat Rupee Off (₹)' },
  { value: 'CAPPED_PERCENTAGE', label: 'Capped % Off' },
  { value: 'TIERED_SPEND', label: 'Tiered Spend Offer' },
  { value: 'FIRST_ORDER', label: 'First-Order Welcome' },
  { value: 'VIP_SEGMENT', label: 'VIP / Repeat Segment' },
  { value: 'CATEGORY_DISCOUNT', label: 'Category Specific' },
  { value: 'COLLECTION_DISCOUNT', label: 'Collection Specific' },
  { value: 'PRODUCT_DISCOUNT', label: 'Product / SKU Specific' },
  { value: 'BOGO', label: 'Buy X Get Y (BOGO)' },
  { value: 'BUNDLE_DISCOUNT', label: 'Bundle Multi-Piece Offer' },
  { value: 'FREE_GIFT_THRESHOLD', label: 'Free Gift on Threshold' },
  { value: 'FREE_SHIPPING', label: 'Free Insured Shipping' },
  { value: 'PREPAID_UPI_INCENTIVE', label: 'UPI Prepaid Only Incentive' },
  { value: 'GIFT_VOUCHER', label: 'Store Gift Voucher' },
  { value: 'REFERRAL_COUPON', label: 'Friend Referral Code' },
  { value: 'AUTO_CART', label: 'Auto-Apply Cart Offer' },
  { value: 'BULK_EXTRA', label: 'Extra Trade/Bulk Tier' },
];

const FILTER_TABS: { value: 'ALL' | CouponComputedStatus; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'EXHAUSTED', label: 'Exhausted' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'DISABLED', label: 'Disabled' },
];

import { isoToIstDateTimeLocal, istDateTimeLocalToIso } from '@/lib/format-utils';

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

// Date-time local helpers locked deterministically to Asia/Kolkata (IST)
function toDateTimeLocal(iso?: string | null): string {
  return isoToIstDateTimeLocal(iso);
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
  const [activeTab, setActiveTab] = useState<'coupons' | 'campaigns' | 'simulator'>('coupons');
  const [coupons, setCoupons] = useState<CouponRow[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignDto[]>([]);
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
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [campaignId, setCampaignId] = useState('');
  const [type, setType] = useState<'PERCENTAGE' | 'FLAT_AMOUNT'>('PERCENTAGE');
  const [promoKind, setPromoKind] = useState<PromoKind>('PERCENTAGE');
  const [valueInput, setValueInput] = useState('');
  const [minOrderRupees, setMinOrderRupees] = useState('');
  const [maxDiscountRupees, setMaxDiscountRupees] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [perCustomerLimit, setPerCustomerLimit] = useState('');
  const [stackingMode, setStackingMode] = useState<StackingMode>('EXCLUSIVE');
  const [autoApply, setAutoApply] = useState(false);
  const [firstOrderOnly, setFirstOrderOnly] = useState(false);
  const [upiOnly, setUpiOnly] = useState(false);
  const [marginFloorPct, setMarginFloorPct] = useState('15');
  const [marginOverrideReason, setMarginOverrideReason] = useState('');
  const [bogoBuyQty, setBogoBuyQty] = useState('2');
  const [bogoGetQty, setBogoGetQty] = useState('1');
  const [bogoDiscountPct, setBogoDiscountPct] = useState('100');
  const [freeGiftTitle, setFreeGiftTitle] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fetchCampaigns = useCallback(async () => {
    try {
      const sp = new URLSearchParams();
      if (includeTestData) sp.set('includeTestData', 'true');
      const res = await fetch(`/api/admin/campaigns?${sp.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setCampaigns(data.campaigns || []);
      }
    } catch {
      // handled gracefully
    }
  }, [includeTestData]);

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
    fetchCampaigns();
  }, [fetchCoupons, fetchCampaigns]);

  const openCreateModal = () => {
    setModalMode('create');
    setEditingCouponId(null);
    setCode('');
    setTitle('');
    setDescription('');
    setCampaignId('');
    setType('PERCENTAGE');
    setPromoKind('PERCENTAGE');
    setValueInput('');
    setMinOrderRupees('');
    setMaxDiscountRupees('');
    setUsageLimit('');
    setPerCustomerLimit('');
    setStackingMode('EXCLUSIVE');
    setAutoApply(false);
    setFirstOrderOnly(false);
    setUpiOnly(false);
    setMarginFloorPct('15');
    setMarginOverrideReason('');
    setBogoBuyQty('2');
    setBogoGetQty('1');
    setBogoDiscountPct('100');
    setFreeGiftTitle('');
    setValidFrom('');
    setValidUntil('');
  };

  const openEditOrDuplicateModal = (c: CouponRow, mode: 'edit' | 'duplicate') => {
    setModalMode(mode);
    setEditingCouponId(mode === 'edit' ? c.id : null);
    setCode(mode === 'duplicate' ? `${c.code}_COPY` : c.code);
    setTitle(c.title || '');
    setDescription(c.description || '');
    setCampaignId(c.campaignId || '');
    setType(c.type);
    setPromoKind(c.promoKind || c.type);
    setValueInput(c.type === 'PERCENTAGE' ? String(c.value) : String(Math.round(c.value / 100)));
    setMinOrderRupees(c.minOrderPaise ? String(Math.round(c.minOrderPaise / 100)) : '0');
    setMaxDiscountRupees(
      c.maxDiscountPaise ? String(Math.round(c.maxDiscountPaise / 100)) : ''
    );
    setUsageLimit(c.usageLimit ? String(c.usageLimit) : '');
    setPerCustomerLimit(c.perCustomerLimit ? String(c.perCustomerLimit) : '');
    setStackingMode(c.stackingMode || 'EXCLUSIVE');
    setAutoApply(Boolean(c.autoApply));
    setFirstOrderOnly(Boolean(c.firstOrderOnly));
    setUpiOnly(Boolean(c.eligiblePaymentMethods?.includes('UPI_MERCHANT_QR')));
    setMarginFloorPct(String(c.marginFloorPct ?? 15));
    setMarginOverrideReason(c.marginOverrideReason || '');
    setBogoBuyQty(String(c.rulesConfig?.buyQty ?? 2));
    setBogoGetQty(String(c.rulesConfig?.getQty ?? 1));
    setBogoDiscountPct(String(c.rulesConfig?.getDiscountPct ?? 100));
    setFreeGiftTitle(c.rulesConfig?.freeGiftTitle || '');
    setValidFrom(toDateTimeLocal(c.validFrom));
    setValidUntil(toDateTimeLocal(c.validUntil));
  };

  const handleSaveCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMessage(null);

    try {
      const numericValue = Number(valueInput || (promoKind === 'FREE_SHIPPING' || promoKind === 'FREE_GIFT_THRESHOLD' ? 0 : 10));
      const value =
        type === 'PERCENTAGE' ? Math.round(numericValue) : Math.round(numericValue * 100);
      const minOrderPaise = minOrderRupees ? Math.round(Number(minOrderRupees) * 100) : 0;
      const maxDiscountPaise = maxDiscountRupees
        ? Math.round(Number(maxDiscountRupees) * 100)
        : null;
      const limit = usageLimit ? Math.round(Number(usageLimit)) : null;
      const customerCap = perCustomerLimit ? Math.round(Number(perCustomerLimit)) : null;

      const rulesConfig: PromoRulesConfig | null =
        promoKind === 'BOGO'
          ? {
              buyQty: Math.max(1, Number(bogoBuyQty || 2)),
              getQty: Math.max(1, Number(bogoGetQty || 1)),
              getDiscountPct: Math.min(100, Math.max(1, Number(bogoDiscountPct || 100))),
            }
          : promoKind === 'FREE_GIFT_THRESHOLD'
          ? { freeGiftTitle: freeGiftTitle.trim() || 'Complimentary Bangle Care Pouch', freeGiftSku: 'NAVA-GIFT-CARE' }
          : null;

      const commonPayload = {
        campaignId: campaignId || null,
        title: title.trim() || null,
        description: description.trim(),
        type,
        promoKind,
        value,
        minOrderPaise,
        maxDiscountPaise,
        usageLimit: limit,
        perCustomerLimit: customerCap,
        stackingMode,
        autoApply,
        firstOrderOnly: firstOrderOnly || promoKind === 'FIRST_ORDER',
        eligiblePaymentMethods: upiOnly || promoKind === 'PREPAID_UPI_INCENTIVE' ? ['UPI_MERCHANT_QR'] : [],
        rulesConfig,
        marginFloorPct: Number(marginFloorPct || 15),
        marginOverrideReason: marginOverrideReason.trim() || null,
        validFrom: istDateTimeLocalToIso(validFrom),
        validUntil: istDateTimeLocalToIso(validUntil),
      };

      if (modalMode === 'edit' && editingCouponId) {
        const res = await fetch(`/api/admin/promotions/${editingCouponId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(commonPayload),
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
            ...commonPayload,
            code: code.trim().toUpperCase(),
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
          <h1 className="font-serif text-2xl font-bold text-stone-900">Promotions, Campaigns &amp; Coupons</h1>
          <p className="text-[13px] text-stone-600 mt-1">
            Create timed festival offers, manage tracked marketing campaigns, test rules safely in the simulator, and enforce COGS margin floors.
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

      {/* Workspace Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-stone-200 pb-3">
        <button
          type="button"
          data-testid="tab-promotions-coupons"
          onClick={() => setActiveTab('coupons')}
          className={`min-h-[40px] px-4 py-2 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
            activeTab === 'coupons'
              ? 'bg-brand-maroon text-white'
              : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
          }`}
        >
          Coupons &amp; Rules ({totalCount})
        </button>
        <button
          type="button"
          data-testid="tab-promotions-campaigns"
          onClick={() => setActiveTab('campaigns')}
          className={`min-h-[40px] px-4 py-2 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
            activeTab === 'campaigns'
              ? 'bg-brand-maroon text-white'
              : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
          }`}
        >
          Campaigns Hub ({campaigns.length})
        </button>
        <button
          type="button"
          data-testid="tab-promotions-simulator"
          onClick={() => setActiveTab('simulator')}
          className={`min-h-[40px] px-4 py-2 rounded-lg text-[13px] font-semibold transition-colors cursor-pointer ${
            activeTab === 'simulator'
              ? 'bg-brand-maroon text-white'
              : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
          }`}
        >
          Coupon Simulator
        </button>
      </div>

      {activeTab === 'campaigns' && (
        <AdminCampaignsTab
          campaigns={campaigns}
          includeTestData={includeTestData}
          onRefresh={fetchCampaigns}
        />
      )}

      {activeTab === 'simulator' && <AdminCouponSimulatorTab coupons={coupons} />}

      {activeTab === 'coupons' && (
        <>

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
        </>
      )}

      {/* Create / Edit / Duplicate Modal */}
      {modalMode && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div
            data-testid="coupon-editor-modal"
            className="bg-white rounded-xl shadow-2xl max-w-2xl w-full overflow-hidden border border-stone-200 my-auto max-h-[90vh] overflow-y-auto"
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
                    Schedule Start (IST, Optional)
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
                    Schedule End (IST, Optional)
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

              <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 space-y-3">
                <div className="font-semibold text-stone-900">Advanced Rules, Campaign Link &amp; Margin Guardrail</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Promotion Archetype</label>
                    <select
                      value={promoKind}
                      onChange={(e) => setPromoKind(e.target.value as PromoKind)}
                      data-testid="coupon-promo-kind-select"
                      className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white min-h-[42px]"
                    >
                      {PROMO_KIND_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>{opt.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Campaign Link</label>
                    <select
                      value={campaignId}
                      onChange={(e) => setCampaignId(e.target.value)}
                      data-testid="coupon-campaign-select"
                      className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white min-h-[42px]"
                    >
                      <option value="">Standalone (No Campaign)</option>
                      {campaigns.map((camp) => (
                        <option key={camp.id} value={camp.id}>{camp.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Per-Customer Cap</label>
                    <input
                      type="number"
                      min="1"
                      value={perCustomerLimit}
                      onChange={(e) => setPerCustomerLimit(e.target.value)}
                      placeholder="Unlimited"
                      data-testid="coupon-per-customer-limit-input"
                      className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Stacking Mode</label>
                    <select
                      value={stackingMode}
                      onChange={(e) => setStackingMode(e.target.value as StackingMode)}
                      className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white min-h-[42px]"
                    >
                      <option value="EXCLUSIVE">Exclusive (1 per order)</option>
                      <option value="STACKABLE">Stackable</option>
                      <option value="PRIORITY_HIGHEST">Priority Highest</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-stone-800 mb-1">Margin Floor (%)</label>
                    <input
                      type="number"
                      min="0"
                      max="80"
                      value={marginFloorPct}
                      onChange={(e) => setMarginFloorPct(e.target.value)}
                      className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                    />
                  </div>
                </div>

                {promoKind === 'BOGO' && (
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">Buy Qty</label>
                      <input type="number" min="1" value={bogoBuyQty} onChange={(e) => setBogoBuyQty(e.target.value)} className="w-full border border-stone-300 rounded px-2 py-1.5 bg-white" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">Get Qty</label>
                      <input type="number" min="1" value={bogoGetQty} onChange={(e) => setBogoGetQty(e.target.value)} className="w-full border border-stone-300 rounded px-2 py-1.5 bg-white" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 mb-1">Get Off (%)</label>
                      <input type="number" min="1" max="100" value={bogoDiscountPct} onChange={(e) => setBogoDiscountPct(e.target.value)} className="w-full border border-stone-300 rounded px-2 py-1.5 bg-white" />
                    </div>
                  </div>
                )}

                {promoKind === 'FREE_GIFT_THRESHOLD' && (
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">Free Gift Title</label>
                    <input
                      type="text"
                      value={freeGiftTitle}
                      onChange={(e) => setFreeGiftTitle(e.target.value)}
                      placeholder="Complimentary Silk Bangle Pouch"
                      className="w-full border border-stone-300 rounded px-3 py-1.5 bg-white"
                    />
                  </div>
                )}

                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={firstOrderOnly} onChange={(e) => setFirstOrderOnly(e.target.checked)} className="h-4 w-4 accent-brand-maroon" />
                    <span>First-Order Only</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={upiOnly} onChange={(e) => setUpiOnly(e.target.checked)} className="h-4 w-4 accent-brand-maroon" />
                    <span>UPI Prepaid Only</span>
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={autoApply} onChange={(e) => setAutoApply(e.target.checked)} className="h-4 w-4 accent-brand-maroon" />
                    <span>Auto-Apply Candidate</span>
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Super Admin Margin Override Reason (only needed if discount goes below floor %)
                  </label>
                  <input
                    type="text"
                    value={marginOverrideReason}
                    onChange={(e) => setMarginOverrideReason(e.target.value)}
                    placeholder="Optional override justification"
                    data-testid="coupon-margin-override-reason"
                    className="w-full text-xs border border-stone-300 rounded px-3 py-1.5 bg-white"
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
