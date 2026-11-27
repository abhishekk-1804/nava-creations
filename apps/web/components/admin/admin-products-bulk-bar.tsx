'use client';

import React, { useState } from 'react';

export function AdminProductsBulkBar({
  products,
}: {
  products: { id: string; name: string; pricePaise: number; status: string }[];
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [percentChange, setPercentChange] = useState('10');
  const [preview, setPreview] = useState<{ id: string; name: string; beforePaise: number; afterPaise: number }[] | null>(null);
  const [requiresReauth, setRequiresReauth] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleAll = () => {
    if (selectedIds.length === products.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(products.map((p) => p.id));
    }
  };

  const runBulk = async (action: 'publish' | 'archive') => {
    setError(null);
    setMessage(null);
    const res = await fetch('/api/admin/catalog/products/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, productIds: selectedIds }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Bulk action failed');
      return;
    }
    setMessage(`Updated ${data.updatedCount} product(s).`);
    window.location.reload();
  };

  const previewPriceAdjust = async () => {
    setError(null);
    setMessage(null);
    const res = await fetch('/api/admin/catalog/products/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'price_adjust',
        productIds: selectedIds,
        percentChange: Number(percentChange),
        preview: true,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error || 'Preview failed');
      return;
    }
    setPreview(data.preview || []);
    setRequiresReauth(Boolean(data.requiresReauth));
  };

  const applyPriceAdjust = async () => {
    setError(null);
    setMessage(null);
    if (requiresReauth && reauthPassword.trim()) {
      const rRes = await fetch('/api/admin/reauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: reauthPassword }),
      });
      if (!rRes.ok) {
        const rErr = await rRes.json().catch(() => ({}));
        setError(rErr.error || 'Password re-authentication failed');
        return;
      }
    }
    const res = await fetch('/api/admin/catalog/products/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'price_adjust',
        productIds: selectedIds,
        percentChange: Number(percentChange),
        preview: false,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.message || data.error || 'Price update failed');
      return;
    }
    setPreview(null);
    setMessage(`Adjusted prices for ${data.updatedCount} product(s).`);
    window.location.reload();
  };

  const exportCsv = async () => {
    setError(null);
    const res = await fetch('/api/admin/catalog/products/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'export_csv', productIds: selectedIds }),
    });
    if (!res.ok) {
      setError('CSV export failed');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nava-products-export.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white rounded-xl border border-stone-200 p-4 shadow-sm space-y-3" data-testid="admin-products-bulk-bar">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleAll}
            className="px-3 py-1.5 border border-stone-300 rounded font-medium text-stone-700 hover:bg-stone-50"
          >
            {selectedIds.length === products.length ? 'Clear Selection' : `Select All (${products.length})`}
          </button>
          <span className="text-stone-500">{selectedIds.length} selected</span>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => runBulk('publish')}
            className="px-3 py-1.5 bg-emerald-700 text-white rounded font-semibold disabled:opacity-40"
          >
            Publish
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => runBulk('archive')}
            className="px-3 py-1.5 bg-stone-700 text-white rounded font-semibold disabled:opacity-40"
          >
            Archive
          </button>
          <div className="flex items-center gap-1.5">
            <input
              type="number"
              value={percentChange}
              onChange={(e) => setPercentChange(e.target.value)}
              className="w-16 px-2 py-1 border border-stone-300 rounded text-xs"
              aria-label="Bulk price percentage change"
            />
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={previewPriceAdjust}
              className="px-3 py-1.5 border border-brand-maroon text-brand-maroon rounded font-semibold disabled:opacity-40"
            >
              Preview % Price Change
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={exportCsv}
          className="px-3 py-1.5 border border-stone-300 rounded font-semibold text-stone-700 hover:bg-stone-50"
        >
          Export CSV
        </button>
      </div>

      {error && <p className="text-xs text-red-700">{error}</p>}
      {message && <p className="text-xs text-emerald-700">{message}</p>}

      {preview && preview.length > 0 && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded space-y-2 text-xs">
          <div className="font-semibold text-amber-900">
            Price Adjustment Preview ({percentChange}%){requiresReauth ? ' — >25% change requires SUPER_ADMIN password re-auth' : ''}
          </div>
          <ul className="space-y-1 max-h-32 overflow-y-auto">
            {preview.map((item) => (
              <li key={item.id} className="flex justify-between">
                <span>{item.name}</span>
                <span>
                  Rs.{(item.beforePaise / 100).toFixed(0)} -&gt; Rs.{(item.afterPaise / 100).toFixed(0)}
                </span>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-2 pt-1">
            {requiresReauth && (
              <input
                type="password"
                placeholder="Confirm SUPER_ADMIN password"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                className="px-2.5 py-1.5 border border-amber-300 rounded bg-white text-xs"
              />
            )}
            <button
              type="button"
              onClick={applyPriceAdjust}
              className="px-3 py-1.5 bg-brand-maroon text-white rounded font-semibold"
            >
              Confirm Price Update
            </button>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="px-3 py-1.5 border border-stone-300 rounded"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
