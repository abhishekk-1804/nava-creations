'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { SafeImage } from '@/components/safe-image';
import { humanizeProductStatus } from '@/lib/human-labels';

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

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse" data-testid="admin-products-table">
            <thead>
              <tr className="bg-stone-50 text-stone-700 font-semibold border-b border-stone-200">
                <th className="p-3.5">Piece</th>
                <th className="p-3.5">SKU</th>
                <th className="p-3.5">Photos</th>
                <th className="p-3.5">Category</th>
                <th className="p-3.5">Selling Price</th>
                <th className="p-3.5">Available Stock</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 text-stone-700">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-stone-500">
                    No matching products found.
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="hover:bg-stone-50/70 transition-colors">
                    <td className="p-3.5">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded bg-stone-100 border border-stone-200 overflow-hidden flex-shrink-0">
                          <SafeImage
                            src={p.thumbUrl || undefined}
                            alt={p.name}
                            width={40}
                            height={40}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div>
                          <span className="font-semibold text-stone-900 block leading-tight">{p.name}</span>
                          <span className="text-[11px] text-stone-500">{p.variantCount} variant(s)</span>
                        </div>
                      </div>
                    </td>
                    <td className="p-3.5 font-mono text-stone-600">{p.sku || '—'}</td>
                    <td className="p-3.5">
                      {p.photoCount === 0 ? (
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
                      )}
                    </td>
                    <td className="p-3.5">{p.categoryName}</td>
                    <td className="p-3.5 font-semibold text-stone-900">
                      {quickEditId === p.id ? (
                        <input
                          type="number"
                          value={quickPriceRupees}
                          onChange={(e) => setQuickPriceRupees(e.target.value)}
                          className="w-24 px-2 py-1 border border-brand-maroon rounded text-xs"
                        />
                      ) : (
                        `₹${(p.pricePaise / 100).toLocaleString('en-IN')}`
                      )}
                    </td>
                    <td className="p-3.5 font-semibold">{p.totalStock} units</td>
                    <td className="p-3.5">
                      {quickEditId === p.id ? (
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
                      )}
                    </td>
                    <td className="p-3.5 text-right space-x-2 whitespace-nowrap">
                      {quickEditId === p.id ? (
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
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
