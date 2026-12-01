'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';

export function OrderReissuePaymentButton({
  orderId,
  orderNumber,
  canReissue,
  currentSnapshotVpa,
  currentSnapshotVersion,
}: {
  orderId: string;
  orderNumber: string;
  canReissue: boolean;
  currentSnapshotVpa?: string | null;
  currentSnapshotVersion?: number | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('Reissuing instructions to latest verified studio account');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!canReissue) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/orders/${orderId}/reissue-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: reason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ type: 'err', text: data.error || 'Could not reissue instructions.' });
        return;
      }
      setMsg({ type: 'ok', text: data.message || 'Payment instructions reissued cleanly.' });
      setOpen(false);
      router.refresh();
    } catch {
      setMsg({ type: 'err', text: 'Network error while reissuing instructions.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="pt-2 border-t border-stone-100 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600">
        <span>
          Pinned Snapshot: <strong className="font-mono text-stone-800">{currentSnapshotVpa || 'Default'}</strong>
          {currentSnapshotVersion ? ` (v${currentSnapshotVersion})` : ''}
        </span>
        <button
          type="button"
          data-testid="reissue-payment-btn"
          onClick={() => setOpen((v) => !v)}
          className="px-2.5 py-1 rounded border border-brand-maroon/40 text-brand-maroon hover:bg-brand-cream/60 font-semibold"
        >
          Reissue Payment Instructions
        </button>
      </div>
      {msg && (
        <div
          data-testid="reissue-payment-feedback"
          className={`p-2 rounded text-xs ${
            msg.type === 'ok' ? 'bg-emerald-50 text-emerald-900 border border-emerald-200' : 'bg-rose-50 text-rose-900 border border-rose-200'
          }`}
        >
          {msg.text}
        </div>
      )}
      {open && (
        <form onSubmit={handleSubmit} className="p-3 bg-stone-50 border border-stone-200 rounded-lg space-y-2">
          <p className="text-[11px] text-stone-700">
            Reissuing updates <strong>{orderNumber}</strong> to the currently active payment destination and logs an audit entry.
          </p>
          <input
            type="text"
            required
            minLength={5}
            data-testid="reissue-reason-input"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Audit reason (min 5 chars)..."
            className="w-full px-2.5 py-1.5 border border-stone-300 rounded text-xs bg-white"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="px-2.5 py-1 border border-stone-300 rounded text-xs bg-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              data-testid="reissue-confirm-btn"
              className="px-3 py-1 bg-brand-maroon text-white rounded text-xs font-semibold disabled:opacity-50"
            >
              {submitting ? 'Updating...' : 'Confirm Reissue'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
