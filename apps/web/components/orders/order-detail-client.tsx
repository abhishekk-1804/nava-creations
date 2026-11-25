'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ShoppingBagIcon,
  ShieldCheckIcon,
  TruckIcon,
  ChevronRightIcon,
  AlertCircleIcon,
  CheckIcon,
  RefreshCwIcon,
  WhatsAppIcon,
  CloseIcon,
  PrinterIcon,
  SparklesIcon,
} from '@/components/icons';
import QRCode from 'qrcode';
import { buildWhatsAppLink, CONFIG } from '@/lib/config';
import { formatIndianDate } from '@/lib/format-utils';
import { OrderDto } from '@/lib/order-service';
import { trackFunnelEvent } from '@/lib/analytics';

interface OrderDetailClientProps {
  orderNumber: string;
  initialOrder: OrderDto;
  signedToken?: string | null;
}

export function OrderDetailClient({ orderNumber, initialOrder, signedToken }: OrderDetailClientProps) {
  const [hydrated, setHydrated] = useState(false);
  const [order, setOrder] = useState<OrderDto | null>(initialOrder);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);
  const [error, setError] = useState<string | null>(null);

  const [utrInput, setUtrInput] = useState('');
  const [isSubmittingUtr, setIsSubmittingUtr] = useState(false);
  const [utrSuccessMsg, setUtrSuccessMsg] = useState<string | null>(null);
  const [utrErrorMsg, setUtrErrorMsg] = useState<string | null>(null);

  const [copiedOrder, setCopiedOrder] = useState(false);
  const [copiedReferral, setCopiedReferral] = useState(false);
  const [clientQrDataUrl, setClientQrDataUrl] = useState<string>('');

  const [origin, setOrigin] = useState<string>(() => {
    const configured = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
    return configured && !/localhost|127\.0\.0\.1/i.test(configured) ? configured : 'https://navacreations.com';
  });
  const [referralCode, setReferralCode] = useState<string>('GLOW-ATELIER');

  useEffect(() => {
    const configured = (process.env.NEXT_PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
    if (configured && !/localhost|127\.0\.0\.1/i.test(configured)) {
      setOrigin(configured);
    } else if (typeof window !== 'undefined' && window.location.origin && !/localhost|127\.0\.0\.1/i.test(window.location.hostname)) {
      setOrigin(window.location.origin);
    }
    try {
      const storageKey = `nava_ref_code`;
      let stored = window.sessionStorage.getItem(storageKey);
      if (!stored) {
        const bytes = new Uint8Array(4);
        window.crypto.getRandomValues(bytes);
        stored = `GLOW-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
        window.sessionStorage.setItem(storageKey, stored);
      }
      setReferralCode(stored);
    } catch {
      // ignore storage errors
    }
  }, []);

  const referralUrl = `${origin}/shop?ref=${referralCode}`;
  const whatsappReferralShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Hey! Discover NAVA Creations for bespoke handcrafted bangles from Bengaluru. Use my invite code "${referralCode}" to get ₹200 off your first bridal or festive order: ${referralUrl}`
  )}`;

  const handleCopyReferral = () => {
    navigator.clipboard.writeText(referralUrl);
    setCopiedReferral(true);
    setTimeout(() => setCopiedReferral(false), 2500);
    trackFunnelEvent('referral_share', { orderNumber, referralCode, action: 'copy_link' });
  };

  const [upiIntent, setUpiIntent] = useState<{
    upiUri: string;
    qrDataUrl: string;
    appDeepLinks: {
      gpay: string;
      phonepe: string;
      paytm: string;
      bhim: string;
      genericUpi: string;
    };
    upiVpa: string;
    merchantName: string;
    amountRupees: string;
  } | null>(null);

  const [notifications, setNotifications] = useState<Array<{
    channel: string;
    recipient: string;
    status: string;
    timestamp: string;
  }>>([]);

  // Customer Self-Service States (Cancellation & Return/Exchange)
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('Changed mind / No longer needed');
  const [customCancelReason, setCustomCancelReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);

  const [showReturnModal, setShowReturnModal] = useState(false);
  const [returnReason, setReturnReason] = useState('Need Different Bangle Size 2.2–2.8');
  const [returnRequestedSize, setReturnRequestedSize] = useState('2.4');
  const [returnNotes, setReturnNotes] = useState('');
  const [isSubmittingReturn, setIsSubmittingReturn] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [returnSuccess, setReturnSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (initialOrder) {
      setOrder(initialOrder);
      setLoading(false);
      return;
    }
    const fetchOrder = async () => {
      try {
        const search = typeof window !== 'undefined' ? window.location.search : '';
        const url = `/api/orders/${orderNumber}${search}`;
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error('Order not found');
        }
        const data = await res.json();
        setOrder(data.order);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Failed to fetch order details');
      } finally {
        setLoading(false);
      }
    };

    fetchOrder();
  }, [orderNumber, initialOrder]);

  // Live Status Polling & Notifications fetch
  useEffect(() => {
    if (!order) return;
    const isPaid =
      order.payment?.status === 'VERIFIED' ||
      order.status === 'PAYMENT_CONFIRMED' ||
      order.status === 'PROCESSING' ||
      order.status === 'SHIPPED' ||
      order.status === 'DELIVERED' ||
      order.paymentMethod === 'COD';

    const fetchStatusAndNotifications = async () => {
      try {
        const search = typeof window !== 'undefined' ? window.location.search : '';
        const res = await fetch(`/api/orders/${orderNumber}/payment-status${search}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data.notifications) {
            setNotifications(data.notifications);
          }
          if (!isPaid && (data.paymentStatus === 'PAID' || data.paymentStatus === 'CONFIRMED' || data.paymentStatus === 'VERIFIED')) {
            const orderRes = await fetch(`/api/orders/${orderNumber}${search}`);
            if (orderRes.ok) {
              const orderData = await orderRes.json();
              setOrder(orderData.order);
            }
          }
        }
      } catch (_e) {
        // Silently catch network glitches during background polling
      }
    };

    fetchStatusAndNotifications();

    if (!isPaid) {
      fetch('/api/payments/create-intent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(signedToken ? { 'x-order-access-token': signedToken } : {}),
        },
        body: JSON.stringify({ orderNumber }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((intent) => {
          if (intent?.upiUri) setUpiIntent(intent);
        })
        .catch(() => {});

      const interval = setInterval(fetchStatusAndNotifications, 2000);
      return () => clearInterval(interval);
    }

    return undefined;
  }, [order, order?.status, order?.payment?.status, orderNumber]);

  // Generate client-side fallback QR data URL
  useEffect(() => {
    if (!order || order.paymentMethod === 'COD') return;
    const isPaymentConfirmed =
      order.payment?.status === 'VERIFIED' ||
      order.status === 'PAYMENT_CONFIRMED' ||
      order.status === 'PROCESSING' ||
      order.status === 'SHIPPED' ||
      order.status === 'DELIVERED';
    if (isPaymentConfirmed) return;

    const vpa = upiIntent?.upiVpa || 'nava.creations@bharatpe';
    const amountRupeesVal = (order.totalPaise / 100).toFixed(2);
    const tr = encodeURIComponent(order.orderNumber);
    const tn = encodeURIComponent(`Order ${order.orderNumber}`);
    const pn = encodeURIComponent(upiIntent?.merchantName || 'NAVA CREATIONS');
    const uri = `upi://pay?pa=${vpa}&pn=${pn}&mc=5944&mode=02&am=${amountRupeesVal}&cu=INR&tr=${tr}&tn=${tn}`;

    QRCode.toDataURL(uri, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#1C1917',
        light: '#FFFFFF',
      },
    })
      .then((url) => setClientQrDataUrl(url))
      .catch(() => {});
  }, [order, upiIntent]);

  const handleCopyOrderId = () => {
    navigator.clipboard.writeText(orderNumber);
    setCopiedOrder(true);
    setTimeout(() => setCopiedOrder(false), 2000);
  };

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    setUtrErrorMsg(null);
    setUtrSuccessMsg(null);

    const cleanUtr = utrInput.trim();
    if (!/^\d{12}$/.test(cleanUtr)) {
      setUtrErrorMsg('Please enter a valid 12-digit numeric Indian Bank UTR reference.');
      return;
    }

    setIsSubmittingUtr(true);

    try {
      const res = await fetch(`/api/orders/${orderNumber}/submit-utr`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(signedToken ? { 'x-order-access-token': signedToken } : {}),
        },
        body: JSON.stringify({ claimedUtr: cleanUtr }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to submit UPI reference');
      }

      setUtrSuccessMsg(data.message || 'UTR reference recorded successfully.');
      setOrder(data.order);
      setUtrInput('');
    } catch (err: unknown) {
      setUtrErrorMsg(err instanceof Error ? err.message : 'Error submitting UTR reference');
    } finally {
      setIsSubmittingUtr(false);
    }
  };

  const handleCancelOrder = async () => {
    setIsCancelling(true);
    setCancelError(null);
    try {
      const finalReason = customCancelReason ? `${cancelReason}: ${customCancelReason}` : cancelReason;
      const res = await fetch(`/api/orders/${orderNumber}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(signedToken ? { 'x-order-access-token': signedToken } : {}),
        },
        body: JSON.stringify({ reason: finalReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to cancel order');
      }
      setCancelSuccess(data.message || 'Order has been successfully cancelled.');
      setShowCancelModal(false);
      setOrder((prev) => (prev ? { ...prev, status: 'CANCELLED' } : prev));
    } catch (err: unknown) {
      setCancelError(err instanceof Error ? err.message : 'Failed to cancel order');
    } finally {
      setIsCancelling(false);
    }
  };

  const handleReturnRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmittingReturn(true);
    setReturnError(null);
    try {
      const res = await fetch(`/api/orders/${orderNumber}/return-request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(signedToken ? { 'x-order-access-token': signedToken } : {}),
        },
        body: JSON.stringify({
          reason: returnReason,
          requestedSize: returnReason.includes('Size') ? returnRequestedSize : undefined,
          conditionNotes: returnNotes || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit return / exchange request');
      }
      setReturnSuccess(data.message || 'Return / size exchange request submitted successfully.');
      setShowReturnModal(false);
      setOrder((prev) => (prev ? { ...prev, status: 'RETURN_REQUESTED' } : prev));
    } catch (err: unknown) {
      setReturnError(err instanceof Error ? err.message : 'Failed to submit return request');
    } finally {
      setIsSubmittingReturn(false);
    }
  };

  const formatPrice = (paise: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(paise / 100);
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center">
        <p className="text-sm text-stone-500">Loading order details...</p>
      </div>
    );
  }

  if (error || !order) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-20 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
          <AlertCircleIcon className="w-8 h-8" />
        </div>
        <h1 className="font-serif text-2xl text-stone-900">Order Not Found</h1>
        <p className="text-xs text-stone-600 max-w-md mx-auto">
          We could not locate reference <span className="font-mono font-semibold">{orderNumber}</span>. Please verify the link or contact our studio on WhatsApp.
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-2 px-6 py-2.5 bg-brand-maroon text-white rounded text-xs font-semibold hover:bg-brand-deepMaroon"
        >
          <span>Return to Homepage</span>
        </Link>
      </div>
    );
  }

  const isCod = order.paymentMethod === 'COD';
  const isPaymentVerified =
    order.payment?.status === 'VERIFIED' ||
    (order.payment?.status as string) === 'PAID' ||
    (order as any).paymentStatus === 'PAID' ||
    order.status === 'PAYMENT_CONFIRMED' ||
    order.status === 'PROCESSING' ||
    order.status === 'SHIPPED' ||
    order.status === 'OUT_FOR_DELIVERY' ||
    order.status === 'DELIVERED' ||
    order.status === 'RETURN_REQUESTED' ||
    order.status === 'RETURNED' ||
    order.status === 'CLOSED';
  const isPaid = isPaymentVerified || isCod;
  const isCodDispatchedOrCollected =
    isCod &&
    (['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'CLOSED'].includes(order.status) ||
      order.payment?.status === 'COLLECTED');
  const canShowOrderReceipt = isPaymentVerified || isCodDispatchedOrCollected;
  const hasSubmittedUtr = Boolean(order.payment?.claimedUtr);
  const isCancellable = ['PENDING_PAYMENT', 'AWAITING_PAYMENT_VERIFICATION', 'PAYMENT_CONFIRMED', 'PROCESSING'].includes(order.status);
  const isReturnable = order.status === 'DELIVERED';
  const amountRupees = (order.totalPaise / 100).toFixed(2);
  const supportPhone = CONFIG.whatsapp.number || '917204628513';
  const waHelpText = `Hi NAVA Creations, I need help with Order ${order.orderNumber} (₹${amountRupees}).`;
  const waHelpUrl = buildWhatsAppLink(waHelpText, supportPhone);

  // Determine current 5-stage timeline index
  let currentStage = 1;
  if (order.status === 'DELIVERED') {
    currentStage = 5;
  } else if (order.status === 'SHIPPED' || order.status === 'OUT_FOR_DELIVERY') {
    currentStage = 4;
  } else if (order.status === 'PROCESSING') {
    currentStage = 2;
  } else if (isPaid) {
    currentStage = 1;
  } else {
    currentStage = 0; // Stage 1 is awaiting payment
  }

  if (!hydrated) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="bg-white rounded-xl border border-stone-200 p-8 text-center text-xs text-stone-500">
          Loading order {orderNumber}...
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <Link href="/shop" className="hover:text-brand-maroon">
          Shop
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium">Order {order.orderNumber}</span>
      </nav>

      {/* Header Banner */}
      <div className="bg-white rounded-xl border border-stone-200 p-6 sm:p-8 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
              Order {order.orderNumber}
            </h1>
            <button
              type="button"
              onClick={handleCopyOrderId}
              data-testid="copy-order-id-btn"
              className="px-2.5 py-1 text-xs bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-md border border-stone-300 font-medium transition-colors"
            >
              {copiedOrder ? 'Copied!' : 'Copy ID'}
            </button>
            <span
              className={`text-xs px-2.5 py-1 rounded-full font-semibold uppercase tracking-wider ${
                order.status === 'CANCELLED'
                  ? 'bg-red-100 text-red-900 border border-red-200'
                  : isPaymentVerified || order.status === 'PAYMENT_CONFIRMED' || order.status === 'PROCESSING'
                  ? 'bg-emerald-100 text-emerald-800'
                  : order.status === 'AWAITING_PAYMENT_VERIFICATION'
                  ? 'bg-amber-100 text-amber-900'
                  : 'bg-stone-100 text-stone-800'
              }`}
            >
              {order.status.replace(/_/g, ' ')}
            </span>
          </div>
          <p className="text-xs text-stone-500">
            Placed on {formatIndianDate(order.createdAt, { dateStyle: 'long' })} &bull; Dispatched from Bengaluru Workshop
          </p>
        </div>

        <div className="text-left md:text-right">
          <span className="text-xs text-stone-500 block">Total Amount</span>
          <span className="font-serif text-2xl font-bold text-brand-maroon">
            {formatPrice(order.totalPaise)}
          </span>
        </div>
      </div>

      {cancelSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckIcon className="w-4 h-4 text-emerald-700" />
            <span>{cancelSuccess}</span>
          </div>
        </div>
      )}

      {returnSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckIcon className="w-4 h-4 text-emerald-700" />
            <span>{returnSuccess}</span>
          </div>
        </div>
      )}

      {/* Customer Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-white rounded-xl border border-stone-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {/* WhatsApp Support Button */}
          <a
            href={waHelpUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="whatsapp-help-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-xs font-semibold transition-colors"
          >
            <WhatsAppIcon className="w-4 h-4 text-emerald-600" />
            <span>Need Help with This Order?</span>
          </a>

          {/* Printable Order Receipt Button (Rendered ONLY when paid or after dispatch for COD) */}
          {canShowOrderReceipt && (
            <button
              type="button"
              data-testid="print-invoice-btn"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-300 rounded-lg text-xs font-medium transition-colors"
            >
              <PrinterIcon className="w-4 h-4 text-stone-600" />
              <span>Print Order Receipt</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Cancellation Button (Pre-Dispatch Only) */}
          {isCancellable && (
            <button
              type="button"
              data-testid="cancel-order-btn"
              onClick={() => {
                setCancelError(null);
                setShowCancelModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-lg text-xs font-semibold transition-colors"
            >
              <span>Cancel Order</span>
            </button>
          )}

          {/* Size Exchange / Return Button (Delivered Orders Only) */}
          {isReturnable && (
            <button
              type="button"
              data-testid="request-return-btn"
              onClick={() => {
                setReturnError(null);
                setShowReturnModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-brand-cream hover:bg-brand-sand text-brand-maroon border border-brand-sand rounded-lg text-xs font-semibold transition-colors"
            >
              <span>Request Size Exchange / Return</span>
            </button>
          )}
        </div>
      </div>

      {/* Cancel Order Modal */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-stone-200 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-serif text-lg font-medium text-stone-900">Cancel Order</h3>
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="text-stone-400 hover:text-stone-600"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            {cancelError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
                <AlertCircleIcon className="w-4 h-4 text-red-600 flex-shrink-0" />
                <span>{cancelError}</span>
              </div>
            )}

            <div className="space-y-3">
              <p className="text-xs text-stone-600">
                Are you sure you want to cancel Order <span className="font-mono font-bold text-stone-900">{order.orderNumber}</span>? Reserved stock will be automatically returned to our atelier inventory.
              </p>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Reason for Cancellation
                </label>
                <select
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                >
                  <option value="Changed mind / No longer needed">Changed mind / No longer needed</option>
                  <option value="Need different bangle size (2.2, 2.4, 2.6, 2.8)">Need different bangle size (2.2, 2.4, 2.6, 2.8)</option>
                  <option value="Want to change delivery address">Want to change delivery address</option>
                  <option value="Ordered by mistake">Ordered by mistake</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Additional Notes (Optional)
                </label>
                <input
                  type="text"
                  data-testid="cancel-reason-input"
                  value={customCancelReason}
                  onChange={(e) => setCustomCancelReason(e.target.value)}
                  placeholder="e.g. Need to reorder in 2.6 instead of 2.4"
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="px-4 py-2 border border-stone-300 text-stone-700 rounded-lg text-xs font-medium hover:bg-stone-50"
              >
                Keep Order
              </button>
              <button
                type="button"
                data-testid="confirm-cancel-order-btn"
                disabled={isCancelling}
                onClick={handleCancelOrder}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-60"
              >
                {isCancelling ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Return & Size Exchange Modal */}
      {showReturnModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-stone-200 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-serif text-lg font-medium text-stone-900">Request Size Exchange / Return</h3>
              <button
                type="button"
                onClick={() => setShowReturnModal(false)}
                className="text-stone-400 hover:text-stone-600"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            {returnError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-xs rounded-lg flex items-center gap-2">
                <AlertCircleIcon className="w-4 h-4 text-red-600 flex-shrink-0" />
                <span>{returnError}</span>
              </div>
            )}

            <form onSubmit={handleReturnRequest} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-stone-800 mb-2">
                  Select Reason:
                </label>
                <div className="space-y-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="returnReason"
                      data-testid="return-reason-size"
                      value="Need Different Bangle Size 2.2–2.8"
                      checked={returnReason === 'Need Different Bangle Size 2.2–2.8'}
                      onChange={(e) => setReturnReason(e.target.value)}
                      className="text-brand-maroon focus:ring-brand-maroon"
                    />
                    <span>Need Different Bangle Size (2.2–2.8)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="returnReason"
                      data-testid="return-reason-damaged"
                      value="Damaged in Transit"
                      checked={returnReason === 'Damaged in Transit'}
                      onChange={(e) => setReturnReason(e.target.value)}
                      className="text-brand-maroon focus:ring-brand-maroon"
                    />
                    <span>Damaged in Transit</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="returnReason"
                      data-testid="return-reason-quality"
                      value="Quality Issue"
                      checked={returnReason === 'Quality Issue'}
                      onChange={(e) => setReturnReason(e.target.value)}
                      className="text-brand-maroon focus:ring-brand-maroon"
                    />
                    <span>Quality Issue / Defect</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="returnReason"
                      data-testid="return-reason-other"
                      value="Other"
                      checked={returnReason === 'Other'}
                      onChange={(e) => setReturnReason(e.target.value)}
                      className="text-brand-maroon focus:ring-brand-maroon"
                    />
                    <span>Other</span>
                  </label>
                </div>
              </div>

              {returnReason === 'Need Different Bangle Size 2.2–2.8' && (
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Select Replacement Indian Bangle Size:
                  </label>
                  <select
                    data-testid="return-size-select"
                    value={returnRequestedSize}
                    onChange={(e) => setReturnRequestedSize(e.target.value)}
                    className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                  >
                    <option value="2.2">2.2 (Small - 54.0 mm)</option>
                    <option value="2.4">2.4 (Medium-Small - 57.2 mm)</option>
                    <option value="2.6">2.6 (Standard Medium - 60.3 mm)</option>
                    <option value="2.8">2.8 (Large - 63.5 mm)</option>
                    <option value="2.10">2.10 (Extra Large - 66.7 mm)</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Condition &amp; Comments
                </label>
                <textarea
                  rows={3}
                  data-testid="return-notes-input"
                  value={returnNotes}
                  onChange={(e) => setReturnNotes(e.target.value)}
                  placeholder="Describe the issue or packaging condition..."
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setShowReturnModal(false)}
                  className="px-4 py-2 border border-stone-300 text-stone-700 rounded-lg text-xs font-medium hover:bg-stone-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="confirm-return-request-btn"
                  disabled={isSubmittingReturn}
                  className="px-4 py-2 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  {isSubmittingReturn ? 'Submitting...' : 'Submit Exchange / Return Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5-Stage Visual Order & Shipment Timeline */}
      <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-stone-100 pb-3">
          <h2 className="font-serif text-base sm:text-lg font-medium text-stone-900 flex items-center gap-2">
            <TruckIcon className="w-5 h-5 text-brand-maroon" />
            <span>Order &amp; Delivery Progress</span>
          </h2>
          <span className="text-xs font-semibold text-stone-600">
            Stage {Math.max(1, currentStage)} of 5
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
          {[
            {
              step: 1,
              label: isPaid
                ? isCod
                  ? 'Order Confirmed (COD Booked)'
                  : 'Order Confirmed (Payment Verified)'
                : 'Awaiting Payment Confirmation',
              desc: isPaid ? 'Payment verified & order booked' : 'Pending UPI or bank verification',
            },
            { step: 2, label: 'Artisan Craft & QC', desc: 'Handcrafted by Bengaluru artisans' },
            { step: 3, label: 'Keepsake Box Packing', desc: 'Secure protective velvet box packing' },
            { step: 4, label: 'Dispatched via Courier', desc: 'In-transit with air express partner' },
            { step: 5, label: 'Delivered', desc: 'Handed over at your doorstep' },
          ].map((s) => {
            const isStep1Pending = s.step === 1 && !isPaid;
            const isPassed = !isStep1Pending && currentStage >= s.step;
            const isCurrent = (currentStage === s.step) || (s.step === 1 && isStep1Pending);
            return (
              <div
                key={s.step}
                className={`p-3.5 rounded-xl border flex flex-col justify-between transition-all ${
                  isStep1Pending
                    ? 'border-amber-400 bg-amber-50/70 ring-2 ring-amber-400/30'
                    : isPassed
                    ? 'border-emerald-300 bg-emerald-50/60'
                    : isCurrent
                    ? 'border-brand-maroon bg-brand-cream/60 ring-2 ring-brand-maroon/20'
                    : 'border-stone-200 bg-stone-50/40 opacity-70'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      isStep1Pending
                        ? 'bg-amber-500 text-white animate-pulse'
                        : isPassed
                        ? 'bg-emerald-600 text-white'
                        : isCurrent
                        ? 'bg-brand-maroon text-white'
                        : 'bg-stone-200 text-stone-600'
                    }`}
                  >
                    {isStep1Pending ? '!' : isPassed ? <CheckIcon className="w-3.5 h-3.5" /> : s.step}
                  </span>
                  {isStep1Pending ? (
                    <span className="text-[9px] font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.2 rounded border border-amber-300">
                      Pending Payment
                    </span>
                  ) : isCurrent ? (
                    <span className="text-[9px] font-semibold text-brand-maroon bg-white px-1.5 py-0.2 rounded border border-brand-sand">
                      Active
                    </span>
                  ) : null}
                </div>
                <div>
                  <span className="text-xs font-semibold text-stone-900 block">{s.label}</span>
                  <p className="text-[10px] text-stone-500 mt-0.5 leading-snug">{s.desc}</p>
                </div>
              </div>
            );
          })}
        </div>
        {order.courierAwb && (
          <div className="p-3 bg-brand-cream/50 border border-brand-sand rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-semibold text-stone-900">Courier Partner: {order.courierName || 'BlueDart Express'}</span>
              <span className="text-stone-600 block">AWB Code: <span className="font-mono font-bold text-stone-900">{order.courierAwb}</span></span>
            </div>
            <a
              href={order.trackingUrl || `https://www.bluedart.com/tracking?awb=${order.courierAwb}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-stone-900 text-white font-semibold rounded text-xs hover:bg-stone-800 transition-colors self-start sm:self-auto"
            >
              <span>Track on BlueDart</span>
              <ChevronRightIcon className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </div>

      {/* Multi-Channel Confirmation Strip */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-2">
          <span className="font-serif text-sm font-medium text-stone-900">
            Multi-Channel Dispatch Notification Status
          </span>
          <a
            href={buildWhatsAppLink(`Hello NAVA Atelier, I am requesting the verified digital receipt for Order ${order.orderNumber}`)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="save-receipt-whatsapp-btn"
            className="inline-flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1 rounded-lg font-medium transition-colors"
          >
            <WhatsAppIcon className="w-3.5 h-3.5 text-emerald-600" />
            <span>Save Receipt on WhatsApp</span>
          </a>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {[
            { channel: 'SMS', label: 'SMS Notification', icon: '📱', desc: 'Fast2SMS Delivery Gateway' },
            { channel: 'WHATSAPP', label: 'WhatsApp Notification', icon: '💬', desc: 'Meta Cloud API + wa.me' },
            { channel: 'EMAIL', label: 'Email Receipt', icon: '✉️', desc: 'Resend / SMTP Delivery' },
          ].map((c) => {
            const log = notifications.find((n) => n.channel === c.channel);
            const statusText =
              log?.status === 'DELIVERED'
                ? 'Delivered'
                : log?.status === 'SENT'
                ? 'Sent'
                : log?.status === 'FAILED'
                ? 'Failed'
                : 'Queued';
            const badgeClass =
              statusText === 'Delivered' || statusText === 'Sent'
                ? 'bg-emerald-100 text-emerald-800'
                : statusText === 'Failed'
                ? 'bg-red-100 text-red-700'
                : 'bg-stone-200 text-stone-600';
            return (
              <div key={c.channel} className="p-2.5 rounded-lg border border-stone-200 bg-stone-50 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-base">{c.icon}</span>
                  <div>
                    <span className="text-xs font-semibold text-stone-800 block">{c.label}</span>
                    <span className="text-[10px] text-stone-500">{c.desc}</span>
                  </div>
                </div>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${badgeClass}`}>
                  {statusText}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Payment Verification & Instructions */}
        <div className="lg:col-span-7 space-y-6">
          {order.status === 'CANCELLED' ? (
            <div className="bg-white rounded-xl border border-red-200 p-6 sm:p-8 shadow-sm space-y-5">
              <div className="flex items-center gap-3 text-red-700">
                <AlertCircleIcon className="w-6 h-6 flex-shrink-0" />
                <h2 className="font-serif text-lg font-medium text-stone-900">
                  Order Cancelled — Inventory Reservation Released
                </h2>
              </div>
              <p className="text-xs text-stone-600 leading-relaxed">
                This order was cancelled because the checkout lease or payment verification window elapsed without confirmed bank settlement. Any temporary stock holds have been returned to our studio workshop.
              </p>
              {(order.paymentState === 'refund_pending' ||
                order.paymentState === 'refunded' ||
                order.payment?.status === 'REFUNDED' ||
                order.payment?.status === 'PARTIALLY_REFUNDED') && (
                <div
                  className="p-4 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900 space-y-1"
                  data-testid="order-refund-status-banner"
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <RefreshCwIcon className="w-5 h-5 text-purple-700" />
                    <span>
                      {order.paymentState === 'refunded'
                        ? 'Refund Completed'
                        : order.paymentState === 'refund_pending'
                        ? 'Refund Pending — Awaiting Bank Settlement'
                        : order.payment?.status === 'REFUNDED'
                        ? 'Refund Completed'
                        : 'Partial Refund Pending'}
                    </span>
                  </div>
                  <p className="text-[11px] text-purple-800 pl-7 leading-relaxed">
                    {order.paymentState === 'refunded'
                      ? 'Our team has settled your refund via bank/UPI transfer.'
                      : 'Your cancellation refund is queued for bank settlement (typically 2 to 5 business days).'}
                  </p>
                  {order.payment?.gatewayRefundId && (
                    <p className="text-[11px] text-purple-900 pl-7 font-mono font-medium">
                      Settlement Ref: ••{order.payment.gatewayRefundId.slice(-4)}
                    </p>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-3 pt-2">
                <Link
                  href="/shop"
                  className="px-5 py-2.5 bg-brand-maroon text-white text-xs font-semibold rounded-lg hover:bg-brand-deepMaroon transition-colors"
                >
                  Browse Workshop to Re-order
                </Link>
                <a
                  href={buildWhatsAppLink(`Hello NAVA Atelier, inquiring about cancelled order ${order.orderNumber}`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-5 py-2.5 border border-stone-300 text-stone-700 text-xs font-semibold rounded-lg hover:bg-stone-50 transition-colors inline-flex items-center gap-1.5"
                >
                  <WhatsAppIcon className="w-4 h-4 text-emerald-600" />
                  <span>Contact Atelier Support</span>
                </a>
              </div>
            </div>
          ) : isCod ? (
            /* Cash on Delivery */
            <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-4">
              <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-3">
                Cash on Delivery (COD) Instructions — Doorstep Cash Collection
              </h2>
              <div className="p-4 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-700 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-stone-900">
                  <TruckIcon className="w-5 h-5 text-brand-maroon" />
                  <span>Doorstep Cash Collection</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Please keep exact cash of <span className="font-bold text-stone-900">{formatPrice(order.totalPaise)}</span> ready upon arrival. Our courier partner will collect payment at your shipping address before handover.
                </p>
              </div>
            </div>
          ) : (
            /* UPI or NET_BANKING_DIRECT */
            <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-6">
              <div className="flex items-center justify-between border-b border-stone-100 pb-4">
                <h2 className="font-serif text-lg font-medium text-stone-900">
                  {order.paymentMethod === 'NET_BANKING_DIRECT'
                    ? 'Cards & Direct Bank NetBanking Settlement'
                    : 'BharatPe Merchant UPI Payment'}
                </h2>
                <span className="text-[11px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded font-medium">
                  Zero Transaction Surcharge
                </span>
              </div>

              {(order.payment?.status === 'REFUNDED' || order.payment?.status === 'PARTIALLY_REFUNDED') && (
                <div className="p-4 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900 space-y-1">
                  <div className="flex items-center gap-2 font-semibold">
                    <RefreshCwIcon className="w-5 h-5 text-purple-700" />
                    <span>
                      {order.payment.status === 'REFUNDED'
                        ? 'Manual Bank Refund Initiated'
                        : 'Partial Refund Initiated'}
                    </span>
                  </div>
                  <p className="text-[11px] text-purple-800 pl-7 leading-relaxed">
                    A manual refund transfer has been recorded by our atelier team. Interbank settlement via NEFT/IMPS/UPI typically reflects in your source account within 1–3 business days.
                  </p>
                  {order.payment?.gatewayRefundId && (
                    <p className="text-[11px] text-purple-900 pl-7 font-mono font-medium">
                      Bank Settlement Ref: {order.payment.gatewayRefundId}
                    </p>
                  )}
                </div>
              )}

              {isPaymentVerified ? (
                <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-3">
                  <div className="flex items-center justify-between border-b border-emerald-200/60 pb-2">
                    <div className="flex items-center gap-2 font-semibold text-emerald-950 text-sm">
                      <CheckIcon className="w-5 h-5 text-emerald-700" />
                      <span>Verified Digital Payment Receipt</span>
                    </div>
                    <span className="text-[10px] bg-emerald-200/80 text-emerald-900 px-2 py-0.5 rounded font-mono font-bold">
                      PAID &bull; 0% FEE
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                    <div>
                      <span className="text-emerald-700/80 block uppercase tracking-wider text-[9px] font-semibold">Payment Method</span>
                      <span className="font-semibold text-emerald-950">
                        {order.paymentMethod === 'NET_BANKING_DIRECT' ? 'Cards / Direct NetBanking' : 'BharatPe NPCI Merchant UPI'}
                      </span>
                    </div>
                    <div>
                      <span className="text-emerald-700/80 block uppercase tracking-wider text-[9px] font-semibold">Bank / UTR Reference</span>
                      <span className="font-mono font-bold text-emerald-950 select-all">
                        {order.payment?.verifiedTransactionId || order.payment?.claimedUtr || 'BNK-VERIFIED'}
                      </span>
                    </div>
                    <div>
                      <span className="text-emerald-700/80 block uppercase tracking-wider text-[9px] font-semibold">Settled Amount</span>
                      <span className="font-bold text-emerald-950">{formatPrice(order.totalPaise)}</span>
                    </div>
                    <div>
                      <span className="text-emerald-700/80 block uppercase tracking-wider text-[9px] font-semibold">Settlement Time</span>
                      <span className="text-emerald-900 font-mono text-[10px]">
                        {order.payment?.verifiedAt ? new Date(order.payment.verifiedAt).toLocaleString('en-IN') : 'Instant Live Confirmed'}
                      </span>
                    </div>
                  </div>

                  {/* NAVA Wallet Cashback Earned */}
                  <div data-testid="wallet-cashback-badge" className="mt-3 p-3 bg-gradient-to-r from-amber-50 to-brand-cream/80 border border-amber-200 rounded-xl flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <SparklesIcon className="w-4 h-4 text-brand-maroon" />
                      <span className="text-xs font-semibold text-stone-900">NAVA Atelier Wallet Reward</span>
                    </div>
                    <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                      +{formatPrice(Math.round(order.totalPaise * 0.05) + (order.totalPaise >= 349900 ? 25000 : 0))} NAVA Wallet Cashback Credited
                    </span>
                  </div>
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Step 1: Scan & Pay Details */}
                  <div className="space-y-4 text-xs">
                    <p className="text-stone-600 leading-relaxed">
                      {order.paymentMethod === 'NET_BANKING_DIRECT'
                        ? 'Scan our official merchant QR code with any UPI/banking app, or transfer via IMPS/NEFT using the studio details below.'
                        : 'Please scan our official BharatPe UPI QR code below with any UPI application (Google Pay, PhonePe, Paytm, BHIM) or tap a 1-tap app link on your phone.'}
                    </p>

                    <div className="bg-brand-cream/60 rounded-xl border border-brand-sand/70 p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                      <div className="space-y-2">
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-stone-400 block font-semibold">
                            Beneficiary UPI VPA
                          </span>
                          <span className="font-mono font-bold text-stone-900 text-sm select-all">
                            {upiIntent?.upiVpa || 'nava.creations@bharatpe'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-stone-400 block font-semibold">
                            Merchant Name
                          </span>
                          <span className="font-medium text-stone-800">
                            {upiIntent?.merchantName || 'NAVA CREATIONS'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-stone-400 block font-semibold">
                            Exact Amount Payable
                          </span>
                          <span className="font-serif font-bold text-brand-maroon text-lg">
                            {formatPrice(order.totalPaise)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-stone-400 block font-semibold">
                            Order Remarks Tag
                          </span>
                          <span className="font-mono bg-white px-2 py-0.5 rounded border border-stone-200 text-stone-700 font-semibold select-all">
                            NAVA-{order.orderNumber}
                          </span>
                        </div>

                        {/* 1-Tap App Deep links */}
                        <div className="pt-2 space-y-1.5">
                          <span className="text-[10px] uppercase tracking-wider text-stone-500 block font-semibold">
                            1-Tap Mobile Pay:
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            <a
                              href={upiIntent?.appDeepLinks?.gpay || `tez://upi/pay?pa=${upiIntent?.upiVpa || 'nava.creations@bharatpe'}&pn=NAVA%20CREATIONS&mc=5944&mode=02&am=${amountRupees}&cu=INR`}
                              data-testid="gpay-deep-link"
                              className="px-2.5 py-1 bg-stone-900 text-white rounded text-[11px] font-semibold hover:bg-stone-800"
                            >
                              Google Pay
                            </a>
                            <a
                              href={upiIntent?.appDeepLinks?.phonepe || `phonepe://pay?pa=${upiIntent?.upiVpa || 'nava.creations@bharatpe'}&pn=NAVA%20CREATIONS&mc=5944&mode=02&am=${amountRupees}&cu=INR`}
                              data-testid="phonepe-deep-link"
                              className="px-2.5 py-1 bg-purple-700 text-white rounded text-[11px] font-semibold hover:bg-purple-800"
                            >
                              PhonePe
                            </a>
                            <a
                              href={upiIntent?.appDeepLinks?.paytm || `paytmmp://pay?pa=${upiIntent?.upiVpa || 'nava.creations@bharatpe'}&pn=NAVA%20CREATIONS&mc=5944&mode=02&am=${amountRupees}&cu=INR`}
                              data-testid="paytm-deep-link"
                              className="px-2.5 py-1 bg-blue-600 text-white rounded text-[11px] font-semibold hover:bg-blue-700"
                            >
                              Paytm
                            </a>
                            <a
                              href={upiIntent?.appDeepLinks?.bhim || `upi://pay?pa=${upiIntent?.upiVpa || 'nava.creations@bharatpe'}&pn=NAVA%20CREATIONS&mc=5944&mode=02&am=${amountRupees}&cu=INR`}
                              data-testid="bhim-deep-link"
                              className="px-2.5 py-1 bg-emerald-700 text-white rounded text-[11px] font-semibold hover:bg-emerald-800"
                            >
                              BHIM UPI
                            </a>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-col items-center justify-center p-3 bg-white rounded-lg border border-stone-200 text-center">
                        {upiIntent?.qrDataUrl || clientQrDataUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={upiIntent?.qrDataUrl || clientQrDataUrl}
                            alt="Scannable Dynamic NPCI UPI QR"
                            data-testid="upi-qr-image"
                            className="w-40 h-40 rounded-lg shadow-sm"
                          />
                        ) : (
                          <div className="w-36 h-36 bg-stone-50 border border-stone-300 rounded flex flex-col items-center justify-center p-2">
                            <ShoppingBagIcon className="w-8 h-8 text-brand-maroon mb-1" />
                            <span className="text-[9px] font-mono text-stone-500 font-semibold">
                              BHARATPE QR
                            </span>
                            <span className="text-[8px] text-stone-400">
                              Scan with any UPI App
                            </span>
                          </div>
                        )}
                        <span className="text-[10px] text-stone-500 mt-2 block">
                          Instant NPCI Direct Settlement &bull; 0% Fee
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Interactive <details> accordion for manual 12-digit UTR */}
                  <details
                    data-testid="toggle-manual-utr"
                    open
                    className="border-t border-stone-100 pt-4 group"
                  >
                    <summary className="text-xs font-semibold text-stone-700 hover:text-stone-900 cursor-pointer flex items-center justify-between list-none py-1">
                      <span>Having trouble with auto-confirm? Enter 12-Digit UPI Bank UTR</span>
                      <span className="text-stone-400 group-open:rotate-180 transition-transform">▼</span>
                    </summary>

                    <div className="pt-4 space-y-4">
                      {utrSuccessMsg && (
                        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded text-xs">
                          {utrSuccessMsg}
                        </div>
                      )}

                      {utrErrorMsg && (
                        <div className="p-3 bg-red-50 border border-red-200 text-red-900 rounded text-xs">
                          {utrErrorMsg}
                        </div>
                      )}

                      {hasSubmittedUtr ? (
                        <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
                          <div className="flex items-center gap-2 font-semibold">
                            <CheckIcon className="w-4 h-4 text-amber-700" />
                            <span>UTR Reference Recorded</span>
                          </div>
                          <p className="text-[11px] text-amber-800 pl-6">
                            Claimed Reference: <span className="font-mono font-bold">{order.payment?.claimedUtr}</span>
                          </p>
                          <p className="text-[10px] text-amber-700 pl-6">
                            Our atelier manager is currently matching this reference against our bank settlement ledger. You will receive dispatch updates as soon as verified.
                          </p>
                        </div>
                      ) : (
                        <form onSubmit={handleSubmitUtr} className="space-y-3">
                          <p className="text-xs text-stone-600">
                            After making the UPI payment, find the 12-digit UPI Transaction ID / UTR in your GPay/PhonePe receipt and enter it here:
                          </p>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              required
                              maxLength={22}
                              value={utrInput}
                              onChange={(e) => setUtrInput(e.target.value)}
                              placeholder="e.g. 431289110099 (12 digits)"
                              data-testid="modal-utr-input"
                              className="flex-1 text-xs font-mono border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                            />
                            <button
                              type="submit"
                              disabled={isSubmittingUtr}
                              data-testid="modal-utr-submit-btn"
                              className="px-5 py-2 bg-brand-maroon text-white text-xs font-semibold rounded hover:bg-brand-deepMaroon transition-colors disabled:opacity-60"
                            >
                              {isSubmittingUtr ? 'Recording...' : 'Submit UTR Reference'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  </details>
                </div>
              )}
            </div>
          )}

          {/* Delivery Address Card */}
          <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-3">
            <h2 className="font-serif text-base font-medium text-stone-900 border-b border-stone-100 pb-2">
              Shipping Destination
            </h2>
            <div className="text-xs text-stone-700 space-y-1">
              <span className="font-semibold text-stone-900 block">{order.shippingAddress.name}</span>
              <span>{order.shippingAddress.addressLine1}</span>
              {order.shippingAddress.addressLine2 && <span>, {order.shippingAddress.addressLine2}</span>}
              <span className="block">
                {order.shippingAddress.city}, {order.shippingAddress.stateName} — {order.shippingAddress.postalCode}
              </span>
              <span className="block text-stone-500 pt-1">
                Contact: {order.shippingAddress.phone}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Item Breakdown & Studio Guarantee */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-4">
            <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-3">
              Order Breakdown ({order.items.length} piece{order.items.length > 1 ? 's' : ''})
            </h2>

            <div className="divide-y divide-stone-100 space-y-3 text-xs">
              {order.items.map((item) => (
                <div key={item.id} className="pt-3 first:pt-0 space-y-2">
                  <div className="flex justify-between gap-3">
                    <div>
                      <span className="font-medium text-stone-900 block">{item.title}</span>
                      <span className="text-[10px] text-stone-500 font-mono">
                        SKU: {item.sku} &bull; Qty: {item.quantity}
                      </span>
                    </div>
                    <span className="font-semibold text-stone-900 flex-shrink-0">
                      {formatPrice(item.totalPaise)}
                    </span>
                  </div>
                  <div>
                    <Link
                      href={`/products/${item.productSlug || 'regal-kundan-bridal-chuda-kada-set'}?verified=1&orderNumber=${order.orderNumber}#reviews`}
                      data-testid="rate-purchased-item-link"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300/80 rounded-lg text-xs font-semibold transition-colors"
                    >
                      <span className="text-amber-500">★</span>
                      <span>Rate &amp; Review Purchased Piece</span>
                    </Link>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-t border-stone-100 pt-3 space-y-2 text-xs">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal</span>
                <span className="font-semibold text-stone-900">{formatPrice(order.subtotalPaise)}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Pan-India Courier</span>
                <span className="font-medium text-stone-900">
                  {order.shippingPaise === 0 ? 'FREE' : formatPrice(order.shippingPaise)}
                </span>
              </div>
              <div className="border-t border-stone-100 pt-2 flex justify-between items-baseline font-semibold text-sm text-stone-900">
                <span>Total</span>
                <span className="font-serif text-xl font-bold text-brand-maroon">
                  {formatPrice(order.totalPaise)}
                </span>
              </div>
            </div>

            {order.courierAwb && (
              <div className="p-3 bg-stone-50 rounded border border-stone-200 text-xs text-stone-700 space-y-1">
                <span className="font-semibold block text-stone-900">Courier Tracking</span>
                <span>AWB / Reference: <span className="font-mono font-bold">{order.courierAwb}</span></span>
              </div>
            )}
          </div>

          <div className="bg-brand-cream/60 rounded-xl border border-brand-sand/60 p-4 space-y-3 text-xs text-stone-700">
            <div className="flex items-center gap-2">
              <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
              <span>Artisanal Kundan &amp; velvet bangles handcrafted in Bengaluru.</span>
            </div>
            <div className="flex items-center gap-2">
              <TruckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
              <span>Packaged in sturdy keepsake boxes for transit protection.</span>
            </div>
          </div>
        </div>
      </div>

      {/* "Share the Glow — Gift ₹200, Get ₹200" Referral Card */}
      <div
        data-testid="referral-share-card"
        className="bg-gradient-to-r from-amber-50/90 via-brand-cream/80 to-amber-50/90 border border-brand-sand rounded-2xl p-6 sm:p-8 text-left shadow-xs space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-brand-maroon text-brand-gold flex items-center justify-center flex-shrink-0 text-xl shadow-sm">
              ✨
            </div>
            <div>
              <h3 className="font-serif text-lg font-bold text-stone-900">
                Share the Glow &bull; Gift ₹200, Get ₹200
              </h3>
              <p className="text-xs text-stone-600">
                Give friends &amp; family ₹200 off bespoke Bengaluru bangles. Receive ₹200 atelier credit when their order delivers.
              </p>
            </div>
          </div>

          <a
            href={whatsappReferralShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="share-referral-whatsapp-btn"
            onClick={() => {
              trackFunnelEvent('referral_share', { orderNumber, referralCode, action: 'whatsapp_click' });
            }}
            className="inline-flex items-center justify-center gap-2 py-3 px-6 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-semibold transition-colors shadow-xs flex-shrink-0"
          >
            <WhatsAppIcon className="w-4 h-4" />
            <span>Share Invite on WhatsApp</span>
          </a>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1 max-w-xl">
          <div className="flex-1 flex items-center bg-white border border-stone-200 rounded-lg px-3 py-2 text-xs font-mono text-stone-700 truncate shadow-inner">
            <span className="truncate">{referralUrl}</span>
          </div>
          <button
            type="button"
            data-testid="copy-referral-link-btn"
            onClick={handleCopyReferral}
            className="px-4 py-2 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800 transition-colors flex-shrink-0"
          >
            {copiedReferral ? 'Copied!' : 'Copy Invite Link'}
          </button>
        </div>
      </div>

      {/* Bangle Care & Storage Tips */}
      <div className="bg-brand-cream/50 border border-brand-sand/80 rounded-xl p-5 text-left space-y-2 text-xs text-stone-700">
        <div className="flex items-center gap-2 font-semibold text-brand-maroon">
          <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
          <span>Artisan Bangle Care &amp; Preservation Tips:</span>
        </div>
        <p className="text-[11px] text-stone-600 leading-relaxed">
          &bull; <strong>Moisture &amp; Sprays:</strong> Keep Kundan, Lac &amp; Velvet bangles strictly away from direct perfumes, hairspray, and water.<br />
          &bull; <strong>Storage:</strong> Store individual pairs flat inside your provided keepsake box to protect delicate prong stone settings.
        </p>
      </div>

      {/* Printable Order Receipt Container (Rendered ONLY when paid, or after dispatch for COD) */}
      {canShowOrderReceipt && (
        <div id="printable-tax-invoice" className="bg-white rounded-xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-stone-200 pb-6">
            <div>
              <span className="font-serif text-2xl font-normal tracking-wide text-brand-maroon block">
                NAVA CREATIONS
              </span>
              <span className="text-[11px] text-stone-500 uppercase tracking-widest block font-semibold">
                Artisanal Bridal Jewellery Atelier &bull; Bengaluru
              </span>
              <p className="text-xs text-stone-600 mt-2">
                Studio Address: Indiranagar, Bengaluru, Karnataka &bull; State Code: 29
                <br />
                Handcrafted Atelier Order Receipt
              </p>
            </div>
            <div className="text-left sm:text-right text-xs text-stone-600 space-y-1">
              <span className="inline-block px-2.5 py-0.5 rounded bg-brand-cream text-brand-maroon font-bold text-xs">
                ORDER RECEIPT
              </span>
              <p className="font-mono text-stone-900 font-bold pt-1">Receipt #{order.orderNumber}</p>
              <p>Date: {formatIndianDate(order.createdAt, { dateStyle: 'long' })}</p>
              <p>Payment: {order.paymentMethod} &bull; Status: {order.payment?.status || order.status}</p>
              {order.payment?.claimedUtr && (
                <p className="font-mono text-[11px]">UTR Ref: ending in &bull;&bull;&bull;{order.payment.claimedUtr.slice(-4)}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs text-stone-700">
            <div className="p-4 bg-stone-50 rounded-lg space-y-1">
              <span className="font-semibold text-stone-900 block border-b pb-1 mb-1">
                Billed &amp; Shipped To:
              </span>
              <span className="font-semibold text-stone-900 block">{order.shippingAddress.name}</span>
              <span>{order.shippingAddress.addressLine1}</span>
              {order.shippingAddress.addressLine2 && <span>, {order.shippingAddress.addressLine2}</span>}
              <span className="block">
                {order.shippingAddress.city}, {order.shippingAddress.stateName} — {order.shippingAddress.postalCode}
              </span>
              <span className="block text-stone-500">Mobile: {order.shippingAddress.phone}</span>
            </div>

            <div className="p-4 bg-stone-50 rounded-lg space-y-1">
              <span className="font-semibold text-stone-900 block border-b pb-1 mb-1">
                Fulfillment &amp; Courier Details:
              </span>
              <p><span className="text-stone-500">Order Channel:</span> Sovereign Direct Storefront</p>
              <p><span className="text-stone-500">Fulfillment Status:</span> {order.status.replace(/_/g, ' ')}</p>
              <p><span className="text-stone-500">Courier Partner:</span> {order.courierName || 'BlueDart Air Express'}</p>
              <p><span className="text-stone-500">AWB Code:</span> {order.courierAwb || 'Assigned at dispatch'}</p>
            </div>
          </div>

          {/* Invoice Itemized Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border border-stone-200 divide-y divide-stone-200">
              <thead className="bg-stone-50 font-semibold text-stone-800">
                <tr>
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Item Description</th>
                  <th className="py-2.5 px-3">SKU</th>
                  <th className="py-2.5 px-3 text-center">Qty</th>
                  <th className="py-2.5 px-3 text-right">Unit Price</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-stone-700">
                {order.items.map((it, idx) => (
                  <tr key={it.id || idx}>
                    <td className="py-2.5 px-3 text-stone-400">{idx + 1}</td>
                    <td className="py-2.5 px-3 font-medium text-stone-900">{it.title}</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-stone-500">{it.sku}</td>
                    <td className="py-2.5 px-3 text-center font-semibold">{it.quantity}</td>
                    <td className="py-2.5 px-3 text-right">{formatPrice(it.unitPricePaise || Math.round(it.totalPaise / it.quantity) || 0)}</td>
                    <td className="py-2.5 px-3 text-right font-medium text-stone-900">{formatPrice(it.totalPaise)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-stone-50 text-xs divide-y divide-stone-200">
                <tr>
                  <td colSpan={5} className="py-2 px-3 text-right text-stone-600 font-medium">Subtotal</td>
                  <td className="py-2 px-3 text-right font-semibold text-stone-900">{formatPrice(order.subtotalPaise)}</td>
                </tr>
                {order.discountPaise > 0 && (
                  <tr>
                    <td colSpan={5} className="py-2 px-3 text-right text-emerald-700 font-medium">Discount</td>
                    <td className="py-2 px-3 text-right font-semibold text-emerald-700">-{formatPrice(order.discountPaise)}</td>
                  </tr>
                )}
                <tr>
                  <td colSpan={5} className="py-2 px-3 text-right text-stone-600 font-medium">Pan-India Courier Shipping</td>
                  <td className="py-2 px-3 text-right font-semibold text-stone-900">
                    {order.shippingPaise === 0 ? 'FREE' : formatPrice(order.shippingPaise)}
                  </td>
                </tr>
                <tr className="border-t-2 border-stone-300">
                  <td colSpan={5} className="py-3 px-3 text-right text-sm font-bold text-stone-900">Grand Total</td>
                  <td className="py-3 px-3 text-right text-base font-bold text-brand-maroon">{formatPrice(order.totalPaise)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between text-[11px] text-stone-500 pt-2 border-t border-stone-100">
            <span>This is an official computer-generated order receipt for NAVA Creations.</span>
            <span>Artisan Concierge: +91 72046 28513 &bull; contact@nava-creations.com</span>
          </div>
        </div>
      )}

      <style jsx global>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #printable-tax-invoice,
          #printable-tax-invoice * {
            visibility: visible;
          }
          #printable-tax-invoice {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            margin: 0;
            padding: 24px;
            box-shadow: none !important;
            border: none !important;
          }
        }
      `}</style>
    </div>
  );
}
