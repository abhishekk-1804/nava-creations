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
  adminRole?: string;
  canDecide?: boolean;
}

export function AdminPaymentQueueClient({
  initialOrders = [],
  adminRole = 'STORE_MANAGER',
  canDecide = true,
}: AdminPaymentQueueClientProps) {
  const [hydrated, setHydrated] = useState(false);
  const [orders, setOrders] = useState<OrderDto[]>(initialOrders);
  const [loading, setLoading] = useState(initialOrders.length === 0);

  useEffect(() => {
    setHydrated(true);
  }, []);
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [confirmDecision, setConfirmDecision] = useState<{
    order: OrderDto;
    action: 'APPROVE' | 'REJECT';
    bankRef: string;
    reason: string;
    requiresStockResolution?: boolean;
  } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'LATE' | 'OVERDUE_24H' | 'AMOUNT_MISMATCH'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const formatPrice = (paise: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
    }).format(paise / 100);

  const fetchQueue = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/orders?paymentState=under_review,paid_late,amount_mismatch&limit=100', {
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

  const executeRowDecision = async (lateResolution?: 'REFUND' | 'BACKORDER') => {
    if (!confirmDecision) return;
    const { order, action, bankRef, reason } = confirmDecision;
    const trimmedBankRef = bankRef.trim();
    const trimmedReason = reason.trim();

    if (action === 'APPROVE' && !trimmedBankRef) {
      setModalError('Enter the matched bank statement UTR / reference ID before approving.');
      return;
    }

    if (action === 'REJECT' && !trimmedReason) {
      setModalError('Enter a clear rejection reason before rejecting.');
      return;
    }

    setBusyOrder(order.orderNumber);
    setModalError(null);
    setErrorMessage(null);
    setActionMessage(null);

    try {
      const payload =
        action === 'APPROVE'
          ? {
              verifiedTransactionId: trimmedBankRef,
              amountPaise: order.totalPaise,
              notes: trimmedReason || undefined,
              ...(lateResolution ? { lateResolution } : {}),
            }
          : {
              action: 'REJECT',
              reason: trimmedReason,
            };

      const res = await fetch(`/api/admin/orders/${encodeURIComponent(order.orderNumber)}/verify-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && data.requiresResolution) {
          setConfirmDecision({ ...confirmDecision, requiresStockResolution: true });
        }
        throw new Error(data.message || data.error || 'Action failed');
      }

      setActionMessage(
        action === 'APPROVE'
          ? data.order?.paymentState === 'refund_pending'
            ? `Approved UTR ${trimmedBankRef} for ${order.orderNumber}; stock exhausted so order moved to Refund Pending.`
            : `Approved payment for ${order.orderNumber} (Bank Ref ${trimmedBankRef}).`
          : `Rejected payment for ${order.orderNumber} and released reserved inventory.`
      );
      setConfirmDecision(null);
      await fetchQueue();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to process review decision';
      setModalError(msg);
      setErrorMessage(msg);
    } finally {
      setBusyOrder(null);
    }
  };

  if (!hydrated) {
    return (
      <div className="py-12 text-center text-xs text-stone-500">
        Loading payment verification queue...
      </div>
    );
  }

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
          <p className="text-xs text-stone-600 mt-1">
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

      {!canDecide && (
        <div
          className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 flex items-center gap-2"
          data-testid="readonly-operator-banner"
        >
          <AlertCircleIcon className="w-4 h-4 flex-shrink-0 text-amber-700" />
          <span>
            Read-only queue access ({adminRole}). Only SUPER_ADMIN or STORE_MANAGER roles can approve or reject payments.
          </span>
        </div>
      )}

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
        <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-stone-800 mr-2">
              Pending Manual Decisions ({orders.length})
            </span>
            {([
              { id: 'ALL', label: 'All' },
              { id: 'LATE', label: 'Late (Post-Hold)' },
              { id: 'OVERDUE_24H', label: '>24h Overdue' },
              { id: 'AMOUNT_MISMATCH', label: 'Amount Mismatch' },
            ] as const).map((pill) => (
              <button
                key={pill.id}
                type="button"
                data-testid={`payment-queue-filter-${pill.id.toLowerCase()}`}
                onClick={() => setQueueFilter(pill.id)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                  queueFilter === pill.id
                    ? 'bg-brand-maroon text-white'
                    : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <input
            type="text"
            data-testid="payment-queue-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search UTR, order ID, customer..."
            className="text-xs border border-stone-300 rounded-lg px-3 py-1.5 bg-white text-stone-900 min-w-[220px]"
          />
        </div>

        {(() => {
          const nowMs = Date.now();
          const filteredOrders = orders.filter((ord) => {
            if (queueFilter === 'LATE' && !ord.payment?.verificationNotes?.includes('LATE_UTR_REVIEW')) {
              return false;
            }
            if (queueFilter === 'OVERDUE_24H') {
              const capMs = ord.verificationDeadlineAt ? new Date(ord.verificationDeadlineAt).getTime() : Infinity;
              if (capMs >= nowMs) return false;
            }
            if (queueFilter === 'AMOUNT_MISMATCH' && ord.paymentState !== 'amount_mismatch' && !ord.payment?.verificationNotes?.includes('MISMATCH')) {
              return false;
            }
            if (searchQuery.trim()) {
              const q = searchQuery.trim().toLowerCase();
              const hay = `${ord.orderNumber} ${ord.payment?.claimedUtr || ''} ${ord.shippingAddress?.name || ''} ${ord.shippingAddress?.phone || ''}`.toLowerCase();
              if (!hay.includes(q)) return false;
            }
            return true;
          });

          if (!hydrated || loading) {
            return <div className="p-10 text-center text-xs text-stone-600">Loading under_review queue...</div>;
          }
          if (filteredOrders.length === 0) {
            return (
              <div className="p-10 text-center text-xs text-stone-600">
                No orders are currently in <span className="font-mono">under_review</span> state matching your filter.
              </div>
            );
          }

          return (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse" data-testid="under-review-queue-table">
              <thead>
                <tr className="bg-stone-50 text-stone-700 font-semibold border-b border-stone-200">
                  <th className="p-3.5">Order</th>
                  <th className="p-3.5">Amount</th>
                  <th className="p-3.5">Entered UTR</th>
                  <th className="p-3.5">Time</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-stone-700">
                {filteredOrders.map((ord) => {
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
                        <span className="text-xs text-stone-600 block">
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
                          <span className="block text-xs text-rose-700 font-sans font-semibold mt-1">
                            Late Payment (Post-Hold)
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-stone-600 whitespace-nowrap">
                        <span className="block">{formatIstDateTime(submittedAt)}</span>
                        {ord.verificationDeadlineAt && (
                          <span className="block text-xs text-stone-600">
                            Cap: {formatIstDateTime(ord.verificationDeadlineAt)}
                          </span>
                        )}
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={
                              !canDecide ||
                              isBusy ||
                              (!ord.payment?.claimedUtr &&
                                ord.paymentState !== 'paid_late' &&
                                ord.paymentState !== 'amount_mismatch' &&
                                ord.paymentState !== 'expired')
                            }
                            data-testid={`approve-payment-btn-${ord.orderNumber}`}
                            onClick={() => {
                              setModalError(null);
                              setConfirmDecision({
                                order: ord,
                                action: 'APPROVE',
                                bankRef: '',
                                reason: '',
                              });
                            }}
                            className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-xs font-semibold disabled:opacity-40 transition-colors"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={!canDecide || isBusy}
                            data-testid={`reject-payment-btn-${ord.orderNumber}`}
                            onClick={() => {
                              setModalError(null);
                              setConfirmDecision({
                                order: ord,
                                action: 'REJECT',
                                bankRef: '',
                                reason: '',
                              });
                            }}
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
          );
        })()}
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
            {modalError && (
              <div
                className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700"
                data-testid="payment-review-modal-error"
              >
                {modalError}
              </div>
            )}

            {confirmDecision.action === 'APPROVE' ? (
              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Bank Statement UTR / Reference ID <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Type matched 12-digit UTR or bank ref"
                    data-testid="approve-bank-ref-input"
                    value={confirmDecision.bankRef}
                    onChange={(e) => {
                      setModalError(null);
                      setConfirmDecision({ ...confirmDecision, bankRef: e.target.value });
                    }}
                    className="w-full px-3 py-2 text-xs font-mono border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-maroon"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Optional Note
                  </label>
                  <input
                    type="text"
                    placeholder="Optional bank statement note"
                    data-testid="approve-note-input"
                    value={confirmDecision.reason}
                    onChange={(e) =>
                      setConfirmDecision({ ...confirmDecision, reason: e.target.value })
                    }
                    className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-maroon"
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Rejection Reason <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Enter why this UTR could not be verified"
                  data-testid="reject-reason-input"
                  value={confirmDecision.reason}
                  onChange={(e) => {
                    setModalError(null);
                    setConfirmDecision({ ...confirmDecision, reason: e.target.value });
                  }}
                  className="w-full px-3 py-2 text-xs border border-stone-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-brand-maroon"
                />
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDecision(null)}
                className="px-4 py-2 text-xs font-medium text-stone-600 hover:text-stone-900"
              >
                Cancel
              </button>
              {confirmDecision.action === 'APPROVE' && confirmDecision.requiresStockResolution ? (
                <>
                  <button
                    type="button"
                    data-testid="resolve-late-refund-btn"
                    disabled={busyOrder === confirmDecision.order.orderNumber}
                    onClick={() => executeRowDecision('REFUND')}
                    className="px-4 py-2 text-xs font-semibold text-white rounded-lg bg-amber-700 hover:bg-amber-800"
                  >
                    Refund Customer
                  </button>
                  <button
                    type="button"
                    data-testid="resolve-late-backorder-btn"
                    disabled={busyOrder === confirmDecision.order.orderNumber}
                    onClick={() => executeRowDecision('BACKORDER')}
                    className="px-4 py-2 text-xs font-semibold text-white rounded-lg bg-brand-maroon hover:bg-brand-deepMaroon"
                  >
                    Approve Backorder
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="confirm-review-decision-btn"
                  disabled={busyOrder === confirmDecision.order.orderNumber}
                  onClick={() => executeRowDecision()}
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
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
