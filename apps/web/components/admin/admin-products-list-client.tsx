'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { SafeImage } from '@/components/safe-image';
import { humanizeProductStatus } from '@/lib/human-labels';
import { AdminResponsiveTable, TruncatedCell } from '@/components/admin/admin-responsive-table';

export interface AdminProductRow {
  id: string;
  name: string;
  slug: string;
  sku: string;
  pricePaise: number;
  compareAtPricePaise: number | null;
  costPricePaise?: number | null;
  status: string;
  isTest?: boolean;
  codEligibility: string;
  categoryId: string | null;
  categoryName: string;
  photoCount: number;
  thumbUrl: string | null;
  variantCount: number;
  totalStock: number;
}

export function AdminProductsListClient({
  initialProducts,
  categories,
  canSeeCost = false,
  initialMissingCost = false,
  initialSearch = '',
}: {
  initialProducts: AdminProductRow[];
  categories: { id: string; name: string }[];
  canSeeCost?: boolean;
  initialMissingCost?: boolean;
  initialSearch?: string;
}) {
  const [products, setProducts] = useState<AdminProductRow[]>(initialProducts);
  const [search, setSearch] = useState(initialSearch);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [photoFilter, setPhotoFilter] = useState('ALL');
  const [codFilter, setCodFilter] = useState('ALL');
  const [costFilter, setCostFilter] = useState<'ALL' | 'MISSING' | 'SET'>(
    initialMissingCost && canSeeCost ? 'MISSING' : 'ALL'
  );
  const [showTestData, setShowTestData] = useState(false);
  const [cogsDrawerOpen, setCogsDrawerOpen] = useState(false);
  const [cogsDrafts, setCogsDrafts] = useState<Record<string, string>>({});
  const [savingCogsId, setSavingCogsId] = useState<string | null>(null);
  const [quickEditId, setQuickEditId] = useState<string | null>(null);
  const [quickPriceRupees, setQuickPriceRupees] = useState('');
  const [quickStatus, setQuickStatus] = useState('PUBLISHED');
  const [openMoreId, setOpenMoreId] = useState<string | null>(null);
  const [testModalTarget, setTestModalTarget] = useState<AdminProductRow | null>(null);
  const [testReason, setTestReason] = useState('');
  const [testConfirmed, setTestConfirmed] = useState(false);
  const [needsVerifiedConfirm, setNeedsVerifiedConfirm] = useState<number>(0);
  const [verifiedConfirmed, setVerifiedConfirmed] = useState(false);
  const [submittingTestFlag, setSubmittingTestFlag] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = products.filter((p) => {
    if (!showTestData && p.isTest) return false;
    if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
    if (categoryFilter !== 'ALL' && p.categoryId !== categoryFilter) return false;
    if (photoFilter === 'MISSING' && p.photoCount > 0) return false;
    if (photoFilter === 'READY' && p.photoCount === 0) return false;
    if (codFilter !== 'ALL' && p.codEligibility !== codFilter) return false;
    if (canSeeCost && costFilter === 'MISSING' && p.costPricePaise != null) return false;
    if (canSeeCost && costFilter === 'SET' && p.costPricePaise == null) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (!`${p.name} ${p.sku} ${p.slug}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const missingCostCount = canSeeCost
    ? products.filter((p) => !p.isTest && p.costPricePaise == null && p.status !== 'ARCHIVED').length
    : 0;

  const handleSaveSingleCost = async (p: AdminProductRow) => {
    if (!canSeeCost) return;
    const raw = (cogsDrafts[p.id] ?? '').trim();
    const rupees = parseFloat(raw);
    if (!Number.isFinite(rupees) || rupees < 0) {
      setError(`Enter a valid non-negative cost in ₹ for "${p.name}".`);
      return;
    }
    const nextCostPaise = Math.round(rupees * 100);
    setSavingCogsId(p.id);
    setError(null);
    try {
      const res = await fetch(`/api/admin/catalog/products/${p.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ costPricePaise: nextCostPaise }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Could not update product cost price.');
        return;
      }
      setProducts((prev) =>
        prev.map((item) => (item.id === p.id ? { ...item, costPricePaise: nextCostPaise } : item))
      );
      setFeedback(`Updated cost price for "${p.name}" to ₹${rupees.toLocaleString('en-IN')}.`);
    } catch {
      setError('Network error saving cost price.');
    } finally {
      setSavingCogsId(null);
    }
  };

  const handleDuplicate = async (id: string) => {
    setError(null);
    setFeedback(null);
    const res = await fetch(`/api/admin/catalog/products/${id}/duplicate`, { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Duplicate failed');
      return;
    }
    setFeedback(`Duplicated as "${data.product.name}" (DRAFT).`);
    window.location.reload();
  };

  const handleQuickSave = async (id: string) => {
    setError(null);
    setFeedback(null);
    const pricePaise = Math.round((parseFloat(quickPriceRupees) || 0) * 100);
    const res = await fetch(`/api/admin/catalog/products/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pricePaise, status: quickStatus }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Quick edit failed');
      return;
    }
    setProducts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, pricePaise, status: quickStatus } : p))
    );
    setQuickEditId(null);
    setFeedback('Product updated.');
  };

  const openTestFlagModal = (row: AdminProductRow) => {
    setOpenMoreId(null);
    setTestModalTarget(row);
    setTestReason('');
    setTestConfirmed(false);
    setNeedsVerifiedConfirm(0);
    setVerifiedConfirmed(false);
  };

  const handleConfirmTestFlag = async () => {
    if (!testModalTarget) return;
    setError(null);
    setSubmittingTestFlag(true);
    try {
      const nextIsTest = !Boolean(testModalTarget.isTest);
      const res = await fetch(`/api/admin/catalog/products/${testModalTarget.id}/test-flag`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isTest: nextIsTest,
          reason: testReason.trim(),
          confirmed: testConfirmed,
          confirmVerifiedOrders: verifiedConfirmed,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 409 && data.requiresVerifiedOrderConfirmation) {
        setNeedsVerifiedConfirm(Number(data.verifiedOrderCount || 1));
        setSubmittingTestFlag(false);
        return;
      }
      if (!res.ok) {
        setError(data.error || 'Could not update test product flag.');
        setSubmittingTestFlag(false);
        return;
      }
      setProducts((prev) =>
        prev.map((item) => (item.id === testModalTarget.id ? { ...item, isTest: nextIsTest } : item))
      );
      setFeedback(
        nextIsTest
          ? `Marked "${testModalTarget.name}" as a test product.`
          : `Unmarked "${testModalTarget.name}" from test products.`
      );
      setTestModalTarget(null);
    } catch {
      setError('Network error while updating test flag.');
    } finally {
      setSubmittingTestFlag(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 bg-white p-4 rounded-xl border border-stone-200 items-center">
        <input
          type="search"
          data-testid="products-search-input"
          aria-label="Search products"
          placeholder="Search name, SKU, slug..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="px-3 py-2 text-xs border border-stone-300 rounded-lg min-h-[40px]"
        />
        <select
          aria-label="Filter by status"
          data-testid="products-status-filter"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white min-h-[40px]"
        >
          <option value="ALL">All Statuses</option>
          <option value="PUBLISHED">Published</option>
          <option value="DRAFT">Draft / Unlisted</option>
          <option value="ARCHIVED">Archived</option>
        </select>
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white min-h-[40px]"
        >
          <option value="ALL">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          aria-label="Filter by photos"
          value={photoFilter}
          onChange={(e) => setPhotoFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white min-h-[40px]"
        >
          <option value="ALL">All Photos</option>
          <option value="MISSING">Missing Photos</option>
          <option value="READY">Has Photos</option>
        </select>
        <select
          aria-label="Filter by COD rule"
          value={codFilter}
          onChange={(e) => setCodFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white min-h-[40px]"
        >
          <option value="ALL">All COD Rules</option>
          <option value="INHERIT">COD Inherit</option>
          <option value="ALLOWED">COD Allowed</option>
          <option value="BLOCKED">COD Blocked</option>
        </select>
        {canSeeCost && (
          <select
            aria-label="Filter by cost price"
            data-testid="products-cost-filter"
            value={costFilter}
            onChange={(e) => setCostFilter(e.target.value as 'ALL' | 'MISSING' | 'SET')}
            className="px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white min-h-[40px]"
          >
            <option value="ALL">All Cost Status</option>
            <option value="MISSING">Cost Missing ({missingCostCount})</option>
            <option value="SET">Cost Recorded</option>
          </select>
        )}
        <div className="flex flex-wrap items-center gap-2 lg:col-span-6 justify-between pt-1">
          <label className="inline-flex items-center gap-2 min-h-[40px] px-3 py-2 rounded-lg border border-stone-200 bg-stone-50 text-xs font-medium text-stone-800 cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={showTestData}
              onChange={(e) => setShowTestData(e.target.checked)}
              data-testid="toggle-show-test-products"
              className="h-4 w-4 rounded border-stone-300 text-brand-maroon"
            />
            <span>Show test data</span>
          </label>
          {canSeeCost && (
            <button
              type="button"
              data-testid="open-cogs-quick-entry-btn"
              onClick={() => {
                const init: Record<string, string> = {};
                for (const pr of products) {
                  init[pr.id] = pr.costPricePaise != null ? String(Math.round(pr.costPricePaise / 100)) : '';
                }
                setCogsDrafts(init);
                setCogsDrawerOpen(true);
              }}
              className="min-h-[40px] px-3.5 py-2 rounded-lg border border-brand-maroon/30 bg-brand-cream/60 text-brand-maroon hover:bg-brand-cream text-xs font-semibold"
            >
              Cost Prices Quick-Entry ({missingCostCount} missing)
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-xs">
          {feedback}
        </div>
      )}
      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-lg text-xs">
          {error}
        </div>
      )}

      <AdminResponsiveTable
        tableId="admin-products"
        caption="Atelier bangle catalogue"
        rows={filtered}
        getRowId={(p) => p.id}
        emptyText="No matching products found."
        tableTestId="admin-products-table"
        columns={[
          {
            key: 'piece',
            header: 'Piece',
            priority: 'primary',
            locked: true,
            stickyLeft: true,
            renderCell: (p) => (
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded bg-stone-100 border border-stone-200 overflow-hidden flex-shrink-0">
                  <SafeImage
                    src={p.thumbUrl || undefined}
                    alt={p.name}
                    width={40}
                    height={40}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <TruncatedCell
                    text={p.name}
                    maxWidthClass="max-w-[200px]"
                    className="font-semibold text-stone-900 leading-tight"
                  />
                  <span className="text-[11px] text-stone-500">{p.variantCount} variant(s)</span>
                </div>
              </div>
            ),
          },
          {
            key: 'sku',
            header: 'SKU',
            priority: 'secondary',
            cellClassName: 'font-mono text-stone-600 whitespace-nowrap',
            renderCell: (p) => p.sku || '—',
          },
          {
            key: 'photos',
            header: 'Photos',
            priority: 'primary',
            cellClassName: 'whitespace-nowrap',
            renderCell: (p) =>
              p.photoCount === 0 ? (
                <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 font-semibold text-[11px]">
                  Missing photo (0)
                </span>
              ) : p.photoCount < 2 ? (
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold text-[11px]">
                  Needs angles (1)
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold text-[11px]">
                  {p.photoCount} photos
                </span>
              ),
          },
          {
            key: 'category',
            header: 'Category',
            priority: 'secondary',
            cellClassName: 'whitespace-nowrap',
            renderCell: (p) => p.categoryName,
          },
          {
            key: 'price',
            header: 'Selling Price',
            priority: 'primary',
            cellClassName: 'font-semibold text-stone-900 whitespace-nowrap',
            renderCell: (p) =>
              quickEditId === p.id ? (
                <input
                  type="number"
                  value={quickPriceRupees}
                  onChange={(e) => setQuickPriceRupees(e.target.value)}
                  className="w-24 px-2 py-1 border border-brand-maroon rounded text-xs"
                />
              ) : (
                `₹${(p.pricePaise / 100).toLocaleString('en-IN')}`
              ),
          },
          {
            key: 'stock',
            header: 'Available Stock',
            priority: 'primary',
            cellClassName: 'font-semibold whitespace-nowrap',
            renderCell: (p) => `${p.totalStock} units`,
          },
          {
            key: 'status',
            header: 'Status',
            priority: 'primary',
            cellClassName: 'whitespace-nowrap',
            renderCell: (p) =>
              quickEditId === p.id ? (
                <select
                  value={quickStatus}
                  onChange={(e) => setQuickStatus(e.target.value)}
                  className="px-2 py-1 border border-brand-maroon rounded text-xs bg-white"
                >
                  <option value="PUBLISHED">Published</option>
                  <option value="DRAFT">Draft</option>
                  <option value="ARCHIVED">Archived</option>
                </select>
              ) : (
                <>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                      p.status === 'PUBLISHED'
                        ? 'bg-emerald-100 text-emerald-800'
                        : p.status === 'DRAFT'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-stone-100 text-stone-700'
                    }`}
                  >
                    {humanizeProductStatus(p.status)}
                  </span>
                  {p.isTest && (
                    <span
                      data-testid={`product-test-badge-${p.id}`}
                      className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold uppercase"
                    >
                      TEST
                    </span>
                  )}
                </>
              ),
          },
          {
            key: 'actions',
            header: 'Actions',
            priority: 'primary',
            locked: true,
            alignRight: true,
            cellClassName: 'space-x-2 whitespace-nowrap',
            renderCell: (p) =>
              quickEditId === p.id ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleQuickSave(p.id)}
                    className="text-emerald-700 font-semibold hover:underline"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickEditId(null)}
                    className="text-stone-600 hover:underline"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid={`quick-edit-btn-${p.id}`}
                    onClick={() => {
                      setQuickEditId(p.id);
                      setQuickPriceRupees(String(p.pricePaise / 100));
                      setQuickStatus(p.status);
                    }}
                    className="text-stone-700 hover:underline font-medium"
                  >
                    Quick Edit
                  </button>
                  <span className="text-stone-300">&bull;</span>
                  <button
                    type="button"
                    data-testid={`duplicate-product-btn-${p.id}`}
                    onClick={() => handleDuplicate(p.id)}
                    className="text-stone-700 hover:underline font-medium"
                  >
                    Duplicate
                  </button>
                  <span className="text-stone-300">&bull;</span>
                  <Link href={`/admin/products/${p.id}`} className="text-brand-maroon hover:underline font-semibold">
                    Edit
                  </Link>
                  <span className="text-stone-300">&bull;</span>
                  <div className="relative inline-block">
                    <button
                      type="button"
                      data-testid={`product-more-actions-${p.id}`}
                      onClick={() => setOpenMoreId((prev) => (prev === p.id ? null : p.id))}
                      className="text-stone-700 hover:underline font-medium"
                    >
                      More
                    </button>
                    {openMoreId === p.id && (
                      <div className="absolute right-0 mt-1 w-44 bg-white border border-stone-200 rounded-lg shadow-lg z-20 py-1 text-left">
                        <button
                          type="button"
                          data-testid={`product-test-flag-btn-${p.id}`}
                          onClick={() => openTestFlagModal(p)}
                          className="w-full px-3 py-2 text-xs text-stone-800 hover:bg-stone-50 text-left font-medium"
                        >
                          {p.isTest ? 'Unmark Test Product' : 'Mark as Test Product'}
                        </button>
                      </div>
                    )}
                  </div>
                </>
              ),
          },
        ]}
      />

      {testModalTarget && (
        <div
          data-testid="test-flag-modal"
          className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-xl border border-stone-200 shadow-2xl max-w-md w-full p-6 space-y-4">
            <h2 className="font-serif text-lg font-bold text-stone-900">
              {testModalTarget.isTest ? 'Unmark Test Product' : 'Mark Product as Studio Test'}
            </h2>
            <p className="text-xs text-stone-700 leading-relaxed">
              {testModalTarget.isTest
                ? `"${testModalTarget.name}" will return to normal catalogue views and operational metrics.`
                : `"${testModalTarget.name}" will be hidden from the storefront and future orders placed with it will automatically be tagged as test orders.`}
            </p>
            <div>
              <label className="block text-xs font-semibold text-stone-800 mb-1">
                Audit Reason *
              </label>
              <input
                type="text"
                value={testReason}
                onChange={(e) => setTestReason(e.target.value)}
                data-testid="test-flag-reason-input"
                placeholder="e.g. Internal QA / payment verification SKU"
                className="w-full px-3 py-2 border border-stone-300 rounded-lg text-xs"
              />
            </div>
            <label className="flex items-start gap-2 text-xs text-stone-800 cursor-pointer">
              <input
                type="checkbox"
                checked={testConfirmed}
                onChange={(e) => setTestConfirmed(e.target.checked)}
                data-testid="test-flag-confirm-checkbox"
                className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-maroon"
              />
              <span>Confirm updating test visibility and writing an audit log entry.</span>
            </label>
            {needsVerifiedConfirm > 0 && (
              <div
                data-testid="verified-orders-extra-warning"
                className="p-3 bg-amber-50 border border-amber-300 rounded-lg space-y-2 text-xs text-amber-950"
              >
                <p className="font-semibold">
                  Warning: This product is referenced by {needsVerifiedConfirm} verified paid order(s).
                </p>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={verifiedConfirmed}
                    onChange={(e) => setVerifiedConfirmed(e.target.checked)}
                    data-testid="test-flag-verified-confirm-checkbox"
                    className="mt-0.5 h-4 w-4 rounded border-amber-400 text-brand-maroon"
                  />
                  <span>I confirm keeping historical verified orders intact while flagging this SKU as test.</span>
                </label>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
              <button
                type="button"
                onClick={() => setTestModalTarget(null)}
                className="px-4 py-2 rounded-lg border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingTestFlag}
                data-testid="test-flag-submit-btn"
                onClick={handleConfirmTestFlag}
                className="px-4 py-2 rounded-lg bg-brand-maroon hover:bg-brand-deepMaroon text-white text-xs font-semibold disabled:opacity-50"
              >
                {submittingTestFlag ? 'Saving...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {cogsDrawerOpen && canSeeCost && (
        <div
          data-testid="cogs-quick-entry-modal"
          className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-xl border border-stone-200 shadow-2xl max-w-2xl w-full p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <div>
                <h2 className="font-serif text-lg font-bold text-stone-900">Cost Prices Quick-Entry (COGS)</h2>
                <p className="text-xs text-stone-600 mt-0.5">
                  Internal atelier unit cost per piece (₹). Saved edits are immediately audit-logged and unlock live margin analytics.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCogsDrawerOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                Close
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-stone-100 flex-1 pr-1">
              {[...products]
                .filter((p) => !p.isTest && p.status !== 'ARCHIVED')
                .sort((a, b) => Number(a.costPricePaise != null) - Number(b.costPricePaise != null))
                .map((p) => (
                  <div key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="font-semibold text-stone-900 block truncate">{p.name}</span>
                      <span className="text-[11px] text-stone-500 font-mono">
                        Sell ₹{(p.pricePaise / 100).toLocaleString('en-IN')} · {p.costPricePaise == null ? 'Missing Cost' : `Saved Cost ₹${(p.costPricePaise / 100).toLocaleString('en-IN')}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0"
                        step="1"
                        placeholder="Cost ₹"
                        data-testid={`quick-cost-input-${p.id}`}
                        value={cogsDrafts[p.id] ?? ''}
                        onChange={(e) => setCogsDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                        className="w-24 px-2.5 py-1.5 border border-stone-300 rounded text-xs"
                      />
                      <button
                        type="button"
                        disabled={savingCogsId === p.id}
                        data-testid={`quick-cost-save-${p.id}`}
                        onClick={() => handleSaveSingleCost(p)}
                        className="px-3 py-1.5 rounded bg-brand-maroon hover:bg-brand-deepMaroon text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {savingCogsId === p.id ? 'Saving...' : 'Save'}
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
