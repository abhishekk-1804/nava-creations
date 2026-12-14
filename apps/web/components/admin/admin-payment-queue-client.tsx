'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { OrderDto } from '@/lib/order-service';
import { renderNotificationTemplates, normalizeIndianPhoneForMessaging } from '@nava/domain';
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

function formatCapCountdown(deadline?: Date | string | null): { text: string; overdue: boolean } {
  if (!deadline) return { text: '24h review window', overdue: false };
  const ms = new Date(deadline).getTime() - Date.now();
  if (isNaN(ms)) return { text: '24h review window', overdue: false };
  const absMin = Math.floor(Math.abs(ms) / 60000);
  const hours = Math.floor(absMin / 60);
  const mins = absMin % 60;
  if (ms <= 0) {
    return { text: `Overdue by ${hours}h ${mins}m`, overdue: true };
  }
  return { text: `${hours}h ${mins}m left in 24h cap`, overdue: false };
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
  const [copiedOrder, setCopiedOrder] = useState<string | null>(null);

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
    openedFromMobile?: boolean;
  } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState<'ALL' | 'LATE' | 'OVERDUE_24H' | 'AMOUNT_MISMATCH' | 'COLLISION'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [matchedOrderNumbers, setMatchedOrderNumbers] = useState<Record<string, string>>({});
  const [matcherCsv, setMatcherCsv] = useState('');
  const [matcherCols, setMatcherCols] = useState({ amountColumn: 'Amount', referenceColumn: 'Reference' });
  const [matcherStatus, setMatcherStatus] = useState<string | null>(null);

  const [collisionGroups, setCollisionGroups] = useState<
    Array<{
      reference: string;
      affectedOrderNumbers: string[];
      unresolvedCount: number;
      entries: Array<{
        paymentId: string;
        orderNumber: string;
        amountPaise: number;
        orderStatus: string;
        paymentState: string;
        paymentStatus: string;
        claimedUtr: string;
        verifiedTransactionId: string | null;
        claimSubmittedAt: string;
        configVersionNumber: number | null;
        beneficiaryVpa: string | null;
        collisionResolutionStatus: string | null;
        collisionResolutionReason: string | null;
      }>;
      reviewHistory: Array<{
        action: string;
        entityId: string;
        createdAt: string;
        note: string;
      }>;
    }>
  >([]);
  const [resolveCollisionTarget, setResolveCollisionTarget] = useState<{
    paymentId: string;
    orderNumber: string;
    reference: string;
    resolutionStatus: 'RESOLVED_DIFFERENT_CREDIT' | 'RESOLVED_SAME_PAYER_REJECTED_DUP' | 'RESOLVED_EXCEPTION';
    reason: string;
    evidence: string;
  } | null>(null);
  const [collisionBusy, setCollisionBusy] = useState(false);

  const formatPrice = (paise: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 2,
    }).format(paise / 100);

  const fetchQueue = async () => {
    setLoading(true);
    try {
      const [ordersRes, colRes] = await Promise.all([
        fetch('/api/admin/orders?paymentState=under_review,paid_late,amount_mismatch&includeTestOrders=true&limit=100', {
          cache: 'no-store',
        }),
        fetch('/api/admin/payments/collisions', { cache: 'no-store' }),
      ]);
      if (ordersRes.ok) {
        const data = await ordersRes.json();
        setOrders(data.orders || []);
      }
      if (colRes.ok) {
        const colData = await colRes.json();
        setCollisionGroups(colData.groups || []);
      }
    } catch {
      // Ignore transient error
    } finally {
      setLoading(false);
    }
  };

  const handleResolveCollisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolveCollisionTarget) return;
    setCollisionBusy(true);
    setErrorMessage(null);
    setActionMessage(null);
    try {
      const res = await fetch('/api/admin/payments/collisions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentId: resolveCollisionTarget.paymentId,
          orderNumber: resolveCollisionTarget.orderNumber,
          resolutionStatus: resolveCollisionTarget.resolutionStatus,
          reason: resolveCollisionTarget.reason.trim(),
          reconciliationEvidence: resolveCollisionTarget.evidence.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(data.message || data.error || 'Could not resolve collision.');
        return;
      }
      setActionMessage(data.message || 'Collision status updated.');
      setResolveCollisionTarget(null);
      await fetchQueue();
    } finally {
      setCollisionBusy(false);
    }
  };

  useEffect(() => {
    fetchQueue();
  }, []);

  useEffect(() => {
    if (!autoRefreshEnabled) return;
    const timer = setInterval(() => {
      fetchQueue();
    }, 30000);
    return () => clearInterval(timer);
  }, [autoRefreshEnabled]);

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

      {collisionGroups.length > 0 && (
        <div
          data-testid="rrn-collisions-panel"
          className="bg-amber-50 border border-amber-300 rounded-xl p-4 sm:p-5 space-y-4 text-[13px]"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <AlertCircleIcon className="w-5 h-5 text-amber-800 flex-shrink-0 mt-0.5" />
              <div>
                <h2 className="font-serif text-base font-semibold text-amber-950">
                  Cross-Order RRN Collision Review (<span className="font-mono">DUPLICATE_RRN_COLLISION</span>)
                </h2>
                <p className="text-xs text-amber-900 mt-0.5">
                  All customer payment evidence is preserved safely. Verify bank credit allocation carefully — one bank credit can never verify two orders.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {collisionGroups.map((group) => (
              <div
                key={group.reference}
                data-testid={`collision-group-${group.reference}`}
                className="bg-white rounded-lg border border-amber-200 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2">
                  <div>
                    <span className="text-xs font-semibold text-stone-700">Conflicting RRN: </span>
                    <span className="font-mono font-bold text-stone-900">{group.reference}</span>
                    <span className="ml-2 text-xs text-stone-600">
                      Orders: {group.affectedOrderNumbers.join(', ')}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-950 border border-amber-300">
                    {group.unresolvedCount > 0 ? `${group.unresolvedCount} Unresolved` : 'Reviewed'}
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-stone-50 text-stone-600 border-b border-stone-200">
                        <th className="p-2">Order</th>
                        <th className="p-2">Amount</th>
                        <th className="p-2">Submitted (IST)</th>
                        <th className="p-2">Payment Config</th>
                        <th className="p-2">Verification / Resolution</th>
                        {canDecide && <th className="p-2 text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {group.entries.map((entry) => (
                        <tr key={entry.paymentId} data-testid={`collision-entry-${entry.orderNumber}`}>
                          <td className="p-2 font-mono font-bold text-brand-maroon">{entry.orderNumber}</td>
                          <td className="p-2 font-semibold text-stone-900">{formatPrice(entry.amountPaise)}</td>
                          <td className="p-2 text-stone-700">{formatIstDateTime(entry.claimSubmittedAt)}</td>
                          <td className="p-2 text-stone-700 font-mono">
                            {entry.configVersionNumber ? `v${entry.configVersionNumber}` : 'Default'}
                            {entry.beneficiaryVpa ? ` · ${entry.beneficiaryVpa}` : ''}
                          </td>
                          <td className="p-2">
                            <span className="font-semibold text-stone-900 block">
                              {entry.paymentStatus === 'VERIFIED' ? 'Bank Credit Allocated' : entry.paymentStatus}
                            </span>
                            <span className="text-[11px] text-stone-600 block">
                              Resolution: {entry.collisionResolutionStatus || 'UNRESOLVED'}
                            </span>
                            {entry.collisionResolutionReason && (
                              <span className="text-[11px] text-stone-500 block truncate max-w-xs">
                                {entry.collisionResolutionReason}
                              </span>
                            )}
                          </td>
                          {canDecide && (
                            <td className="p-2 text-right">
                              <button
                                type="button"
                                data-testid={`resolve-collision-btn-${entry.orderNumber}`}
                                onClick={() =>
                                  setResolveCollisionTarget({
                                    paymentId: entry.paymentId,
                                    orderNumber: entry.orderNumber,
                                    reference: group.reference,
                                    resolutionStatus: 'RESOLVED_EXCEPTION',
                                    reason: '',
                                    evidence: '',
                                  })
                                }
                                className="min-h-[36px] px-2.5 py-1 rounded border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-800"
                              >
                                Resolve Note
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {group.reviewHistory.length > 0 && (
                  <div className="text-[11px] text-stone-600 bg-stone-50 rounded p-2.5 space-y-1">
                    <span className="font-semibold text-stone-800 block">Audit Review History:</span>
                    {group.reviewHistory.slice(0, 4).map((h, i) => (
                      <div key={i}>
                        {formatIstDateTime(h.createdAt)} &mdash; <span className="font-semibold">{h.action}</span> ({h.note})
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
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
              { id: 'COLLISION', label: 'RRN Collisions' },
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

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-xs text-stone-700 cursor-pointer">
              <input
                type="checkbox"
                data-testid="payment-queue-autorefresh"
                checked={autoRefreshEnabled}
                onChange={(e) => setAutoRefreshEnabled(e.target.checked)}
                className="rounded text-brand-maroon"
              />
              Auto-refresh (30s)
            </label>
            <input
              type="text"
              data-testid="payment-queue-search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search UTR, order ID, customer..."
              className="text-xs border border-stone-300 rounded-lg px-3 py-1.5 bg-white text-stone-900 min-w-[220px]"
            />
          </div>
        </div>

        {/* Optional Bank Statement CSV Matcher (never auto-approves) */}
        <div className="px-5 py-3 bg-stone-50/70 border-b border-stone-200 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-stone-700">Bank Statement Matcher (optional):</span>
          <input
            type="text"
            value={matcherCols.amountColumn}
            onChange={(e) => setMatcherCols((p) => ({ ...p, amountColumn: e.target.value }))}
            placeholder="Amount column"
            className="w-28 px-2 py-1 border border-stone-300 rounded bg-white"
          />
          <input
            type="text"
            value={matcherCols.referenceColumn}
            onChange={(e) => setMatcherCols((p) => ({ ...p, referenceColumn: e.target.value }))}
            placeholder="Ref/UTR column"
            className="w-28 px-2 py-1 border border-stone-300 rounded bg-white"
          />
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Upload bank statement CSV"
            data-testid="bank-matcher-file-input"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const text = await file.text();
              setMatcherCsv(text);
            }}
            className="text-[11px]"
          />
          <button
            type="button"
            data-testid="bank-matcher-run-btn"
            disabled={!matcherCsv}
            onClick={async () => {
              setMatcherStatus(null);
              const res = await fetch('/api/admin/payments/bank-match', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  csvText: matcherCsv,
                  amountColumn: matcherCols.amountColumn,
                  referenceColumn: matcherCols.referenceColumn,
                }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok) {
                setMatcherStatus(data.error || 'Matcher failed');
                return;
              }
              const map: Record<string, string> = {};
              for (const m of data.matches || []) {
                map[m.orderNumber] = m.statementRef;
              }
              setMatchedOrderNumbers(map);
              setMatcherStatus(`Matched ${Object.keys(map).length} pending order(s). Manual approval still required.`);
            }}
            className="px-3 py-1.5 bg-stone-800 text-white rounded font-semibold disabled:opacity-40"
          >
            Match CSV
          </button>
          {matcherStatus && <span className="text-stone-700" data-testid="bank-matcher-status">{matcherStatus}</span>}
          {Object.keys(matchedOrderNumbers).length > 0 && (
            <span className="px-2 py-0.5 bg-emerald-100 text-emerald-900 rounded font-semibold" data-testid="statement-match-badge">
              Statement match: {Object.keys(matchedOrderNumbers).join(', ')}
            </span>
          )}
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
            if (queueFilter === 'COLLISION' && ord.payment?.collisionFlag !== 'DUPLICATE_RRN_COLLISION' && !ord.payment?.isDuplicateClaim) {
              return false;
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
          <>
            {/* Mobile Card Layout */}
            <div className="md:hidden divide-y divide-stone-100" data-testid="under-review-mobile-cards">
              {filteredOrders.map((ord) => {
                const enteredUtr = ord.payment?.claimedUtr || '—';
                const submittedAt = ord.timerPausedAt || ord.updatedAt || ord.createdAt;
                const isBusy = busyOrder === ord.orderNumber;
                const cap = formatCapCountdown(ord.verificationDeadlineAt);
                const approveDisabled =
                  !canDecide ||
                  isBusy ||
                  (!ord.payment?.claimedUtr &&
                    ord.paymentState !== 'paid_late' &&
                    ord.paymentState !== 'amount_mismatch' &&
                    ord.paymentState !== 'expired');
                return (
                  <div
                    key={ord.orderNumber}
                    data-testid={`mobile-review-card-${ord.orderNumber}`}
                    className="p-4 space-y-3 bg-white"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-mono font-bold text-sm text-brand-maroon block">
                          {ord.orderNumber}
                        </span>
                        <span className="text-xs text-stone-700 font-medium block truncate">
                          {ord.shippingAddress.name}
                        </span>
                        <span className="text-xs text-stone-500 block">{ord.shippingAddress.phone}</span>
                      </div>
                      <div className="text-right flex-shrink-0">
                        <span className="text-lg font-bold text-stone-900 block">
                          {formatPrice(ord.totalPaise)}
                        </span>
                        {ord.payment?.verificationNotes?.includes('LATE_UTR_REVIEW') && (
                          <span className="inline-block text-[10px] text-rose-700 font-semibold">
                            Late Payment
                          </span>
                        )}
                        {(ord.payment?.collisionFlag === 'DUPLICATE_RRN_COLLISION' || ord.payment?.isDuplicateClaim) && (
                          <span className="block text-[10px] font-mono text-amber-900 font-bold">
                            DUPLICATE_RRN_COLLISION
                          </span>
                        )}
                        {ord.cancellationRequestedAt && (
                          <span className="block text-[10px] text-rose-800 font-semibold">
                            Cancellation Requested
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-2">
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase tracking-wider text-stone-600 block">
                          Entered UTR
                        </span>
                        <span className="font-mono text-xs font-semibold text-stone-900 break-all">
                          {enteredUtr}
                        </span>
                      </div>
                      {enteredUtr !== '—' && (
                        <button
                          type="button"
                          data-testid={`mobile-copy-utr-btn-${ord.orderNumber}`}
                          onClick={() => {
                            navigator.clipboard?.writeText(enteredUtr).catch(() => {});
                            setCopiedOrder(ord.orderNumber);
                            setTimeout(() => setCopiedOrder(null), 2000);
                          }}
                          className="min-h-[44px] px-3 rounded-lg bg-white border border-amber-300 text-xs font-semibold text-stone-800 hover:bg-amber-100 flex-shrink-0"
                        >
                          {copiedOrder === ord.orderNumber ? 'Copied' : 'Copy UTR'}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-stone-600">{formatIstDateTime(submittedAt)}</span>
                      <span className={`font-semibold ${cap.overdue ? 'text-red-700' : 'text-stone-700'}`}>
                        {cap.text}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={approveDisabled}
                        data-testid={`mobile-approve-payment-btn-${ord.orderNumber}`}
                        onClick={() => {
                          setModalError(null);
                          setConfirmDecision({
                            order: ord,
                            action: 'APPROVE',
                            bankRef: '',
                            reason: '',
                            openedFromMobile: true,
                          });
                        }}
                        className="flex-1 min-h-[44px] px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold disabled:opacity-40 transition-colors"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={!canDecide || isBusy}
                        data-testid={`mobile-reject-payment-btn-${ord.orderNumber}`}
                        onClick={() => {
                          setModalError(null);
                          setConfirmDecision({
                            order: ord,
                            action: 'REJECT',
                            bankRef: '',
                            reason: '',
                            openedFromMobile: true,
                          });
                        }}
                        className="flex-1 min-h-[44px] px-3 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-semibold disabled:opacity-40 transition-colors"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table Layout */}
            <div className="hidden md:block overflow-x-auto">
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
                  const phoneDigits = normalizeIndianPhoneForMessaging(ord.shippingAddress?.phone);
                  const quickWa = phoneDigits
                    ? renderNotificationTemplates({
                        eventType: ord.payment?.claimedUtr
                          ? 'PAYMENT_UTR_SUBMITTED'
                          : 'ORDER_CREATED_UPI_PENDING',
                        orderNumber: ord.orderNumber,
                        totalPaise: ord.totalPaise,
                        customerName: ord.shippingAddress?.name,
                        claimedUtr: ord.payment?.claimedUtr || null,
                        storefrontOrigin:
                          typeof window !== 'undefined'
                            ? window.location.origin
                            : 'https://navacreations.in',
                      })
                    : null;
                  const quickWaHref =
                    phoneDigits && quickWa
                      ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(quickWa.whatsappMessage)}`
                      : null;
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
                        {(ord.payment?.collisionFlag === 'DUPLICATE_RRN_COLLISION' || ord.payment?.isDuplicateClaim) && (
                          <span className="block text-[11px] font-mono text-amber-900 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded font-bold mt-1">
                            DUPLICATE_RRN_COLLISION
                          </span>
                        )}
                        {ord.cancellationRequestedAt && (
                          <span className="block text-[11px] text-rose-800 font-sans font-semibold mt-1">
                            Customer Requested Cancellation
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
                          {quickWaHref && (
                            <a
                              href={quickWaHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-testid={`payment-queue-wa-${ord.orderNumber}`}
                              className="px-2.5 py-1.5 min-h-[36px] inline-flex items-center border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 rounded text-xs font-semibold transition-colors"
                              title="Send pre-filled WhatsApp update (no token exposure)"
                            >
                              WhatsApp
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
          );
        })()}
      </div>

      {resolveCollisionTarget && (
        <div
          data-testid="resolve-collision-modal"
          className="fixed inset-0 z-50 bg-stone-900/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleResolveCollisionSubmit}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-stone-200 text-xs"
          >
            <h3 className="font-serif text-lg font-medium text-stone-900">
              Resolve RRN Collision &bull; {resolveCollisionTarget.orderNumber}
            </h3>
            <p className="text-stone-600">
              Document bank statement verification for conflicting RRN <span className="font-mono font-bold">{resolveCollisionTarget.reference}</span>. Resolving a note does not bypass single bank-credit approval locks.
            </p>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Resolution Outcome</label>
              <select
                value={resolveCollisionTarget.resolutionStatus}
                onChange={(e) =>
                  setResolveCollisionTarget({
                    ...resolveCollisionTarget,
                    resolutionStatus: e.target.value as
                      | 'RESOLVED_DIFFERENT_CREDIT'
                      | 'RESOLVED_SAME_PAYER_REJECTED_DUP'
                      | 'RESOLVED_EXCEPTION',
                  })
                }
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white text-stone-900"
              >
                <option value="RESOLVED_DIFFERENT_CREDIT">Separate bank credit matched</option>
                <option value="RESOLVED_SAME_PAYER_REJECTED_DUP">Duplicate entry / Reject secondary</option>
                <option value="RESOLVED_EXCEPTION">Exceptional manual reconciliation resolved</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Bank Reconciliation Evidence *</label>
              <input
                type="text"
                required
                minLength={4}
                data-testid="collision-evidence-input"
                value={resolveCollisionTarget.evidence}
                onChange={(e) =>
                  setResolveCollisionTarget({ ...resolveCollisionTarget, evidence: e.target.value })
                }
                placeholder="Statement line / timestamp / alt RRN..."
                className="w-full px-3 py-2 border border-stone-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Audit Reason (min 8 chars) *</label>
              <textarea
                rows={2}
                required
                minLength={8}
                data-testid="collision-reason-input"
                value={resolveCollisionTarget.reason}
                onChange={(e) =>
                  setResolveCollisionTarget({ ...resolveCollisionTarget, reason: e.target.value })
                }
                placeholder="Explain reconciliation outcome..."
                className="w-full px-3 py-2 border border-stone-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
              <button
                type="button"
                onClick={() => setResolveCollisionTarget(null)}
                className="min-h-[40px] px-4 py-2 border border-stone-300 rounded-lg font-semibold text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={collisionBusy}
                data-testid="collision-submit-btn"
                className="min-h-[40px] px-4 py-2 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg font-semibold disabled:opacity-50"
              >
                {collisionBusy ? 'Saving...' : 'Save Audit Resolution'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Explicit Single-Order Manual Confirmation Dialog / Mobile Bottom Sheet (No Bulk Approve) */}
      {confirmDecision && (
        <div
          className="fixed inset-0 z-50 bg-stone-900/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          data-testid="payment-review-confirm-modal"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl border border-stone-200 max-h-[90vh] overflow-y-auto">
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
                  disabled={
                    busyOrder === confirmDecision.order.orderNumber ||
                    (Boolean(confirmDecision.openedFromMobile) &&
                      ((confirmDecision.action === 'APPROVE' && !confirmDecision.bankRef.trim()) ||
                        (confirmDecision.action === 'REJECT' && !confirmDecision.reason.trim())))
                  }
                  onClick={() => executeRowDecision()}
                  className={`min-h-[44px] px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-40 ${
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
