'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { RefreshCwIcon, CheckIcon, AlertCircleIcon } from '@/components/admin-icons';

export interface AdminInventoryItem {
  id: string;
  productName: string;
  productSlug?: string;
  isMadeToOrder?: boolean;
  size: string | null;
  sku: string;
  availableQty: number;
  reservedQty: number;
  safetyStock: number;
  lowStockThreshold?: number;
}

export default function AdminInventoryPage({
  initialItems = [],
  adminRole = 'STORE_MANAGER',
}: {
  initialItems?: AdminInventoryItem[];
  adminRole?: string;
}) {
  const [items, setItems] = useState<AdminInventoryItem[]>(initialItems);
  const [stockFilter, setStockFilter] = useState<'ALL' | 'LOW' | 'OUT'>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [newStock, setNewStock] = useState<number>(0);
  const [newThreshold, setNewThreshold] = useState<number>(3);
  const [adjustReason, setAdjustReason] = useState<string>('Physical stock count');
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canEdit = adminRole !== 'ORDER_OPERATOR';

  const handleUpdate = async (id: string) => {
    setErrorMessage(null);
    setUpdateMessage(null);

    try {
      const res = await fetch(`/api/admin/inventory/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          availableQty: newStock,
          lowStockThreshold: newThreshold,
          reason: adjustReason.trim() || 'Manual stock adjustment',
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 401) {
          throw new Error('Authentication required. Please log in at /admin/login.');
        }
        if (res.status === 403) {
          throw new Error('Forbidden: Insufficient inventory operator permissions.');
        }
        if (res.status === 404) {
          throw new Error('Variant not found in inventory.');
        }
        if (res.status === 422 || res.status === 400) {
          throw new Error(data.error || 'Validation error: Invalid stock quantity.');
        }
        if (res.status === 503) {
          throw new Error('Database service unavailable: Inventory update cannot be persisted.');
        }
        throw new Error(data.error || `Update failed (${res.status})`);
      }

      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, availableQty: newStock, lowStockThreshold: newThreshold }
            : item
        )
      );

      setEditingId(null);
      setUpdateMessage(`Inventory updated for variant ${id}`);
      setTimeout(() => setUpdateMessage(null), 3000);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Inventory update failed');
    }
  };

  const lowCount = items.filter((item) => {
    if (item.isMadeToOrder) return false;
    const sellable = Math.max(0, item.availableQty - item.reservedQty - item.safetyStock);
    const thresh = item.lowStockThreshold ?? 3;
    return sellable > 0 && sellable <= thresh;
  }).length;
  const outCount = items.filter((item) => {
    if (item.isMadeToOrder) return false;
    const sellable = Math.max(0, item.availableQty - item.reservedQty - item.safetyStock);
    return sellable === 0;
  }).length;

  const filteredItems = items.filter((item) => {
    const sellable = Math.max(0, item.availableQty - item.reservedQty - item.safetyStock);
    const thresh = item.lowStockThreshold ?? 3;
    if (stockFilter === 'LOW' && (item.isMadeToOrder || !(sellable > 0 && sellable <= thresh))) return false;
    if (stockFilter === 'OUT' && (item.isMadeToOrder || sellable !== 0)) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return `${item.productName} ${item.sku} ${item.size || ''}`.toLowerCase().includes(q);
    }
    return true;
  });

  const handleExportCsv = () => {
    const header = ['Piece', 'Size', 'SKU', 'Available', 'Reserved', 'Safety Buffer', 'Low-Stock Threshold', 'Made-to-Order'];
    const lines = [
      header.join(','),
      ...filteredItems.map((i) =>
        [
          `"${i.productName.replace(/"/g, '""')}"`,
          `"${i.size || ''}"`,
          `"${i.sku}"`,
          i.availableQty,
          i.reservedQty,
          i.safetyStock,
          i.lowStockThreshold ?? 3,
          i.isMadeToOrder ? 'YES' : 'NO',
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nava-inventory.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
            Workshop Inventory &amp; Stock
          </h1>
          <p className="text-xs text-stone-600 mt-1">
            Live database stock across Bengaluru atelier variants and bangle sizes. Zero-stock sizes are disabled automatically on product pages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search piece or SKU..."
            aria-label="Search inventory"
            data-testid="inventory-search-input"
            className="min-h-[44px] px-3 py-2 text-xs border border-stone-300 rounded-lg bg-white text-stone-900"
          />
          <button
            type="button"
            data-testid="inventory-filter-all"
            onClick={() => setStockFilter('ALL')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold min-h-[44px] ${
              stockFilter === 'ALL'
                ? 'bg-brand-maroon text-white'
                : 'bg-white border border-stone-200 text-stone-700'
            }`}
          >
            All ({items.length})
          </button>
          <button
            type="button"
            data-testid="inventory-filter-low"
            onClick={() => setStockFilter('LOW')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold min-h-[44px] ${
              stockFilter === 'LOW'
                ? 'bg-amber-600 text-white'
                : 'bg-amber-50 border border-amber-200 text-amber-900'
            }`}
          >
            Low Stock ({lowCount})
          </button>
          <button
            type="button"
            data-testid="inventory-filter-out"
            onClick={() => setStockFilter('OUT')}
            className={`px-3 py-2 rounded-lg text-xs font-semibold min-h-[44px] ${
              stockFilter === 'OUT'
                ? 'bg-red-700 text-white'
                : 'bg-red-50 border border-red-200 text-red-900'
            }`}
          >
            Sold Out ({outCount})
          </button>
          <button
            type="button"
            data-testid="inventory-export-csv-btn"
            onClick={handleExportCsv}
            className="px-3 py-2 rounded-lg text-xs font-semibold min-h-[44px] bg-white border border-stone-300 text-stone-800 hover:bg-stone-50"
          >
            Export CSV
          </button>
        </div>
      </div>

      {updateMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg text-xs flex items-center gap-2">
          <CheckIcon className="w-4 h-4 flex-shrink-0" />
          <span>{updateMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs flex items-center gap-2">
          <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Inventory Cards (Mobile) + Table (Desktop) */}
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse" data-testid="admin-inventory-table">
            <thead>
              <tr className="bg-stone-50 text-stone-700 font-semibold border-b border-stone-200">
                <th className="p-3.5">Piece Name</th>
                <th className="p-3.5">Bangle Size</th>
                <th className="p-3.5">Variant SKU</th>
                <th className="p-3.5">Available Stock</th>
                <th className="p-3.5">Reserved</th>
                <th className="p-3.5">Safety Buffer</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Quick Stock Update</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 text-stone-700">
              {filteredItems.map((item) => {
                const sellable = Math.max(0, item.availableQty - item.reservedQty - item.safetyStock);
                const isEditing = editingId === item.id;

                return (
                  <tr key={item.id} className="hover:bg-stone-50/70 transition-colors">
                    <td className="p-3.5 font-medium text-stone-900">
                      {item.productSlug ? (
                        <Link href={`/products/${item.productSlug}`} className="hover:underline text-stone-900">
                          {item.productName}
                        </Link>
                      ) : (
                        item.productName
                      )}
                    </td>
                    <td className="p-3.5">
                      <span className="px-2 py-0.5 rounded bg-brand-cream text-stone-800 font-semibold">
                        {item.size ? `Size ${item.size}` : 'Standard'}
                      </span>
                    </td>
                    <td className="p-3.5 font-mono text-stone-600">{item.sku}</td>

                    <td className="p-3.5 font-semibold text-stone-900">
                      {isEditing ? (
                        <input
                          type="number"
                          min="0"
                          value={newStock}
                          onChange={(e) => setNewStock(parseInt(e.target.value, 10) || 0)}
                          className="w-20 px-2 py-1 text-xs border border-brand-maroon rounded"
                          autoFocus
                        />
                      ) : (
                        <span>{item.availableQty} units</span>
                      )}
                    </td>

                    <td className="p-3.5 text-stone-600">{item.reservedQty}</td>
                    <td className="p-3.5 text-stone-600">{item.safetyStock}</td>

                    <td className="p-3.5 text-stone-600">
                      {item.isMadeToOrder ? (
                        <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-800 text-xs font-semibold">
                          Made-to-Order
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-semibold ${
                            sellable === 0
                              ? 'bg-red-100 text-red-800'
                              : sellable <= (item.lowStockThreshold ?? 3)
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {sellable === 0
                            ? 'Sold Out'
                            : sellable <= (item.lowStockThreshold ?? 3)
                            ? 'Low Stock'
                            : 'Optimal'}
                        </span>
                      )}
                    </td>

                    <td className="p-3.5 text-right">
                      {isEditing ? (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <input
                            type="number"
                            min="0"
                            aria-label="Low stock threshold"
                            title="Low stock threshold"
                            value={newThreshold}
                            onChange={(e) => setNewThreshold(parseInt(e.target.value, 10) || 0)}
                            className="w-16 px-2 py-1 text-xs border border-stone-300 rounded"
                          />
                          <input
                            type="text"
                            aria-label="Adjustment reason"
                            placeholder="Reason..."
                            value={adjustReason}
                            onChange={(e) => setAdjustReason(e.target.value)}
                            className="w-32 px-2 py-1 text-xs border border-stone-300 rounded"
                          />
                          <button
                            type="button"
                            onClick={() => handleUpdate(item.id)}
                            className="px-2.5 py-1 bg-brand-maroon text-white rounded text-xs font-semibold hover:bg-brand-deepMaroon"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2 py-1 border border-stone-300 rounded text-xs hover:bg-stone-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => {
                            setEditingId(item.id);
                            setNewStock(item.availableQty);
                            setNewThreshold(item.lowStockThreshold ?? 3);
                            setAdjustReason('Physical stock count');
                          }}
                          className="text-brand-maroon hover:underline font-semibold inline-flex items-center gap-1 ml-auto disabled:opacity-40"
                        >
                          <RefreshCwIcon className="w-3.5 h-3.5" />
                          <span>Adjust</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="md:hidden divide-y divide-stone-100" data-testid="inventory-mobile-cards">
          {filteredItems.map((item) => {
            const sellable = Math.max(0, item.availableQty - item.reservedQty - item.safetyStock);
            const isEditing = editingId === item.id;
            return (
              <div key={item.id} className="p-4 space-y-2.5 bg-white">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-medium text-sm text-stone-900 block">{item.productName}</span>
                    <span className="text-xs font-mono text-stone-600 block">{item.sku}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-semibold flex-shrink-0 ${
                      sellable === 0
                        ? 'bg-red-100 text-red-800'
                        : sellable <= 3
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {sellable === 0 ? 'Sold Out' : sellable <= 3 ? 'Low Stock' : 'Optimal'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-stone-700">
                  <span className="px-2 py-0.5 rounded bg-brand-cream text-stone-800 font-semibold">
                    {item.size ? `Size ${item.size}` : 'Standard'}
                  </span>
                  <span>Avail: <strong>{item.availableQty}</strong></span>
                  <span>Res: {item.reservedQty}</span>
                  <span>Safe: {item.safetyStock}</span>
                </div>

                {isEditing ? (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="number"
                      min="0"
                      value={newStock}
                      onChange={(e) => setNewStock(parseInt(e.target.value, 10) || 0)}
                      className="min-h-[44px] w-24 px-3 py-2 text-xs border border-brand-maroon rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdate(item.id)}
                      className="min-h-[44px] px-4 py-2 bg-brand-maroon text-white rounded-lg text-xs font-semibold"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => {
                      setEditingId(item.id);
                      setNewStock(item.availableQty);
                    }}
                    className="min-h-[44px] px-3 py-2 border border-stone-300 rounded-lg text-brand-maroon text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <RefreshCwIcon className="w-3.5 h-3.5" />
                    <span>Adjust Stock</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
