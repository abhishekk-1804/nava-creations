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
  status: string;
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
}: {
  initialProducts: AdminProductRow[];
  categories: { id: string; name: string }[];
}) {
  const [products, setProducts] = useState<AdminProductRow[]>(initialProducts);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [photoFilter, setPhotoFilter] = useState('ALL');
  const [codFilter, setCodFilter] = useState('ALL');
  const [quickEditId, setQuickEditId] = useState<string | null>(null);
  const [quickPriceRupees, setQuickPriceRupees] = useState('');
  const [quickStatus, setQuickStatus] = useState('PUBLISHED');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = products.filter((p) => {
    if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
    if (categoryFilter !== 'ALL' && p.categoryId !== categoryFilter) return false;
    if (photoFilter === 'MISSING' && p.photoCount > 0) return false;
    if (photoFilter === 'READY' && p.photoCount === 0) return false;
    if (codFilter !== 'ALL' && p.codEligibility !== codFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (!`${p.name} ${p.sku} ${p.slug}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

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

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 bg-white p-4 rounded-xl border border-stone-200">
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
                </>
              ),
          },
        ]}
      />
    </div>
  );
}
