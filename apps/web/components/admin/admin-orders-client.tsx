'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { ShoppingBagIcon, AlertCircleIcon } from '@/components/admin-icons';
import { CheckIcon } from '@/components/icons';
import { OrderDto } from '@/lib/order-service';
import { humanizeOrderStatus, humanizePaymentStatus } from '@/lib/human-labels';
import { formatPaiseToRupees } from '@/lib/format-utils';
import { buildWhatsAppConciergeUrl, DEFAULT_WHATSAPP_TEMPLATES } from '@/lib/whatsapp-concierge';
import { AdminResponsiveTable, TruncatedCell } from '@/components/admin/admin-responsive-table';
import {
  exportOrdersToPdf,
} from '@/lib/export-reports';

export default function AdminOrdersPage() {
  const [hydrated, setHydrated] = useState(false);
  const [orders, setOrders] = useState<OrderDto[]>([]);

  useEffect(() => {
    setHydrated(true);
  }, []);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [paymentStateFilter, setPaymentStateFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [includeTestData, setIncludeTestData] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [waTemplates, setWaTemplates] = useState({
    orderConfirm: DEFAULT_WHATSAPP_TEMPLATES.whatsappOrderConfirmTemplate as string,
    paymentReminder: DEFAULT_WHATSAPP_TEMPLATES.whatsappPaymentReminderTemplate as string,
    shippingUpdate: DEFAULT_WHATSAPP_TEMPLATES.whatsappShippingUpdateTemplate as string,
  });

  useEffect(() => {
    fetch('/api/admin/settings')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.settings) {
          setWaTemplates({
            orderConfirm:
              d.settings.whatsappOrderConfirmTemplate ||
              DEFAULT_WHATSAPP_TEMPLATES.whatsappOrderConfirmTemplate,
            paymentReminder:
              d.settings.whatsappPaymentReminderTemplate ||
              DEFAULT_WHATSAPP_TEMPLATES.whatsappPaymentReminderTemplate,
            shippingUpdate:
              d.settings.whatsappShippingUpdateTemplate ||
              DEFAULT_WHATSAPP_TEMPLATES.whatsappShippingUpdateTemplate,
          });
        }
      })
      .catch(() => {});
  }, []);

  const fetchSeqRef = useRef(0);
  const filtersRef = useRef({
    statusFilter,
    paymentStateFilter,
    searchQuery,
    dateFrom,
    dateTo,
    includeTestData,
  });
  filtersRef.current = {
    statusFilter,
    paymentStateFilter,
    searchQuery,
    dateFrom,
    dateTo,
    includeTestData,
  };

  // Payment Verification Modal State
  const [verifyingOrder, setVerifyingOrder] = useState<OrderDto | null>(null);
  const [bankTxnId, setBankTxnId] = useState('');
  const [verifyNotes, setVerifyNotes] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  // AWB Fulfillment Modal State
  const [shippingOrder, setShippingOrder] = useState<OrderDto | null>(null);
  const [courierAwb, setCourierAwb] = useState('');
  const [selectedCourier, setSelectedCourier] = useState('BlueDart Express');
  const [isShipping, setIsShipping] = useState(false);

  // Refund Modal State
  const [refundingOrder, setRefundingOrder] = useState<OrderDto | null>(null);
  const [refundAmountRupees, setRefundAmountRupees] = useState('');
  const [refundReason, setRefundReason] = useState('Customer cancellation request');
  const [refundBankRef, setRefundBankRef] = useState('');
  const [isRefunding, setIsRefunding] = useState(false);

  // Return & Size Exchange State
  const [returnRequests, setReturnRequests] = useState<Array<{
    id: string;
    orderId: string;
    reason: string;
    status: string;
    createdAt: string;
    order?: { orderNumber: string; totalPaise: number };
  }>>([]);
  const [isProcessingReturn, setIsProcessingReturn] = useState<string | null>(null);

  const fetchReturns = async () => {
    try {
      const res = await fetch('/api/admin/returns');
      if (res.ok) {
        const data = await res.json();
        setReturnRequests(data.returns || []);
      }
    } catch {}
  };

  const handleUpdateReturnStatus = async (returnId: string, newStatus: 'APPROVED' | 'REJECTED') => {
    setIsProcessingReturn(returnId);
    try {
      const res = await fetch(`/api/admin/returns/${returnId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        setActionMessage(`Return request #${returnId.slice(0, 8)} ${newStatus.toLowerCase()} successfully.`);
        fetchOrders(statusFilter);
        fetchReturns();
        setTimeout(() => setActionMessage(null), 4000);
      } else {
        const err = await res.json();
        setErrorMessage(err.error || 'Failed to update return request');
      }
    } catch {
      setErrorMessage('Network error while updating return request');
    } finally {
      setIsProcessingReturn(null);
    }
  };

  const fetchOrders = async (status?: string) => {
    const seq = ++fetchSeqRef.current;
    const snap = filtersRef.current;
    const effectiveStatus = status ?? snap.statusFilter;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (effectiveStatus && effectiveStatus !== 'ALL') params.set('status', effectiveStatus);
      if (snap.paymentStateFilter !== 'ALL') params.set('paymentState', snap.paymentStateFilter);
      if (snap.searchQuery.trim()) params.set('search', snap.searchQuery.trim());
      if (snap.dateFrom) params.set('dateFrom', snap.dateFrom);
      if (snap.dateTo) params.set('dateTo', snap.dateTo);
      if (snap.includeTestData) params.set('includeTestData', 'true');
      const qs = params.toString();
      const res = await fetch(qs ? `/api/admin/orders?${qs}` : '/api/admin/orders');
      if (res.ok && seq === fetchSeqRef.current) {
        const data = await res.json();
        setOrders(data.orders || []);
      }
    } catch (_e) {
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchOrders(statusFilter);
    fetchReturns();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, paymentStateFilter, dateFrom, dateTo, includeTestData]);

  const handleExportCsv = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['Order Number', 'Created At', 'Customer', 'Phone', 'Payment Method', 'Payment State', 'Order Status', 'Total INR', 'Claimed UTR', 'Bank Ref'];
    const lines = [
      headers.map(esc).join(','),
      ...orders.map((o) =>
        [
          o.orderNumber,
          o.createdAt,
          o.shippingAddress?.name,
          o.shippingAddress?.phone,
          o.paymentMethod,
          o.paymentState || o.payment?.status,
          o.status,
          (o.totalPaise / 100).toFixed(2),
          o.payment?.claimedUtr || '',
          o.payment?.verifiedTransactionId || '',
        ]
          .map(esc)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `nava-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleOpenVerifyModal = (order: OrderDto) => {
    setVerifyingOrder(order);
    setBankTxnId(order.payment?.claimedUtr || '');
    setVerifyNotes('Matched against bank current account credit statement');
    setErrorMessage(null);
  };

  const handleConfirmPaymentVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyingOrder) return;

    if (!bankTxnId || bankTxnId.trim().length < 8) {
      setErrorMessage('Please enter a valid bank transaction ID (minimum 8 characters).');
      return;
    }

    setIsVerifying(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/admin/orders/${verifyingOrder.orderNumber}/verify-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          verifiedTransactionId: bankTxnId.trim(),
          amountPaise: verifyingOrder.totalPaise,
          notes: verifyNotes.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to verify payment');
      }

      setActionMessage(`Payment for ${verifyingOrder.orderNumber} successfully verified & confirmed!`);
      setVerifyingOrder(null);
      fetchOrders(statusFilter);
      setTimeout(() => setActionMessage(null), 4000);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Payment verification failed');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleUpdateStatus = async (orderNumber: string, nextStatus: string, reason?: string) => {
    try {
      const res = await fetch(`/api/admin/orders/${orderNumber}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus, reason }),
      });
      const data = await res.json();
      if (res.ok) {
        setActionMessage(`Order ${orderNumber} moved to ${nextStatus}`);
        fetchOrders(statusFilter);
        setTimeout(() => setActionMessage(null), 4000);
      } else {
        setErrorMessage(data.message || 'Status transition rejected');
        setTimeout(() => setErrorMessage(null), 4000);
      }
    } catch (_e) {}
  };

  const handleToggleTestOrder = async (orderNumber: string, nextValue: boolean) => {
    try {
      const res = await fetch(`/api/admin/orders/${orderNumber}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isTestOrder: nextValue }),
      });
      const data = await res.json();
      if (res.ok) {
        setActionMessage(
          data.message ||
            (nextValue
              ? `Order ${orderNumber} marked as test order.`
              : `Order ${orderNumber} unmarked as test order.`)
        );
        fetchOrders(statusFilter);
        setTimeout(() => setActionMessage(null), 4000);
      } else {
        setErrorMessage(data.message || 'Could not update test order flag');
        setTimeout(() => setErrorMessage(null), 4000);
      }
    } catch {
      setErrorMessage('Network error updating test order flag');
    }
  };

  const handleConfirmShipping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shippingOrder) return;

    if (!courierAwb || courierAwb.trim().length < 5) {
      setErrorMessage('Please enter a valid Courier AWB / Tracking reference.');
      return;
    }

    setIsShipping(true);
    try {
      const res = await fetch(`/api/admin/orders/${shippingOrder.orderNumber}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: 'SHIPPED',
          courierAwb: courierAwb.trim(),
          courierName: selectedCourier,
          reason: 'Order dispatched via courier partner',
        }),
      });

      if (res.ok) {
        setActionMessage(`Order ${shippingOrder.orderNumber} dispatched! AWB: ${courierAwb.trim()}`);
        setShippingOrder(null);
        setCourierAwb('');
        fetchOrders(statusFilter);
        setTimeout(() => setActionMessage(null), 4000);
      }
    } catch (_e) {
    } finally {
      setIsShipping(false);
    }
  };

  const handleOpenRefundModal = (order: OrderDto) => {
    setRefundingOrder(order);
    setRefundAmountRupees((order.totalPaise / 100).toString());
    setRefundReason('Customer cancellation request');
    setRefundBankRef('');
    setErrorMessage(null);
  };

  const handleConfirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundingOrder) return;

    const amountFloat = parseFloat(refundAmountRupees);
    if (isNaN(amountFloat) || amountFloat <= 0) {
      setErrorMessage('Please enter a valid refund amount in Rupees.');
      return;
    }
    const amountPaise = Math.round(amountFloat * 100);

    setIsRefunding(true);
    setErrorMessage(null);

    try {
      const res = await fetch(`/api/admin/orders/${refundingOrder.orderNumber}/refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountPaise,
          reason: refundReason,
          bankTransactionRef: refundBankRef.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to process refund');
      }

      setActionMessage(`Refund initiation of ₹${amountFloat} recorded successfully for ${refundingOrder.orderNumber}`);
      setRefundingOrder(null);
      fetchOrders(statusFilter);
      setTimeout(() => setActionMessage(null), 4000);
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Error processing refund');
    } finally {
      setIsRefunding(false);
    }
  };

  const formatPrice = (paise: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
    }).format(paise / 100);
  };

  if (!hydrated) {
    return (
      <div className="py-12 text-center text-xs text-stone-500">
        Loading orders &amp; payment reconciliation...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
            Orders &amp; Payment Reconciliation
          </h1>
          <p className="text-xs text-stone-600 mt-1">
            Authoritative order processing, UPI QR bank statement matching, and logistics fulfillment.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <Link
            href="/admin/payments"
            data-testid="open-payment-review-queue-link"
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300 hover:bg-amber-200 transition-colors"
          >
            Payment Review Queue
          </Link>
          {[
            { label: 'All', value: 'ALL' },
            { label: 'Awaiting your payment', value: 'PENDING_PAYMENT' },
            { label: 'Payment under review', value: 'AWAITING_PAYMENT_VERIFICATION' },
            { label: 'Payment confirmed', value: 'PAYMENT_CONFIRMED' },
            { label: 'Packing', value: 'PROCESSING' },
            { label: 'Shipped', value: 'SHIPPED' },
            { label: 'Delivered', value: 'DELIVERED' },
            { label: 'Return requested', value: 'RETURN_REQUESTED' },
            { label: 'Cancelled', value: 'CANCELLED' },
          ].map((tab) => {
            const tabCount =
              tab.value === 'ALL'
                ? orders.length
                : orders.filter((o) => o.status === tab.value).length;
            return (
              <button
                key={tab.value}
                type="button"
                data-testid={`orders-tab-${tab.value.toLowerCase()}`}
                onClick={() => setStatusFilter(tab.value)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  statusFilter === tab.value
                    ? 'bg-brand-maroon text-white'
                    : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-50'
                }`}
              >
                {tab.label} ({tabCount})
              </button>
            );
          })}
        </div>
      </div>

      {actionMessage && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-xs flex items-center gap-2">
          <CheckIcon className="w-4 h-4 text-emerald-700 flex-shrink-0" />
          <span>{actionMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 bg-red-50 border border-red-200 text-red-900 rounded-lg text-xs flex items-center gap-2">
          <AlertCircleIcon className="w-4 h-4 text-red-700 flex-shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Return & Size Exchange Requests Section */}
      {(statusFilter === 'RETURN_REQUESTED' || returnRequests.some((r) => r.status === 'REQUESTED')) && (
        <div className="bg-amber-50/60 border border-amber-200 rounded-xl p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-base font-semibold text-amber-950 flex items-center gap-2">
              <AlertCircleIcon className="w-5 h-5 text-amber-700" />
              <span>
                Return &amp; Size Exchange Requests (
                {returnRequests.filter((r) => r.status === 'REQUESTED').length} pending)
              </span>
            </h2>
            <span className="text-xs text-amber-800 font-medium">Customer Self-Service Oversight</span>
          </div>

          {returnRequests.length === 0 ? (
            <p className="text-xs text-stone-500 py-2">No return or exchange requests recorded.</p>
          ) : (
            <div className="divide-y divide-amber-200/60">
              {returnRequests.map((ret) => (
                <div key={ret.id} className="pt-3 pb-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-brand-maroon">
                        Order {ret.order?.orderNumber || ret.orderId}
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.2 rounded-full font-bold uppercase tracking-wider ${
                          ret.status === 'APPROVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : ret.status === 'REJECTED'
                            ? 'bg-stone-200 text-stone-700'
                            : 'bg-amber-200 text-amber-900'
                        }`}
                      >
                        {ret.status}
                      </span>
                    </div>
                    <p className="text-stone-700 mt-0.5">
                      <span className="font-semibold">Reason:</span> {ret.reason}
                    </p>
                    <p className="text-[11px] text-stone-500">
                      Submitted on {new Date(ret.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
                    </p>
                  </div>

                  {ret.status === 'REQUESTED' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`approve-return-btn-${ret.id}`}
                        disabled={isProcessingReturn === ret.id}
                        onClick={() => handleUpdateReturnStatus(ret.id, 'APPROVED')}
                        className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
                      >
                        {isProcessingReturn === ret.id ? 'Processing...' : 'Approve Exchange / Return'}
                      </button>
                      <button
                        type="button"
                        data-testid={`reject-return-btn-${ret.id}`}
                        disabled={isProcessingReturn === ret.id}
                        onClick={() => handleUpdateReturnStatus(ret.id, 'REJECTED')}
                        className="px-3 py-1.5 bg-white border border-stone-300 hover:bg-stone-50 text-stone-700 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Orders Table */}
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShoppingBagIcon className="w-5 h-5 text-brand-maroon" />
            <h2 className="font-serif text-base font-medium text-stone-900">
              Customer Orders ({orders.length})
            </h2>
          </div>

          {/* Orders and UTR Ledger Multi-Format Export Suite */}
          <div className="flex items-center gap-2 flex-wrap" data-testid="orders-export-toolbar">
            <button
              type="button"
              onClick={handleExportCsv}
              data-testid="orders-export-csv-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-emerald-300 text-emerald-800 rounded-lg text-xs font-semibold hover:bg-emerald-50 transition-colors shadow-sm"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
              <span>Export CSV (.csv)</span>
            </button>
            <button
              onClick={() => exportOrdersToPdf(orders)}
              data-testid="orders-export-pdf-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-red-300 text-red-800 rounded-lg text-xs font-semibold hover:bg-red-50 transition-colors shadow-sm"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-red-600"></span>
              <span>Export PDF (.pdf)</span>
            </button>
            <Link
              href={`/admin/orders/bulk-packing-slips?ids=${encodeURIComponent(orders.slice(0, 20).map((o) => o.id).join(','))}`}
              data-testid="orders-bulk-slips-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-stone-300 text-stone-800 rounded-lg text-xs font-semibold hover:bg-stone-50 transition-colors shadow-sm"
            >
              <span>Bulk Packing Slips</span>
            </Link>
            <Link
              href={`/admin/orders/bulk-labels?ids=${encodeURIComponent(orders.slice(0, 20).map((o) => o.id).join(','))}`}
              data-testid="orders-bulk-labels-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-stone-300 text-stone-800 rounded-lg text-xs font-semibold hover:bg-stone-50 transition-colors shadow-sm"
            >
              <span>Bulk Shipping Labels</span>
            </Link>
            <button
              type="button"
              data-testid="orders-bulk-mark-packed-btn"
              onClick={async () => {
                const eligible = orders
                  .filter((o) => o.status === 'PAYMENT_CONFIRMED' || (o.paymentMethod === 'COD' && o.status === 'PENDING_PAYMENT'))
                  .map((o) => o.orderNumber);
                if (eligible.length === 0) {
                  setActionMessage('No confirmed/COD pending orders to mark as packed.');
                  return;
                }
                const res = await fetch('/api/admin/orders/bulk', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ orderNumbers: eligible, action: 'MARK_PACKED' }),
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok) {
                  setActionMessage(`Marked ${data.updatedCount} order(s) as Processing / Packed.`);
                  fetchOrders(statusFilter);
                } else {
                  setErrorMessage(data.error || 'Bulk mark packed failed');
                }
              }}
              className="px-3 py-1.5 bg-blue-700 text-white rounded-lg text-xs font-semibold hover:bg-blue-800 shadow-sm"
            >
              Bulk Mark Packed
            </button>
          </div>
        </div>

        {/* Search, Payment State & Date Filters */}
        <div className="p-4 bg-stone-50/70 border-b border-stone-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              fetchOrders(statusFilter);
            }}
            className="sm:col-span-2 flex gap-2"
          >
            <input
              type="text"
              data-testid="orders-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search order ID, UTR, phone..."
              className="flex-1 text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900"
            />
            <button
              type="submit"
              data-testid="orders-search-submit"
              className="px-3.5 py-2 bg-brand-maroon text-white rounded-lg text-xs font-semibold hover:bg-brand-deepMaroon"
            >
              Search
            </button>
          </form>

          <select
            aria-label="Filter by payment state"
            data-testid="orders-payment-state-filter"
            value={paymentStateFilter}
            onChange={(e) => setPaymentStateFilter(e.target.value)}
            className="text-xs border border-stone-300 rounded-lg px-2.5 py-2 bg-white text-stone-800"
          >
            <option value="ALL">All Payment States</option>
            <option value="awaiting_payment">Awaiting Payment</option>
            <option value="under_review">Under Review</option>
            <option value="paid">Paid</option>
            <option value="paid_late">Paid Late</option>
            <option value="amount_mismatch">Amount Mismatch</option>
            <option value="failed">Failed</option>
            <option value="expired">Expired</option>
            <option value="refund_pending">Refund Pending</option>
            <option value="refunded">Refunded</option>
          </select>

          <input
            type="date"
            aria-label="Orders from date"
            data-testid="orders-date-from"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="text-xs border border-stone-300 rounded-lg px-2.5 py-2 bg-white text-stone-800"
          />

          <input
            type="date"
            aria-label="Orders to date"
            data-testid="orders-date-to"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="text-xs border border-stone-300 rounded-lg px-2.5 py-2 bg-white text-stone-800"
          />

          <label className="sm:col-span-2 lg:col-span-5 inline-flex items-center gap-2 text-[13px] font-medium text-stone-800 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={includeTestData}
              onChange={(e) => setIncludeTestData(e.target.checked)}
              data-testid="toggle-show-test-data"
              className="h-4 w-4 rounded border-stone-300 text-brand-maroon"
            />
            <span>Show test data</span>
          </label>
        </div>

        {loading ? (
          <div className="p-12 text-center text-xs text-stone-400">Loading orders...</div>
        ) : orders.length === 0 ? (
          <div className="p-12 text-center text-xs text-stone-500">
            No customer orders found matching selected filter.
          </div>
        ) : (
          <>
            {/* Desktop Orders Table */}
            <AdminResponsiveTable
              tableId="admin-orders"
              caption="Customer orders"
              desktopOnly={true}
              rows={orders}
              getRowId={(ord) => ord.orderNumber}
              columns={[
                {
                  key: 'orderId',
                  header: 'Order ID',
                  priority: 'primary',
                  locked: true,
                  stickyLeft: true,
                  cellClassName: 'font-mono font-semibold text-brand-maroon whitespace-nowrap',
                  renderCell: (ord) => (
                    <>
                      <span>{ord.orderNumber}</span>
                      {ord.isTestOrder && (
                        <span
                          data-testid="test-order-badge"
                          className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[9px] font-sans uppercase"
                        >
                          TEST
                        </span>
                      )}
                    </>
                  ),
                },
                {
                  key: 'customer',
                  header: 'Customer & City',
                  priority: 'primary',
                  renderCell: (ord) => (
                    <div>
                      <span className="font-medium text-stone-900 block">{ord.shippingAddress.name}</span>
                      <span className="text-[11px] text-stone-500 block">
                        {ord.shippingAddress.city}, {ord.shippingAddress.stateName} &bull; {ord.shippingAddress.phone}
                      </span>
                    </div>
                  ),
                },
                {
                  key: 'items',
                  header: 'Items',
                  priority: 'secondary',
                  cellClassName: 'text-stone-600',
                  renderCell: (ord) => (
                    <TruncatedCell
                      text={ord.items.map((i) => `${i.quantity}x ${i.title}`).join(', ')}
                      maxWidthClass="max-w-[140px]"
                    />
                  ),
                  renderExpanderValue: (ord) => ord.items.map((i) => `${i.quantity}x ${i.title}`).join(', '),
                },
                {
                  key: 'payable',
                  header: 'Payable (₹)',
                  priority: 'primary',
                  cellClassName: 'font-semibold text-stone-900 whitespace-nowrap',
                  renderCell: (ord) => formatPrice(ord.totalPaise),
                },
                {
                  key: 'paymentStatus',
                  header: 'Payment Status',
                  priority: 'primary',
                  cellClassName: 'whitespace-nowrap',
                  renderCell: (ord) => (
                    <>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wider ${
                          ord.payment?.status === 'VERIFIED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : ord.payment?.status === 'AWAITING_VERIFICATION'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-stone-100 text-stone-700'
                        }`}
                      >
                        {humanizePaymentStatus(ord.payment?.status)}
                      </span>
                      {ord.payment?.claimedUtr && (
                        <span className="block text-[10px] font-mono text-stone-500 mt-0.5">
                          UTR: {ord.payment.claimedUtr}
                        </span>
                      )}
                    </>
                  ),
                },
                {
                  key: 'orderStatus',
                  header: 'Order Status',
                  priority: 'primary',
                  cellClassName: 'whitespace-nowrap',
                  renderCell: (ord) => (
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold tracking-wide ${
                        ord.status === 'RETURN_REQUESTED'
                          ? 'bg-rose-100 text-rose-900 border border-rose-200'
                          : ord.status === 'PAYMENT_CONFIRMED' || ord.status === 'PROCESSING'
                          ? 'bg-blue-100 text-blue-800'
                          : ord.status === 'SHIPPED' || ord.status === 'DELIVERED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : ord.status === 'CANCELLED'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {humanizeOrderStatus(ord.status)}
                    </span>
                  ),
                },
                {
                  key: 'awb',
                  header: 'Tracking AWB',
                  priority: 'secondary',
                  cellClassName: 'font-mono text-[11px] whitespace-nowrap',
                  renderCell: (ord) =>
                    ord.courierAwb ? (
                      <span className="font-semibold text-stone-800">{ord.courierAwb}</span>
                    ) : (
                      <span className="text-stone-400">Unassigned</span>
                    ),
                },
                {
                  key: 'actions',
                  header: 'Fulfillment Actions',
                  priority: 'primary',
                  locked: true,
                  alignRight: true,
                  cellClassName: 'whitespace-nowrap',
                  renderCell: (ord) => (
                    <div className="flex items-center justify-end gap-1.5 flex-wrap">
                      <Link
                        href={`/admin/orders/${ord.orderNumber}/packing-slip`}
                        target="_blank"
                        className="px-2 py-1 text-stone-700 hover:text-stone-900 bg-white hover:bg-stone-100 rounded text-[11px] font-medium border border-stone-300 transition-colors"
                        title="Print Atelier Packing Slip"
                      >
                        Packing Slip
                      </Link>
                      {(() => {
                        const needsPayment =
                          ord.paymentMethod !== 'COD' &&
                          ord.payment?.status !== 'VERIFIED' &&
                          (ord.status === 'PENDING_PAYMENT' || ord.status === 'AWAITING_PAYMENT_VERIFICATION');
                        const isDispatched = ord.status === 'SHIPPED' || ord.status === 'DELIVERED';
                        const tmpl = isDispatched
                          ? waTemplates.shippingUpdate
                          : needsPayment
                          ? waTemplates.paymentReminder
                          : waTemplates.orderConfirm;
                        const label = isDispatched
                          ? 'WA Track'
                          : needsPayment
                          ? 'WA Pay Remind'
                          : 'WA Confirm';
                        const waUrl = buildWhatsAppConciergeUrl(ord.shippingAddress?.phone, tmpl, {
                          customerName: ord.shippingAddress?.name,
                          orderNumber: ord.orderNumber,
                          total: formatPaiseToRupees(ord.totalPaise),
                          tracking: ord.courierAwb || undefined,
                        });
                        return waUrl ? (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`order-wa-btn-${ord.orderNumber}`}
                            className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 rounded text-[11px] font-semibold transition-colors"
                          >
                            {label}
                          </a>
                        ) : null;
                      })()}
                      {ord.paymentMethod === 'UPI_MERCHANT_QR' &&
                        ord.payment?.status !== 'VERIFIED' && (
                          <button
                            type="button"
                            onClick={() => handleOpenVerifyModal(ord)}
                            className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded text-[11px] font-semibold transition-colors"
                          >
                            Verify Bank Credit
                          </button>
                        )}
                      {ord.status === 'PAYMENT_CONFIRMED' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(ord.orderNumber, 'PROCESSING', 'Atelier packing initiated')}
                          className="px-2.5 py-1 bg-blue-700 hover:bg-blue-800 text-white rounded text-[11px] font-semibold transition-colors"
                        >
                          Mark Processing
                        </button>
                      )}
                      {ord.status === 'PROCESSING' && (
                        <button
                          type="button"
                          onClick={() => {
                            setShippingOrder(ord);
                            setCourierAwb('');
                          }}
                          className="px-2.5 py-1 bg-purple-700 hover:bg-purple-800 text-white rounded text-[11px] font-semibold transition-colors"
                        >
                          Dispatch &amp; AWB
                        </button>
                      )}
                      {(ord.payment?.status === 'VERIFIED' || ord.payment?.status === 'PARTIALLY_REFUNDED' || ord.status === 'PAYMENT_CONFIRMED' || ord.status === 'PROCESSING') && ord.payment?.status !== 'REFUNDED' && (
                        <button
                          type="button"
                          onClick={() => handleOpenRefundModal(ord)}
                          className="px-2 py-1 text-purple-700 hover:text-purple-900 bg-purple-50 hover:bg-purple-100 rounded text-[11px] font-semibold border border-purple-200 transition-colors"
                        >
                          Refund
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="toggle-test-order-btn"
                        onClick={() => handleToggleTestOrder(ord.orderNumber, !ord.isTestOrder)}
                        className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors ${
                          ord.isTestOrder
                            ? 'bg-amber-100 text-amber-950 border-amber-300 hover:bg-amber-200'
                            : 'bg-white text-stone-600 border-stone-300 hover:bg-stone-100'
                        }`}
                      >
                        {ord.isTestOrder ? 'Unmark Test' : 'Mark Test'}
                      </button>
                      {ord.status !== 'SHIPPED' && ord.status !== 'DELIVERED' && ord.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          onClick={() => handleUpdateStatus(ord.orderNumber, 'CANCELLED', 'Cancelled by store manager')}
                          className="px-2 py-1 text-red-600 hover:text-red-800 hover:bg-red-50 rounded text-[11px]"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  ),
                },
              ]}
            />

            {/* Mobile Order Cards */}
            <div className="md:hidden divide-y divide-stone-100" data-testid="orders-mobile-cards">
              {orders.map((ord) => (
                <div key={ord.orderNumber} className="p-4 space-y-2.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-sm text-brand-maroon">
                        {ord.orderNumber}
                      </span>
                      {ord.isTestOrder && (
                        <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-sans uppercase">
                          TEST
                        </span>
                      )}
                      <span className="block text-xs font-medium text-stone-900 mt-0.5">
                        {ord.shippingAddress.name}
                      </span>
                      <span className="block text-xs text-stone-600">
                        {ord.shippingAddress.city}, {ord.shippingAddress.stateName} &bull; {ord.shippingAddress.phone}
                      </span>
                    </div>
                    <span className="text-base font-bold text-stone-900 flex-shrink-0">
                      {formatPrice(ord.totalPaise)}
                    </span>
                  </div>

                  <p className="text-xs text-stone-600 line-clamp-2">
                    {ord.items.map((i) => `${i.quantity}x ${i.title}`).join(', ')}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-800 font-semibold">
                      {humanizePaymentStatus(ord.payment?.status)}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-semibold">
                      {humanizeOrderStatus(ord.status)}
                    </span>
                    {ord.courierAwb && (
                      <span className="font-mono text-stone-700">AWB: {ord.courierAwb}</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Link
                      href={`/admin/orders/${ord.orderNumber}/packing-slip`}
                      target="_blank"
                      className="min-h-[44px] inline-flex items-center px-3 py-2 text-stone-700 bg-white border border-stone-300 rounded-lg text-xs font-medium"
                    >
                      Packing Slip
                    </Link>
                    {ord.paymentMethod === 'UPI_MERCHANT_QR' && ord.payment?.status !== 'VERIFIED' && (
                      <button
                        type="button"
                        onClick={() => handleOpenVerifyModal(ord)}
                        className="min-h-[44px] px-3 py-2 bg-emerald-700 text-white rounded-lg text-xs font-semibold"
                      >
                        Verify Bank Credit
                      </button>
                    )}
                    {ord.status === 'PAYMENT_CONFIRMED' && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(ord.orderNumber, 'PROCESSING', 'Atelier packing initiated')}
                        className="min-h-[44px] px-3 py-2 bg-blue-700 text-white rounded-lg text-xs font-semibold"
                      >
                        Mark Processing
                      </button>
                    )}
                    {ord.status === 'PROCESSING' && (
                      <button
                        type="button"
                        onClick={() => {
                          setShippingOrder(ord);
                          setCourierAwb('');
                        }}
                        className="min-h-[44px] px-3 py-2 bg-purple-700 text-white rounded-lg text-xs font-semibold"
                      >
                        Dispatch &amp; AWB
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Payment Verification Modal */}
      {verifyingOrder && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-stone-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-serif text-lg font-medium text-stone-900">
                Verify UPI Bank Settlement
              </h3>
              <button
                onClick={() => setVerifyingOrder(null)}
                className="text-stone-400 hover:text-stone-600 text-lg leading-none"
              >
                &times;
              </button>
            </div>

            <p className="text-xs text-stone-600">
              Order: <span className="font-mono font-bold text-brand-maroon">{verifyingOrder.orderNumber}</span> &bull; Customer: <span className="font-medium text-stone-800">{verifyingOrder.shippingAddress.name}</span>
            </p>

            {verifyingOrder.payment?.claimedUtr && (
              <div className="p-3 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900">
                Customer Claimed UTR: <span className="font-mono font-bold">{verifyingOrder.payment.claimedUtr}</span>
              </div>
            )}

            <form onSubmit={handleConfirmPaymentVerification} className="space-y-4 text-xs">
              <div>
                <label className="block font-medium text-stone-700 mb-1">
                  Authoritative Bank Transaction ID / Credit Ref *
                </label>
                <input
                  type="text"
                  required
                  value={bankTxnId}
                  onChange={(e) => setBankTxnId(e.target.value)}
                  placeholder="e.g. BANK-TXN-998822"
                  className="w-full font-mono text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
                <span className="text-[10px] text-stone-400 block mt-0.5">
                  Must match the exact transaction reference in your BharatPe / Current Account statement.
                </span>
              </div>

              <div>
                <label className="block font-medium text-stone-700 mb-1">
                  Settlement Amount Confirmed
                </label>
                <span className="font-serif font-bold text-brand-maroon text-base block">
                  {formatPrice(verifyingOrder.totalPaise)}
                </span>
              </div>

              <div>
                <label className="block font-medium text-stone-700 mb-1">
                  Verification Audit Notes
                </label>
                <input
                  type="text"
                  value={verifyNotes}
                  onChange={(e) => setVerifyNotes(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setVerifyingOrder(null)}
                  className="px-4 py-2 border border-stone-300 rounded text-xs text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isVerifying}
                  className="px-4 py-2 bg-emerald-700 text-white rounded text-xs font-semibold hover:bg-emerald-800 disabled:opacity-60"
                >
                  {isVerifying ? 'Verifying...' : 'Confirm Bank Credit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shipping AWB Modal */}
      {shippingOrder && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-stone-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-serif text-lg font-medium text-stone-900">
                Dispatch Order &amp; Assign Courier AWB
              </h3>
              <button
                onClick={() => setShippingOrder(null)}
                className="text-stone-400 hover:text-stone-600 text-lg leading-none"
              >
                &times;
              </button>
            </div>

            <p className="text-xs text-stone-600">
              Order: <span className="font-mono font-bold text-brand-maroon">{shippingOrder.orderNumber}</span>
            </p>

            <form onSubmit={handleConfirmShipping} className="space-y-4 text-xs">
              <div>
                <label className="block font-medium text-stone-700 mb-1">
                  Courier Logistics Partner *
                </label>
                <select
                  data-testid="courier-partner-select"
                  value={selectedCourier}
                  onChange={(e) => setSelectedCourier(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                >
                  <option value="BlueDart Express">BlueDart Express (Air Priority)</option>
                  <option value="Delhivery">Delhivery Direct</option>
                  <option value="DTDC Express">DTDC Express Premium</option>
                  <option value="India Post">India Post Speed Post</option>
                </select>
                {courierAwb.trim() && (
                  <p className="text-[11px] text-stone-600 mt-1" data-testid="courier-tracking-preview">
                    Tracking URL:{' '}
                    {selectedCourier.includes('BlueDart')
                      ? `https://www.bluedart.com/tracking?trackFor=0&trackNo=${encodeURIComponent(courierAwb.trim())}`
                      : selectedCourier.includes('Delhivery')
                      ? `https://www.delhivery.com/track/package/${encodeURIComponent(courierAwb.trim())}`
                      : selectedCourier.includes('DTDC')
                      ? `https://www.dtdc.in/tracking.asp?strCnno=${encodeURIComponent(courierAwb.trim())}`
                      : `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx?consignment=${encodeURIComponent(courierAwb.trim())}`}
                  </p>
                )}
              </div>

              <div>
                <label className="block font-medium text-stone-700 mb-1">
                  Courier AWB / Tracking Reference *
                </label>
                <input
                  type="text"
                  required
                  data-testid="courier-awb-input"
                  value={courierAwb}
                  onChange={(e) => setCourierAwb(e.target.value)}
                  placeholder="e.g. DELHIVERY-BLR-99812"
                  className="w-full font-mono text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShippingOrder(null)}
                  className="px-4 py-2 border border-stone-300 rounded text-xs text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isShipping}
                  className="px-4 py-2 bg-purple-700 text-white rounded text-xs font-semibold hover:bg-purple-800 disabled:opacity-60"
                >
                  {isShipping ? 'Dispatching...' : 'Mark as Dispatched'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Customer Refund Modal */}
      {refundingOrder && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-xl border border-stone-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-serif text-lg font-medium text-stone-900">
                Record Manual Refund Initiation
              </h3>
              <button
                onClick={() => setRefundingOrder(null)}
                className="text-stone-400 hover:text-stone-600 text-lg leading-none"
              >
                &times;
              </button>
            </div>

            <p className="text-xs text-stone-600">
              Order: <span className="font-mono font-bold text-brand-maroon">{refundingOrder.orderNumber}</span> &bull; Paid: {formatPrice(refundingOrder.totalPaise)}
            </p>
            <p className="text-[11px] text-stone-500">
              Note: Automated gateway refunds are inactive. Record manual bank IMPS/NEFT or UPI remittances initiated by the store administrator.
            </p>

            <form onSubmit={handleConfirmRefund} className="space-y-4 text-xs">
              <div>
                <label className="block font-medium text-stone-700 mb-1">
                  Refund Amount (INR) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={refundAmountRupees}
                  onChange={(e) => setRefundAmountRupees(e.target.value)}
                  className="w-full font-mono text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
              </div>

              <div>
                <label className="block font-medium text-stone-700 mb-1">
                  Refund Reason *
                </label>
                <input
                  type="text"
                  required
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="e.g. Customer requested cancellation before dispatch"
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
              </div>

              <div>
                <label className="block font-medium text-stone-700 mb-1">
                  Bank Settlement Reference (IMPS/NEFT/UPI)
                </label>
                <input
                  type="text"
                  value={refundBankRef}
                  onChange={(e) => setRefundBankRef(e.target.value)}
                  placeholder="e.g. IMPS-20261115-998812"
                  className="w-full font-mono text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
                <span className="text-[10px] text-stone-400 block mt-0.5">
                  Leave empty if pending bank ledger remittance.
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setRefundingOrder(null)}
                  className="px-4 py-2 border border-stone-300 rounded text-xs text-stone-700 hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isRefunding}
                  className="px-4 py-2 bg-purple-700 text-white rounded text-xs font-semibold hover:bg-purple-800 disabled:opacity-60"
                >
                  {isRefunding ? 'Recording...' : 'Record Refund Initiation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
