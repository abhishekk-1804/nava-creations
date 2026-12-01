'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { RefreshCwIcon, CheckIcon, AlertCircleIcon } from '@/components/admin-icons';
import { AdminResponsiveTable, TruncatedCell } from '@/components/admin/admin-responsive-table';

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
  version?: number;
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

  const canEdit = adminRole !== 'ORDER_OPERATOR' && adminRole !== 'SUPPORT_AGENT';

  const handleUpdate = async (id: string, opts?: { delta?: number; reason?: string }) => {
    setErrorMessage(null);
    setUpdateMessage(null);

    const targetItem = items.find((x) => x.id === id);
    const reasonText = (opts?.reason ?? adjustReason).trim();
    if (reasonText.length < 3) {
      setErrorMessage('Please enter an audit reason (minimum 3 characters).');
      return;
    }

    try {
      const payload =
        opts?.delta !== undefined
          ? {
              mode: 'DELTA',
              delta: opts.delta,
              reason: reasonText,
              expectedVersion: targetItem?.version ?? 0,
            }
          : {
              mode: 'SET',
              targetQty: newStock,
              availableQty: newStock,
              lowStockThreshold: newThreshold,
              reason: reasonText,
              expectedVersion: targetItem?.version ?? 0,
            };

      const res = await fetch(`/api/admin/inventory/${id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 409) {
          if (typeof data.currentAvailableQty === 'number') {
            setItems((prev) =>
              prev.map((item) =>
                item.id === id
                  ? {
                      ...item,
                      availableQty: data.currentAvailableQty,
                      reservedQty: data.currentReservedQty ?? item.reservedQty,
                      version: data.currentVersion ?? item.version,
                    }
                  : item
              )
            );
            setNewStock(data.currentAvailableQty);
          }
          throw new Error(
            data.error ||
              'Stock conflict: another session updated this item first. Live stock has been refreshed — review and retry.'
          );
        }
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

      const nextAvail = typeof data.availableQty === 'number' ? data.availableQty : newStock;
      const nextVer = typeof data.version === 'number' ? data.version : (targetItem?.version ?? 0) + 1;

      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, availableQty: nextAvail, version: nextVer, lowStockThreshold: newThreshold }
            : item
        )
      );

      setEditingId(null);
      setUpdateMessage(`Inventory updated for SKU ${targetItem?.sku || id} (${nextAvail} units available).`);
      setTimeout(() => setUpdateMessage(null), 3500);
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
      <AdminResponsiveTable
        tableId="admin-inventory"
        caption="Workshop bangle inventory"
        desktopOnly={true}
        tableTestId="admin-inventory-table"
        rows={filteredItems}
        getRowId={(item) => item.id}
        emptyText="No inventory variants match the selected filter."
        columns={[
          {
            key: 'piece',
            header: 'Piece Name',
            priority: 'primary',
            locked: true,
            stickyLeft: true,
            cellClassName: 'font-medium text-stone-900',
            renderCell: (item) =>
              item.productSlug ? (
                <Link href={`/products/${item.productSlug}`} className="hover:underline text-stone-900">
                  <TruncatedCell text={item.productName} maxWidthClass="max-w-[200px]" />
                </Link>
              ) : (
                <TruncatedCell text={item.productName} maxWidthClass="max-w-[200px]" />
              ),
          },
          {
            key: 'size',
            header: 'Bangle Size',
            priority: 'primary',
            cellClassName: 'whitespace-nowrap',
            renderCell: (item) => (
              <span className="px-2 py-0.5 rounded bg-brand-cream text-stone-800 font-semibold">
                {item.size ? `Size ${item.size}` : 'Standard'}
              </span>
            ),
          },
          {
            key: 'sku',
            header: 'Variant SKU',
            priority: 'secondary',
            cellClassName: 'font-mono text-stone-600 whitespace-nowrap',
            renderCell: (item) => item.sku,
          },
          {
            key: 'available',
            header: 'Available Stock',
            priority: 'primary',
            cellClassName: 'font-semibold text-stone-900 whitespace-nowrap',
            renderCell: (item) =>
              editingId === item.id ? (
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
              ),
          },
          {
            key: 'reserved',
            header: 'Reserved',
            priority: 'secondary',
            cellClassName: 'text-stone-600 whitespace-nowrap',
            renderCell: (item) => item.reservedQty,
          },
          {
            key: 'safety',
            header: 'Safety Buffer',
            priority: 'secondary',
            cellClassName: 'text-stone-600 whitespace-nowrap',
            renderCell: (item) => item.safetyStock,
          },
          {
            key: 'status',
            header: 'Status',
            priority: 'primary',
            cellClassName: 'text-stone-600 whitespace-nowrap',
            renderCell: (item) => {
              const sellable = Math.max(0, item.availableQty - item.reservedQty - item.safetyStock);
              return item.isMadeToOrder ? (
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
              );
            },
          },
          {
            key: 'actions',
            header: 'Quick Stock Update',
            priority: 'primary',
            locked: true,
            alignRight: true,
            cellClassName: 'whitespace-nowrap',
            renderCell: (item) =>
              editingId === item.id ? (
                <div
                  data-testid={`inv-adjust-popover-${item.id}`}
                  className="flex flex-wrap items-center justify-end gap-1.5"
                >
                  <button
                    type="button"
                    data-testid={`inv-minus-one-${item.id}`}
                    onClick={() => handleUpdate(item.id, { delta: -1 })}
                    className="px-2 py-1 min-h-[32px] border border-stone-300 bg-stone-50 hover:bg-stone-100 rounded text-xs font-bold text-stone-800"
                    title="Decrement by 1"
                  >
                    -1
                  </button>
                  <input
                    type="number"
                    min="0"
                    aria-label="Available quantity"
                    data-testid={`inv-qty-input-${item.id}`}
                    value={newStock}
                    onChange={(e) => setNewStock(parseInt(e.target.value, 10) || 0)}
                    className="w-16 px-2 py-1 text-xs border border-brand-maroon rounded font-semibold"
                  />
                  <button
                    type="button"
                    data-testid={`inv-plus-one-${item.id}`}
                    onClick={() => handleUpdate(item.id, { delta: 1 })}
                    className="px-2 py-1 min-h-[32px] border border-stone-300 bg-stone-50 hover:bg-stone-100 rounded text-xs font-bold text-stone-800"
                    title="Increment by 1"
                  >
                    +1
                  </button>
                  <input
                    type="number"
                    min="0"
                    aria-label="Low stock threshold"
                    title="Low stock threshold"
                    value={newThreshold}
                    onChange={(e) => setNewThreshold(parseInt(e.target.value, 10) || 0)}
                    className="w-14 px-2 py-1 text-xs border border-stone-300 rounded"
                  />
                  <input
                    type="text"
                    aria-label="Adjustment reason"
                    data-testid={`inv-reason-input-${item.id}`}
                    placeholder="Reason (required)..."
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    className="w-32 px-2 py-1 text-xs border border-stone-300 rounded"
                  />
                  <button
                    type="button"
                    data-testid={`inv-save-${item.id}`}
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
                  data-testid={`inv-adjust-btn-${item.id}`}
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
              ),
          },
        ]}
      />
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden md:hidden">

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
