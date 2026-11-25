'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { OrderDto } from '@/lib/order-service';
import { AlertCircleIcon } from '@/components/admin-icons';
import { CheckIcon } from '@/components/icons';

function formatIstDateTime(dateInput: Date | string): string {
  const d = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

interface AdminPaymentQueueClientProps {
  initialOrders?: OrderDto[];
}

export function AdminPaymentQueueClient({ initialOrders = [] }: AdminPaymentQueueClientProps) {
  const [orders, setOrders] = useState<OrderDto[]>(initialOrders);
  const [loading, setLoading] = useState(initialOrders.length === 0);
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [confirmDecision, setConfirmDecision] = useState<{
    order: OrderDto;
    action: 'APPROVE' | 'REJECT';
    reason: string;
  } | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const formatPrice = (paise: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
    }).format(paise / 100);

  const fetchQueue = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/orders?paymentState=under_review&limit=100', {
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders || []);
      }
    } catch {
      // Ignore transient error
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchQueue();
  }, []);

  const executeRowDecision = async () => {
    if (!confirmDecision) return;
    const { order, action, reason } = confirmDecision;
    const enteredUtr = (order.payment?.claimedUtr || '').trim();

    setBusyOrder(order.orderNumber);
    setErrorMessage(null);
    setActionMessage(null);

    try {
      const payload =
        action === 'APPROVE'
          ? {
              verifiedTransactionId: enteredUtr,
              amountPaise: order.totalPaise,
              notes: reason || 'Manually verified against bank statement in review queue',
            }
          : {
              action: 'REJECT',
              reason: reason || 'UTR could not be matched in bank credit ledger',
            };

      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/verify-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Action failed');
      }

      setActionMessage(
        action === 'APPROVE'
          ? `Approved payment for ${order.orderNumber} (UTR ${enteredUtr}).`
          : `Rejected payment for ${order.orderNumber} and released reserved inventory.`
      );
      setConfirmDecision(null);
      await fetchQueue();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to process review decision');
    } finally {
      setBusyOrder(null);
    }
  };

  return (
    <div className="space-y-6" data-testid="admin-payment-review-queue">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] uppercase tracking-widest text-brand-darkGold font-semibold block">
            Manual Payment Reconciliation
          </span>
          <h1 className="font-serif text-2xl font-normal text-stone-900">
            Under Review Payment Queue
          </h1>
          <p className="text-xs text-stone-500 mt-1">
            Per-order manual verification required for all submitted UTRs. Bulk approval is disabled by security policy.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchQueue}
            className="px-3 py-2 bg-white border border-stone-300 rounded-lg text-xs font-semibold text-stone-700 hover:bg-stone-50"
          >
            Refresh Queue
          </button>
          <Link
            href="/admin/orders"
            className="px-3 py-2 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800"
          >
            All Orders
          </Link>
        </div>
      </div>

      {actionMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 flex items-center gap-2">
          <CheckIcon className="w-4 h-4 flex-shrink-0" />
          <span>{actionMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-center gap-2">
          <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50 flex items-center justify-between">
          <span className="text-xs font-semibold text-stone-800">
            Pending Manual Decisions ({orders.length})
          </span>
          <span className="text-[11px] text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-full font-medium">
            24h Hold Cap Enforced
          </span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-stone-400">Loading under_review queue...</div>
        ) : orders.length === 0 ? (
          <div className="p-10 text-center text-xs text-stone-500">
            No orders are currently in <span className="font-mono">under_review</span> state.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse" data-testid="under-review-queue-table">
              <thead>
                <tr className="bg-stone-50 text-stone-500 font-semibold border-b border-stone-200">
                  <th className="p-3.5">Order</th>
                  <th className="p-3.5">Amount</th>
                  <th className="p-3.5">Entered UTR</th>
                  <th className="p-3.5">Time</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-stone-700">
                {orders.map((ord) => {
                  const enteredUtr = ord.payment?.claimedUtr || '—';
                  const submittedAt = ord.timerPausedAt || ord.updatedAt || ord.createdAt;
                  const isBusy = busyOrder === ord.orderNumber;
                  return (
                    <tr
                      key={ord.orderNumber}
                      data-testid={`review-row-${ord.orderNumber}`}
                      className="hover:bg-stone-50/70 transition-colors"
                    >
                      <td className="p-3.5 whitespace-nowrap">
                        <span className="font-mono font-bold text-brand-maroon block">
                          {ord.orderNumber}
                        </span>
                        <span className="text-[11px] text-stone-500 block">
                          {ord.shippingAddress.name} &bull; {ord.shippingAddress.phone}
                        </span>
                      </td>
                      <td className="p-3.5 font-semibold text-stone-900 whitespace-nowrap">
                        {formatPrice(ord.totalPaise)}
                      </td>
                      <td className="p-3.5 font-mono text-stone-900 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 font-semibold">
                          {enteredUtr}
                        </span>
                        {ord.payment?.verificationNotes?.includes('LATE_UTR_REVIEW') && (
                          <span className="block text-[10px] text-rose-700 font-sans font-semibold mt-1">
                            Late Payment (&gt;15m)
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-stone-600 whitespace-nowrap">
                        <span className="block">{formatIstDateTime(submittedAt)}</span>
                        {ord.verificationDeadlineAt && (
                          <span className="block text-[10px] text-stone-400">
                            Cap: {formatIstDateTime(ord.verificationDeadlineAt)}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy || !ord.payment?.claimedUtr}
                            data-testid={`approve-payment-btn-${ord.orderNumber}`}
                            onClick={() =>
                              setConfirmDecision({
                                order: ord,
                                action: 'APPROVE',
                                reason: 'Verified against BharatPe/Bank credit statement',
                              })
                            }
                            className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-semibold disabled:opacity-40 transition-colors"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid={`reject-payment-btn-${ord.orderNumber}`}
                            onClick={() =>
                              setConfirmDecision({
                                order: ord,
                                action: 'REJECT',
                                reason: 'UTR not credited in bank settlement ledger',
                              })
                            }
                            className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded text-xs font-semibold disabled:opacity-40 transition-colors"
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Explicit Single-Order Manual Confirmation Dialog (No Bulk Approve) */}
      {confirmDecision && (
        <div
          className="fixed inset-0 z-50 bg-stone-900/70 backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="payment-review-confirm-modal"
        >
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-stone-200">
            <h3 className="font-serif text-lg font-medium text-stone-900">
              {confirmDecision.action === 'APPROVE'
                ? 'Confirm Manual Payment Approval'
                : 'Confirm Payment Rejection'}
            </h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              Order <strong className="font-mono">{confirmDecision.order.orderNumber}</strong> &bull; Amount{' '}
              <strong>{formatPrice(confirmDecision.order.totalPaise)}</strong> &bull; Entered UTR{' '}
              <strong className="font-mono">{confirmDecision.order.payment?.claimedUtr || 'None'}</strong>
            </p>
            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1">
                Audit Note / Reason
              </label>
              <input
                type="text"
                value={confirmDecision.reason}
                onChange={(e) =>
                  setConfirmDecision({ ...confirmDecision, reason: e.target.value })
                }
                className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-maroon"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDecision(null)}
                className="px-4 py-2 text-xs font-medium text-stone-600 hover:text-stone-900"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-review-decision-btn"
                disabled={busyOrder === confirmDecision.order.orderNumber}
                onClick={executeRowDecision}
                className={`px-4 py-2 text-xs font-semibold text-white rounded-lg ${
                  confirmDecision.action === 'APPROVE'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {busyOrder === confirmDecision.order.orderNumber
                  ? 'Saving Audit Record...'
                  : confirmDecision.action === 'APPROVE'
                  ? 'Confirm Approve'
                  : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
