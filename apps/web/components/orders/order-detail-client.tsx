'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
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
  CopyIcon,
} from '@/components/icons';
import QRCode from 'qrcode';
import { buildWhatsAppLink, CONFIG } from '@/lib/config';
import { formatIndianDate, formatIndianDateTime } from '@/lib/format-utils';
import { OrderDto } from '@/lib/order-service';
import { isPaymentVerified as checkOrderPaymentVerified } from '@/lib/orders/state';
import { humanizeOrderStatus } from '@/lib/human-labels';
import { trackFunnelEvent } from '@/lib/analytics';
import {
  buildUpiPaymentUri,
  normalizeUpiReferenceNote,
  normalizeUtrReference,
  isValidNumericRrn,
  OrderStateMachine,
  type UpiAccountMode,
} from '@nava/domain';

interface StudioSettingsSummary {
  standardLeadTimeDays: number;
  underReviewEtaText: string;
  gstStatus: 'none' | 'composition' | 'regular';
  paymentWindowMinutes?: number;
  alreadyPaidDelaySeconds?: number;
  referralFriendRewardPaise?: number;
  referralAdvocateRewardPaise?: number;
  upiVpa?: string;
  upiMode?: UpiAccountMode;
  merchantCategoryCode?: string;
  upiInstructions?: string;
  whatsappNumber?: string;
  whatsappDisplay?: string;
  merchantName?: string;
  bankTransferAccountName?: string;
  bankTransferBankName?: string;
  bankTransferAccountNumber?: string;
  bankTransferIfsc?: string;
}

interface OrderDetailClientProps {
  orderNumber: string;
  initialOrder: OrderDto;
  signedToken?: string | null;
  initialEmailBounced?: boolean;
  initialBouncedEmail?: string | null;
  studioSettings?: StudioSettingsSummary;
}

function maskPaymentRef(ref?: string | null): string {
  if (!ref) return '••••';
  const clean = ref.trim();
  if (clean.length <= 4) return `••••${clean}`;
  return `••••${clean.slice(-4)}`;
}

export function OrderDetailClient({
  orderNumber,
  initialOrder,
  signedToken,
  initialEmailBounced = false,
  initialBouncedEmail = null,
  studioSettings = {
    standardLeadTimeDays: 4,
    underReviewEtaText: '2 to 4 business hours',
    gstStatus: 'none',
    paymentWindowMinutes: 10,
    alreadyPaidDelaySeconds: 120,
  },
}: OrderDetailClientProps) {
  const [hydrated, setHydrated] = useState(false);
  const [order, setOrder] = useState<OrderDto | null>(initialOrder);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailBounced, setEmailBounced] = useState(initialEmailBounced);
  const [newEmailInput, setNewEmailInput] = useState(initialBouncedEmail || '');
  const [emailUpdateBusy, setEmailUpdateBusy] = useState(false);
  const [emailUpdateFeedback, setEmailUpdateFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setHydrated(true);
  }, []);

  const [utrInput, setUtrInput] = useState('');
  const [isSubmittingUtr, setIsSubmittingUtr] = useState(false);
  const submittingUtrRef = useRef(false);
  const [utrSuccessMsg, setUtrSuccessMsg] = useState<string | null>(null);
  const [utrErrorMsg, setUtrErrorMsg] = useState<string | null>(null);

  const [copiedOrder, setCopiedOrder] = useState(false);
  const [copiedReferral, setCopiedReferral] = useState(false);
  const [copiedUpiId, setCopiedUpiId] = useState(false);
  const [copiedAmount, setCopiedAmount] = useState(false);
  const [copiedOrderRef, setCopiedOrderRef] = useState(false);
  const [copyToastMsg, setCopyToastMsg] = useState<string | null>(null);
  const [clientQrDataUrl, setClientQrDataUrl] = useState<string>('');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [polledExpiryIso, setPolledExpiryIso] = useState<string | null>(null);
  const [upiReturnChecking, setUpiReturnChecking] = useState(false);

  const showCopyToast = (msg: string) => {
    setCopyToastMsg(msg);
    setTimeout(() => {
      setCopyToastMsg((cur) => (cur === msg ? null : cur));
    }, 2600);
  };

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
      const storageKey = 'nava_ref_code';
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

  const friendRewardLabel = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format((studioSettings.referralFriendRewardPaise ?? 20000) / 100);
  const advocateRewardLabel = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format((studioSettings.referralAdvocateRewardPaise ?? 20000) / 100);
  const referralUrl = `${origin}/shop?ref=${referralCode}`;
  const whatsappReferralShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Hey! Discover NAVA Creations for bespoke handcrafted bangles from Bengaluru. Use my invite code "${referralCode}" to get ${friendRewardLabel} off your first bridal or festive order: ${referralUrl}`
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
    upiMode?: UpiAccountMode;
    merchantCategoryCode?: string | null;
    upiInstructions?: string | null;
    orderReferenceTag?: string;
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
    recipient?: string;
    status: string;
    timestamp?: string;
  }>>([]);

  // Customer Self-Service States
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('Changed mind / No longer needed');
  const [customCancelReason, setCustomCancelReason] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);

  const [showCancelRequestModal, setShowCancelRequestModal] = useState(false);
  const [cancelRequestReason, setCancelRequestReason] = useState('');
  const [isSubmittingCancelRequest, setIsSubmittingCancelRequest] = useState(false);
  const [cancelRequestError, setCancelRequestError] = useState<string | null>(null);
  const [cancelRequestSuccess, setCancelRequestSuccess] = useState<string | null>(null);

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

  // 1-second timer tick for server-anchored countdown
  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Live Status Polling & Notifications fetch + visibility/focus resume check after returning from UPI app
  useEffect(() => {
    if (!order) return;
    const isOrderConfirmed = checkOrderPaymentVerified(order);

    const fetchStatusAndNotifications = async (fromReturn = false) => {
      try {
        const search = typeof window !== 'undefined' ? window.location.search : '';
        const res = await fetch(`/api/orders/${orderNumber}/payment-status${search}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data.notifications) {
            setNotifications(data.notifications);
          }
          if (data.reservationExpiresAt) {
            setPolledExpiryIso(data.reservationExpiresAt);
          }
          if (!isOrderConfirmed && (data.paymentStatus === 'PAID' || data.paymentStatus === 'CONFIRMED' || data.paymentStatus === 'VERIFIED' || data.paymentState !== order.paymentState)) {
            const orderRes = await fetch(`/api/orders/${orderNumber}${search}`);
            if (orderRes.ok) {
              const orderData = await orderRes.json();
              if (orderData?.order) {
                if (fromReturn && checkOrderPaymentVerified(orderData.order)) {
                  trackFunnelEvent('payment_return_verified', {
                    orderNumber: orderData.order.orderNumber,
                    method: orderData.order.paymentMethod,
                  });
                }
                setOrder(orderData.order);
              }
            }
          }
        }
      } catch {
        // Ignore transient polling failures
      }
    };

    fetchStatusAndNotifications();

    if (!isOrderConfirmed && order.status !== 'CANCELLED') {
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

      const handleVisibilityOrFocus = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        setUpiReturnChecking(true);
        fetchStatusAndNotifications(true).finally(() => {
          setTimeout(() => setUpiReturnChecking(false), 2500);
        });
      };

      const interval = setInterval(fetchStatusAndNotifications, 2000);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilityOrFocus);
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('focus', handleVisibilityOrFocus);
      }
      return () => {
        clearInterval(interval);
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
        }
        if (typeof window !== 'undefined') {
          window.removeEventListener('focus', handleVisibilityOrFocus);
        }
      };
    }

    return undefined;
  }, [order, orderNumber, signedToken]);

  const activeUpiVpa = (
    order?.paymentInstructionSnapshot?.upiVpa ||
    upiIntent?.upiVpa ||
    studioSettings?.upiVpa ||
    ''
  ).trim();
  const activeMerchantName = (
    order?.paymentInstructionSnapshot?.merchantName ||
    upiIntent?.merchantName ||
    studioSettings?.merchantName ||
    'NAVA CREATIONS'
  ).trim();
  const activeUpiMode: UpiAccountMode =
    (order?.paymentInstructionSnapshot?.upiMode || upiIntent?.upiMode || studioSettings?.upiMode) ===
    'VERIFIED_MERCHANT'
      ? 'VERIFIED_MERCHANT'
      : 'STANDARD_VPA';
  const activeMerchantCategoryCode =
    activeUpiMode === 'VERIFIED_MERCHANT'
      ? (order?.paymentInstructionSnapshot?.merchantCategoryCode ??
          upiIntent?.merchantCategoryCode ??
          studioSettings?.merchantCategoryCode ??
          null) || null
      : null;
  const activePayablePaise =
    order?.payment?.amountPaise !== undefined ? order.payment.amountPaise : order?.totalPaise || 0;

  const canonicalUpi = useMemo(() => {
    if (!order || !activeUpiVpa || activePayablePaise <= 0) return null;
    try {
      return buildUpiPaymentUri({
        upiVpa: activeUpiVpa,
        merchantName: activeMerchantName,
        amountPaise: activePayablePaise,
        orderNumber: order.orderNumber,
        upiMode: activeUpiMode,
        merchantCategoryCode: activeMerchantCategoryCode,
      });
    } catch {
      return null;
    }
  }, [order, activeUpiVpa, activeMerchantName, activePayablePaise, activeUpiMode, activeMerchantCategoryCode]);

  // Client QR generation directly from the EXACT canonical UPI URI
  useEffect(() => {
    if (!order || order.paymentMethod === 'COD' || !canonicalUpi) return;
    const isPaymentConfirmed =
      order.payment?.status === 'VERIFIED' ||
      order.status === 'PAYMENT_CONFIRMED' ||
      order.status === 'PROCESSING' ||
      order.status === 'SHIPPED' ||
      order.status === 'DELIVERED';
    if (isPaymentConfirmed) return;

    QRCode.toDataURL(canonicalUpi.upiUri, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: '#1C1917',
        light: '#FFFFFF',
      },
    })
      .then((url) => setClientQrDataUrl(url))
      .catch(() => {});
  }, [order, canonicalUpi]);

  const paymentWindowMinutes = studioSettings.paymentWindowMinutes ?? 10;
  const alreadyPaidDelaySeconds = studioSettings.alreadyPaidDelaySeconds ?? 120;

  const expiryMs = useMemo(() => {
    if (polledExpiryIso) {
      const parsed = new Date(polledExpiryIso).getTime();
      if (!Number.isNaN(parsed)) return parsed;
    }
    if (order?.reservationExpiresAt) {
      const parsed = new Date(order.reservationExpiresAt).getTime();
      if (!Number.isNaN(parsed)) return parsed;
    }
    if (order?.createdAt) {
      return new Date(order.createdAt).getTime() + paymentWindowMinutes * 60 * 1000;
    }
    return 0;
  }, [polledExpiryIso, order, paymentWindowMinutes]);

  useEffect(() => {
    if (!order) return;
    const isFailedState =
      order.paymentState === 'failed' ||
      order.paymentState === 'expired' ||
      order.payment?.status === 'REJECTED' ||
      order.payment?.status === 'FAILED';
    if (!isFailedState) return;
    try {
      const guardKey = `nava_payment_failed_${order.orderNumber}`;
      if (window.sessionStorage.getItem(guardKey)) return;
      window.sessionStorage.setItem(guardKey, '1');
      trackFunnelEvent('payment_failed', {
        orderNumber: order.orderNumber,
        paymentState: order.paymentState || order.payment?.status || 'failed',
      });
    } catch {
      // Ignore storage errors
    }
  }, [order]);

  const handleCopyOrderId = () => {
    navigator.clipboard?.writeText(orderNumber).catch(() => {});
    setCopiedOrder(true);
    showCopyToast(`Order reference ${orderNumber} copied`);
    setTimeout(() => setCopiedOrder(false), 2000);
  };

  const handleCopyUpiId = () => {
    if (!activeUpiVpa) return;
    navigator.clipboard?.writeText(activeUpiVpa).catch(() => {});
    setCopiedUpiId(true);
    showCopyToast(`UPI ID ${activeUpiVpa} copied`);
    setTimeout(() => setCopiedUpiId(false), 2000);
  };

  const handleCopyExactAmount = () => {
    const exactAmt = canonicalUpi?.amountRupees || (activePayablePaise / 100).toFixed(2);
    navigator.clipboard?.writeText(exactAmt).catch(() => {});
    setCopiedAmount(true);
    showCopyToast(`Exact amount ₹${exactAmt} copied`);
    setTimeout(() => setCopiedAmount(false), 2000);
  };

  const paymentNoteTag = useMemo(
    () =>
      normalizeUpiReferenceNote(
        order?.orderNumber || orderNumber,
        canonicalUpi?.orderReferenceTag || upiIntent?.orderReferenceTag
      ),
    [order?.orderNumber, orderNumber, canonicalUpi?.orderReferenceTag, upiIntent?.orderReferenceTag]
  );

  const handleCopyOrderReferenceTag = () => {
    navigator.clipboard?.writeText(paymentNoteTag).catch(() => {});
    setCopiedOrderRef(true);
    showCopyToast(`Payment note ${paymentNoteTag} copied`);
    setTimeout(() => setCopiedOrderRef(false), 2000);
  };

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingUtrRef.current) return;
    setUtrErrorMsg(null);
    setUtrSuccessMsg(null);

    const cleanUtr = normalizeUtrReference(utrInput);
    if (!isValidNumericRrn(cleanUtr)) {
      setUtrErrorMsg('Enter a valid 12-digit numeric UPI reference number (RRN).');
      return;
    }

    submittingUtrRef.current = true;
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

      setUtrSuccessMsg('UPI reference submitted. Payment Under Verification.');
      setOrder(data.order);
      setUtrInput('');
    } catch (err: unknown) {
      setUtrErrorMsg(err instanceof Error ? err.message : 'Error submitting UPI reference');
    } finally {
      submittingUtrRef.current = false;
      setIsSubmittingUtr(false);
    }
  };

  const handleCancelRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCancelRequestError(null);
    const trimmed = cancelRequestReason.trim();
    if (trimmed.length < 5) {
      setCancelRequestError('Please share a brief reason (at least 5 characters).');
      return;
    }
    setIsSubmittingCancelRequest(true);
    try {
      const res = await fetch(`/api/orders/${orderNumber}/cancel-request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(signedToken ? { 'x-order-access-token': signedToken } : {}),
        },
        body: JSON.stringify({ reason: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Could not submit cancellation request.');
      }
      setCancelRequestSuccess(data.message || 'Cancellation request recorded for studio review.');
      setShowCancelRequestModal(false);
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              cancellationRequestedAt: data.cancellationRequestedAt ? new Date(data.cancellationRequestedAt) : new Date(),
              cancellationRequestReason: trimmed,
            }
          : prev
      );
    } catch (err: unknown) {
      setCancelRequestError(err instanceof Error ? err.message : 'Could not submit cancellation request.');
    } finally {
      setIsSubmittingCancelRequest(false);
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
      setCancelSuccess(data.message || 'Order has been cancelled.');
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
      setReturnSuccess(data.message || 'Return / size exchange request submitted.');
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
      maximumFractionDigits: 2,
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
          We could not locate reference <span className="font-mono font-semibold">{orderNumber}</span>. Please check the link or message us on WhatsApp.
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

  if (!hydrated) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="bg-white rounded-xl border border-stone-200 p-8 text-center text-xs text-stone-500">
          Loading order {orderNumber}...
        </div>
      </div>
    );
  }

  const isCod = order.paymentMethod === 'COD';
  const isPaymentVerified = checkOrderPaymentVerified(order);
  const isPaid = isPaymentVerified;
  const isNonCodPaid = !isCod && isPaymentVerified;
  const isCodDispatchedOrCollected =
    isCod &&
    (['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'RETURN_REQUESTED', 'RETURNED', 'CLOSED'].includes(order.status) ||
      order.payment?.status === 'COLLECTED');
  const canShowOrderReceipt = isNonCodPaid || isCodDispatchedOrCollected;
  const hasSubmittedUtr = Boolean(order.payment?.claimedUtr);
  const isUnderReview =
    !isNonCodPaid &&
    !isCod &&
    (order.paymentState === 'under_review' || hasSubmittedUtr);
  const isAmountMismatch =
    order.paymentState === 'amount_mismatch' ||
    Boolean(order.payment?.amountPaise && order.payment.amountPaise !== order.totalPaise && !isNonCodPaid && hasSubmittedUtr);
  const isPaidLate = order.paymentState === 'paid_late';
  const isFailed =
    order.paymentState !== 'expired' &&
    (order.paymentState === 'failed' ||
      order.payment?.status === 'REJECTED' ||
      order.payment?.status === 'FAILED');

  const remainingMs = Math.max(0, expiryMs - nowMs);
  const elapsedMs = Math.max(0, nowMs - new Date(order.createdAt).getTime());
  const isExpired =
    !isPaid &&
    !isUnderReview &&
    !isFailed &&
    !isPaidLate &&
    !isAmountMismatch &&
    (order.paymentState === 'expired' || remainingMs === 0);

  const showUtrForm =
    !isCod &&
    !isPaid &&
    !isUnderReview &&
    !isFailed &&
    !isPaidLate &&
    !isAmountMismatch &&
    (order.status !== 'CANCELLED' || isExpired);
  const showTwoMinuteNudge = showUtrForm && !isExpired && elapsedMs >= alreadyPaidDelaySeconds * 1000;
  const isCountdownUrgent = remainingMs > 0 && remainingMs < 120_000;
  const remainingMinutes = Math.floor(remainingMs / 60000);
  const remainingSeconds = Math.floor((remainingMs % 60000) / 1000);
  const countdownText = `${String(remainingMinutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;

  const directCancelPolicy = OrderStateMachine.canCustomerCancelDirectly(order.status, {
    paymentState: order.paymentState,
    paymentStatus: order.payment?.status,
    hasSubmittedPaymentEvidence: hasSubmittedUtr,
  });
  const isCancellable = directCancelPolicy.allowed;
  const canRequestCancellation =
    !isCod &&
    !isNonCodPaid &&
    order.status !== 'CANCELLED' &&
    !directCancelPolicy.allowed &&
    (isUnderReview || isPaidLate || isAmountMismatch);
  const isReturnable = order.status === 'DELIVERED';
  const isDelivered = order.status === 'DELIVERED';
  const supportPhone = studioSettings.whatsappNumber || CONFIG.whatsapp.number || '917204628513';
  const waHelpText = `Hi NAVA Creations, I need help with Order ${order.orderNumber} (${formatPrice(order.totalPaise)}).`;
  const waHelpUrl = buildWhatsAppLink(waHelpText, supportPhone);
  const safeTrackOnlyUrl = `${origin}/track?order=${encodeURIComponent(order.orderNumber)}`;
  const sendSummaryWaUrl = `https://wa.me/?text=${encodeURIComponent(
    `NAVA Creations Order ${order.orderNumber} (${formatPrice(order.totalPaise)})\nTrack status anytime: ${safeTrackOnlyUrl}`
  )}`;
  const orderCustomerEmail = (order.shippingAddress?.email || order.billingAddress?.email || '').trim();
  const hasRealCustomerEmail = Boolean(
    orderCustomerEmail &&
      orderCustomerEmail.includes('@') &&
      !orderCustomerEmail.toLowerCase().endsWith('@customer.nava-creations.com') &&
      orderCustomerEmail.toLowerCase() !== 'patron@nava-creations.com'
  );

  const handleUpdateBouncedEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (emailUpdateBusy) return;
    setEmailUpdateBusy(true);
    setEmailUpdateFeedback(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (signedToken) headers['x-guest-order-token'] = signedToken;
      const res = await fetch(`/api/orders/${encodeURIComponent(order.orderNumber)}/contact-email`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ email: newEmailInput.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEmailUpdateFeedback({
          type: 'err',
          text: data.message || data.error || 'Could not update email address.',
        });
        return;
      }
      setEmailBounced(false);
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              shippingAddress: { ...prev.shippingAddress, email: data.email },
              billingAddress: { ...prev.billingAddress, email: data.email },
            }
          : prev
      );
      setEmailUpdateFeedback({
        type: 'ok',
        text: 'Email updated. Your order summary has been queued to your new address.',
      });
    } catch {
      setEmailUpdateFeedback({
        type: 'err',
        text: 'Network error updating email. Please try again.',
      });
    } finally {
      setEmailUpdateBusy(false);
    }
  };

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
    currentStage = 0;
  }

  const whatsappNotif = notifications.find((n) => n.channel === 'WHATSAPP');
  const whatsappStatusLabel =
    whatsappNotif?.status === 'DELIVERED'
      ? 'Delivered'
      : whatsappNotif?.status === 'SENT'
      ? 'Sent'
      : whatsappNotif?.status === 'FAILED'
      ? 'Not delivered'
      : whatsappNotif?.status === 'SKIPPED_UNCONFIGURED'
      ? 'Available via WhatsApp'
      : 'Queued';

  const maskedVerifiedRef = maskPaymentRef(
    order.payment?.verifiedTransactionId || order.payment?.claimedUtr || 'VERIFIED'
  );
  const maskedClaimedUtr = maskPaymentRef(order.payment?.claimedUtr);
  const gstNote =
    studioSettings.gstStatus === 'regular'
      ? 'GST Inclusive Handcrafted Jewellery Receipt'
      : studioSettings.gstStatus === 'composition'
      ? 'GST Composition Scheme — Regular Order Receipt'
      : 'Handcrafted Atelier Order Receipt';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-8 space-y-6">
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
      <div className="bg-white rounded-xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            {isPaid || isCod ? (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
                    Order {order.orderNumber}
                  </h1>
                  <button
                    type="button"
                    onClick={handleCopyOrderId}
                    data-testid="copy-order-id-btn"
                    aria-label="Copy Order Number"
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 text-[13px] bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-lg border border-stone-300 font-medium transition-colors"
                  >
                    <CopyIcon className="w-3.5 h-3.5" />
                    <span>{copiedOrder ? 'Copied' : 'Copy ID'}</span>
                  </button>
                  <span
                    data-testid="order-status-badge"
                    className={`text-xs px-2.5 py-1 rounded-full font-semibold tracking-wide ${
                      order.status === 'CANCELLED' || isFailed
                        ? 'bg-red-100 text-red-900 border border-red-200'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {humanizeOrderStatus(order.status)}
                  </span>
                </div>
                <p className="text-[13px] text-stone-600">
                  Placed on {formatIndianDate(order.createdAt, { dateStyle: 'long' })} &bull; Handcrafted in Bengaluru
                </p>
              </>
            ) : (
              <>
                <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
                  {order.status === 'CANCELLED'
                    ? 'Order Cancelled'
                    : isUnderReview
                    ? 'Payment Under Verification'
                    : isFailed
                    ? 'Payment Reference Not Confirmed'
                    : isAmountMismatch
                    ? 'Payment Amount Mismatch'
                    : isPaidLate
                    ? 'Late Payment Under Review'
                    : isExpired
                    ? 'Reservation Hold Expired'
                    : 'Complete Payment to Confirm Order'}
                </h1>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    data-testid="order-number-value"
                    className="text-[13px] font-medium text-stone-700"
                  >
                    Order Number:{' '}
                    <span className="font-mono font-semibold text-stone-900 select-all">
                      {order.orderNumber}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyOrderId}
                    data-testid="copy-order-id-btn"
                    aria-label="Copy Order Number"
                    className="inline-flex items-center gap-1 min-h-[44px] px-2.5 py-1 text-[13px] bg-stone-50 hover:bg-stone-100 text-stone-700 rounded-lg border border-stone-200 font-medium transition-colors"
                  >
                    <CopyIcon className="w-3.5 h-3.5" />
                    <span>{copiedOrder ? 'Copied' : 'Copy'}</span>
                  </button>
                  <span
                    data-testid="order-status-badge"
                    className={`text-xs px-2.5 py-1 rounded-full font-semibold tracking-wide ${
                      order.status === 'CANCELLED' || isFailed
                        ? 'bg-red-100 text-red-900 border border-red-200'
                        : isUnderReview
                        ? 'bg-amber-100 text-amber-900'
                        : 'bg-stone-100 text-stone-800'
                    }`}
                  >
                    {isUnderReview
                      ? 'Payment Under Verification'
                      : !isPaid &&
                        !isFailed &&
                        !isExpired &&
                        !isPaidLate &&
                        !isAmountMismatch &&
                        (order.status === 'AWAITING_PAYMENT_VERIFICATION' || order.status === 'PENDING_PAYMENT')
                      ? 'Awaiting your payment'
                      : humanizeOrderStatus(order.status)}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="text-left md:text-right">
            <span className="text-[13px] text-stone-500 block">Total Amount</span>
            <span className="font-serif text-2xl font-bold text-brand-maroon">
              {formatPrice(order.totalPaise)}
            </span>
          </div>
        </div>

        {!isPaid && !isCod && order.status !== 'CANCELLED' && (
          <nav
            aria-label="Payment steps"
            data-testid="payment-step-indicator"
            className="pt-4 border-t border-stone-100 flex flex-wrap items-center gap-2 sm:gap-4 text-[13px]"
          >
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-800">
              <span>1. Details</span>
              <CheckIcon className="w-3.5 h-3.5 text-emerald-700" />
            </span>
            <ChevronRightIcon className="w-3.5 h-3.5 text-stone-400" />
            <span
              className={`inline-flex items-center gap-1.5 font-semibold ${
                isUnderReview ? 'text-emerald-800' : 'text-brand-maroon'
              }`}
            >
              <span>2. Complete Payment</span>
              {isUnderReview && <CheckIcon className="w-3.5 h-3.5 text-emerald-700" />}
            </span>
            <ChevronRightIcon className="w-3.5 h-3.5 text-stone-400" />
            <span
              className={`inline-flex items-center gap-1.5 font-medium ${
                isUnderReview ? 'text-brand-maroon font-semibold' : 'text-stone-500'
              }`}
            >
              <span>3. Studio Verification</span>
            </span>
          </nav>
        )}
      </div>

      {copyToastMsg && (
        <div
          role="status"
          aria-live="polite"
          data-testid="payment-copy-toast"
          className="fixed bottom-4 right-4 z-50 px-4 py-3 rounded-xl bg-stone-900 text-white text-[13px] font-semibold shadow-lg border border-stone-700"
        >
          {copyToastMsg}
        </div>
      )}

      {cancelSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-[13px] flex items-center gap-2">
          <CheckIcon className="w-4 h-4 text-emerald-700" />
          <span>{cancelSuccess}</span>
        </div>
      )}

      {cancelRequestSuccess && (
        <div
          data-testid="cancellation-requested-banner"
          className="p-4 bg-amber-50 border border-amber-300 text-amber-950 rounded-xl text-[13px] flex items-center gap-2"
        >
          <RefreshCwIcon className="w-4 h-4 text-amber-700 flex-shrink-0" />
          <span>{cancelRequestSuccess}</span>
        </div>
      )}

      {!cancelRequestSuccess && order.cancellationRequestedAt && (
        <div
          data-testid="cancellation-requested-banner"
          className="p-4 bg-amber-50 border border-amber-300 text-amber-950 rounded-xl text-[13px] flex items-center gap-2"
        >
          <RefreshCwIcon className="w-4 h-4 text-amber-700 flex-shrink-0" />
          <span>
            Cancellation request submitted on{' '}
            {formatIndianDateTime(order.cancellationRequestedAt, { dateStyle: 'medium', timeStyle: 'short' })}. Our studio is reviewing it against bank records.
          </span>
        </div>
      )}

      {returnSuccess && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs flex items-center gap-2">
          <CheckIcon className="w-4 h-4 text-emerald-700" />
          <span>{returnSuccess}</span>
        </div>
      )}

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
                Cancel Order <span className="font-mono font-bold text-stone-900">{order.orderNumber}</span>? Reserved pieces will return to studio inventory.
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
                  placeholder="Optional details..."
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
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
                  data-testid="confirm-cancel-btn"
                  disabled={isCancelling}
                  onClick={handleCancelOrder}
                  className="px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  {isCancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cancellation Request Modal (when Payment Under Verification blocks one-click cancel) */}
      {showCancelRequestModal && (
        <div
          data-testid="cancel-request-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm"
        >
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-stone-200 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-serif text-lg font-medium text-stone-900">Request Order Cancellation</h3>
              <button
                type="button"
                aria-label="Close cancellation request modal"
                onClick={() => setShowCancelRequestModal(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-stone-500 hover:text-stone-800"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>

            <p className="text-[13px] text-stone-700 leading-relaxed">
              Order <strong className="font-mono">{order.orderNumber}</strong> is in{' '}
              <strong>Payment Under Verification</strong>. Direct cancellation is disabled so any payment credit is protected and reconciled properly. Submit a cancellation request below or chat with our Bengaluru studio.
            </p>

            {cancelRequestError && (
              <div className="p-3 bg-red-50 border border-red-200 text-red-700 text-[13px] rounded-lg">
                {cancelRequestError}
              </div>
            )}

            <form onSubmit={handleCancelRequestSubmit} className="space-y-3">
              <div>
                <label htmlFor="cancel-request-reason" className="block text-[13px] font-medium text-stone-800 mb-1">
                  Reason for Cancellation Request *
                </label>
                <textarea
                  id="cancel-request-reason"
                  rows={3}
                  required
                  minLength={5}
                  data-testid="cancel-request-reason-input"
                  value={cancelRequestReason}
                  onChange={(e) => setCancelRequestReason(e.target.value)}
                  placeholder="Share why you would like to cancel or adjust this order..."
                  className="w-full text-base sm:text-[13px] border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setShowCancelRequestModal(false)}
                  className="min-h-[44px] px-4 py-2 border border-stone-300 text-stone-700 rounded-lg text-[13px] font-medium hover:bg-stone-50"
                >
                  Keep Order
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingCancelRequest}
                  data-testid="submit-cancel-request-btn"
                  className="min-h-[44px] px-4 py-2 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg text-[13px] font-semibold disabled:opacity-60"
                >
                  {isSubmittingCancelRequest ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Return / Size Exchange Modal */}
      {showReturnModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-stone-200 space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-serif text-lg font-medium text-stone-900">Size Exchange / Return</h3>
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
              <p className="text-xs text-stone-600">
                Request a 7-day bangle size exchange or return for <span className="font-mono font-bold text-stone-900">{order.orderNumber}</span>.
              </p>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1.5">
                  Select Reason *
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
                    <span>Need Different Bangle Size (Free Size Exchange)</span>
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
                  placeholder="Describe sizing or packaging condition..."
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

      {/* 5-Stage Visual Order & Shipment Timeline (shown only after payment is verified or COD) */}
      {isPaymentVerified && (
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
                : isUnderReview
                ? 'Pending Payment (Checking Reference)'
                : 'Pending Payment',
              desc: isPaid
                ? `Dispatched within ${studioSettings.standardLeadTimeDays} business days`
                : isUnderReview
                ? 'We are matching your UPI payment reference'
                : 'Waiting for UPI payment confirmation',
            },
            { step: 2, label: 'Artisan Craft & QC', desc: 'Checked for stone setting and clasp finish' },
            { step: 3, label: 'Keepsake Box Packing', desc: 'Packed flat in a cushioned velvet box' },
            { step: 4, label: 'Dispatched via Courier', desc: 'Shipped with tracking number' },
            { step: 5, label: 'Delivered', desc: 'Delivered to your shipping address' },
          ].map((s) => {
            const isStep1Pending = s.step === 1 && !isPaid;
            const isPassed = !isStep1Pending && currentStage >= s.step;
            const isCurrent = currentStage === s.step || (s.step === 1 && isStep1Pending);
            return (
              <div
                key={s.step}
                data-testid={s.step === 1 ? 'timeline-stage-1' : undefined}
                className={`p-3.5 rounded-xl border flex flex-col justify-between transition-all ${
                  isStep1Pending
                    ? 'border-amber-400 bg-amber-50/80 ring-2 ring-amber-400/30'
                    : isPassed
                    ? 'border-emerald-300 bg-emerald-50/60'
                    : isCurrent
                    ? 'border-brand-maroon bg-brand-cream/60 ring-2 ring-brand-maroon/20'
                    : 'border-stone-200 bg-stone-50'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                      isStep1Pending
                        ? 'bg-amber-600 text-white'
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
                    <span className="text-[10px] font-semibold text-amber-900 bg-amber-100 px-2 py-0.5 rounded border border-amber-300">
                      Pending Payment
                    </span>
                  ) : isCurrent ? (
                    <span className="text-[10px] font-semibold text-brand-maroon bg-white px-2 py-0.5 rounded border border-brand-sand">
                      Active
                    </span>
                  ) : null}
                </div>
                <div>
                  <span className="text-xs font-semibold text-stone-900 block">{s.label}</span>
                  <p className="text-[11px] text-stone-600 mt-0.5 leading-snug">{s.desc}</p>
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
              <span>Track Parcel</span>
              <ChevronRightIcon className="w-3.5 h-3.5" />
            </a>
          </div>
        )}
      </div>
      )}

      {/* Single Clean WhatsApp Status Line (shown only after payment is verified or COD) */}
      {isPaymentVerified && (
      <div
        data-testid="order-whatsapp-status"
        className="bg-white rounded-xl border border-stone-200 px-5 py-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 text-xs">
          <WhatsAppIcon className="w-5 h-5 text-emerald-700 flex-shrink-0" />
          <div>
            <span className="font-semibold text-stone-900 block">
              WhatsApp Order &amp; Dispatch Updates: <span className="text-emerald-800">{whatsappStatusLabel}</span>
            </span>
            <span className="text-stone-600">
              We send your order receipt and tracking link to your mobile number.
            </span>
          </div>
        </div>
        <a
          href={buildWhatsAppLink(`Hello NAVA Creations, please share updates and the receipt for Order ${order.orderNumber}.`)}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="save-receipt-whatsapp-btn"
          onClick={() => trackFunnelEvent('whatsapp_click', { source: 'order_detail', orderNumber: order.orderNumber })}
          className="inline-flex items-center justify-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3.5 py-2 rounded-lg font-semibold transition-colors min-h-[40px] flex-shrink-0"
        >
          <WhatsAppIcon className="w-3.5 h-3.5 text-emerald-700" />
          <span>Save Receipt on WhatsApp</span>
        </a>
      </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Payment Verification & State Cards */}
        <div className="lg:col-span-7 space-y-6">
          {order.status === 'CANCELLED' && !isExpired ? (
            <div className="bg-white rounded-xl border border-red-200 p-6 sm:p-8 shadow-sm space-y-5">
              <div className="flex items-center gap-3 text-red-700">
                <AlertCircleIcon className="w-6 h-6 flex-shrink-0" />
                <h2 className="font-serif text-lg font-medium text-stone-900">
                  Order Cancelled — Inventory Reservation Released
                </h2>
              </div>
              <p className="text-xs text-stone-600 leading-relaxed">
                This order was cancelled and any reserved bangle sizes have been returned to our studio stock.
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
                        : 'Refund Initiated — Awaiting Bank Settlement'}
                    </span>
                  </div>
                  <p className="text-xs text-purple-800 pl-7 leading-relaxed">
                    {order.paymentState === 'refunded'
                      ? 'Our team has settled your refund via bank/UPI transfer.'
                      : 'Your cancellation refund has been initiated and is awaiting bank settlement (typically 2 to 5 business days).'}
                  </p>
                  {order.paymentState === 'refunded' && order.payment?.gatewayRefundId && (
                    <p className="text-xs text-purple-900 pl-7 font-mono font-medium">
                      Settlement Ref: {maskPaymentRef(order.payment.gatewayRefundId)}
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
                  href={buildWhatsAppLink(`Hello NAVA Creations, inquiring about cancelled order ${order.orderNumber}`)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-5 py-2.5 border border-stone-300 text-stone-700 text-xs font-semibold rounded-lg hover:bg-stone-50 transition-colors inline-flex items-center gap-1.5"
                >
                  <WhatsAppIcon className="w-4 h-4 text-emerald-600" />
                  <span>Contact Studio Support</span>
                </a>
              </div>
            </div>
          ) : isCod ? (
            <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-4">
              <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-3">
                Cash on Delivery (COD) — Doorstep Payment
              </h2>
              <div className="p-4 bg-stone-50 border border-stone-200 rounded-lg text-xs text-stone-700 space-y-2">
                <div className="flex items-center gap-2 font-semibold text-stone-900">
                  <TruckIcon className="w-5 h-5 text-brand-maroon" />
                  <span>Doorstep Cash Collection</span>
                </div>
                <p className="leading-relaxed">
                  Please keep <span className="font-bold text-stone-900">{formatPrice(order.totalPaise)}</span> ready when the courier partner arrives.
                </p>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-6">
              <div className="flex items-center justify-between border-b border-stone-100 pb-4">
                <h2 className="font-serif text-lg font-medium text-stone-900">
                  {isNonCodPaid ? 'UPI Payment & Confirmation' : `Complete UPI Payment (${formatPrice(order.totalPaise)})`}
                </h2>
              </div>

              {(order.paymentState === 'refund_pending' ||
                order.paymentState === 'refunded' ||
                order.payment?.status === 'REFUNDED' ||
                order.payment?.status === 'PARTIALLY_REFUNDED') && (
                <div className="p-4 bg-purple-50 border border-purple-200 rounded-lg text-xs text-purple-900 space-y-1">
                  <div className="flex items-center gap-2 font-semibold">
                    <RefreshCwIcon className="w-5 h-5 text-purple-700" />
                    <span>
                      {order.paymentState === 'refunded'
                        ? 'Refund Completed'
                        : order.payment?.status === 'PARTIALLY_REFUNDED'
                        ? 'Partial Refund Initiated'
                        : 'Refund Initiated'}
                    </span>
                  </div>
                  <p className="text-xs text-purple-800 pl-7 leading-relaxed">
                    {order.paymentState === 'refunded'
                      ? 'Our team has settled your refund via bank/UPI transfer.'
                      : 'Your refund has been initiated and will reflect in your source UPI/bank account within 2 to 5 business days after bank settlement.'}
                  </p>
                  {order.paymentState === 'refunded' && order.payment?.gatewayRefundId && (
                    <p className="text-xs text-purple-900 pl-7 font-mono font-medium">
                      Settlement Ref: {maskPaymentRef(order.payment.gatewayRefundId)}
                    </p>
                  )}
                </div>
              )}

              {isNonCodPaid ? (
                <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-3">
                  <div className="flex items-center justify-between border-b border-emerald-200/60 pb-2">
                    <div className="flex items-center gap-2 font-semibold text-emerald-950 text-sm">
                      <CheckIcon className="w-5 h-5 text-emerald-700" />
                      <span>Verified Digital Payment Receipt</span>
                    </div>
                    <span className="text-[11px] bg-emerald-200/80 text-emerald-900 px-2 py-0.5 rounded font-mono font-bold">
                      PAID
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                    <div>
                      <span className="text-emerald-800/80 block uppercase tracking-wider text-[10px] font-semibold">
                        Payment Method
                      </span>
                      <span className="font-semibold text-emerald-950">
                        {order.paymentMethod === 'COD'
                          ? 'Cash on Delivery'
                          : order.paymentMethod === 'NET_BANKING_DIRECT'
                            ? 'Direct Bank Transfer'
                            : 'UPI Payment'}
                      </span>
                    </div>
                    <div>
                      <span className="text-emerald-800/80 block uppercase tracking-wider text-[10px] font-semibold">
                        Bank / UTR Reference
                      </span>
                      <span className="font-mono font-bold text-emerald-950" data-testid="masked-payment-ref">
                        {maskedVerifiedRef}
                      </span>
                    </div>
                    <div>
                      <span className="text-emerald-800/80 block uppercase tracking-wider text-[10px] font-semibold">
                        Paid Amount
                      </span>
                      <span className="font-bold text-emerald-950">{formatPrice(order.totalPaise)}</span>
                    </div>
                    <div>
                      <span className="text-emerald-800/80 block uppercase tracking-wider text-[10px] font-semibold">
                        Confirmed On
                      </span>
                      <span className="text-emerald-900 font-mono text-xs">
                        {order.payment?.verifiedAt
                          ? formatIndianDateTime(order.payment.verifiedAt, { dateStyle: 'medium', timeStyle: 'short' })
                          : 'Confirmed'}
                      </span>
                    </div>
                  </div>

                  <div
                    data-testid="wallet-cashback-badge"
                    className="mt-3 p-3 bg-gradient-to-r from-amber-50 to-brand-cream/80 border border-amber-200 rounded-xl flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2">
                      <SparklesIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
                      <span className="text-xs font-semibold text-stone-900">NAVA Wallet Reward</span>
                    </div>
                    <span className="text-xs font-semibold text-emerald-900 bg-emerald-100 px-2.5 py-0.5 rounded-full">
                      {isDelivered
                        ? 'Eligible 7 days after delivery'
                        : `Unlocks 7 days post-delivery`}
                    </span>
                  </div>
                </div>
              ) : isAmountMismatch ? (
                <div
                  data-testid="payment-amount-mismatch-card"
                  className="p-5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-950 space-y-3"
                >
                  <div className="flex items-center gap-2 font-semibold text-sm text-rose-900">
                    <AlertCircleIcon className="w-5 h-5 text-rose-700" />
                    <span>Payment Amount Mismatch Detected</span>
                  </div>
                  <p className="leading-relaxed">
                    The received payment did not match the exact order payable amount of{' '}
                    <strong>{formatPrice(order.totalPaise)}</strong>. Our studio team is reviewing this and will reach out or issue an adjustment/refund.
                  </p>
                  <a
                    href={waHelpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-rose-900 text-white rounded-lg text-xs font-semibold"
                  >
                    <WhatsAppIcon className="w-4 h-4" />
                    <span>Resolve via WhatsApp</span>
                  </a>
                </div>
              ) : isPaidLate ? (
                <div
                  data-testid="payment-paid-late-card"
                  className="p-5 bg-amber-50 border border-amber-300 rounded-xl text-xs text-amber-950 space-y-3"
                >
                  <div className="flex items-center gap-2 font-semibold text-sm text-amber-900">
                    <AlertCircleIcon className="w-5 h-5 text-amber-700" />
                    <span>Late Payment Received — Studio Checking Stock</span>
                  </div>
                  <p className="leading-relaxed">
                    Your UPI payment arrived after the {paymentWindowMinutes}-minute stock hold expired. Our Bengaluru studio is verifying piece availability right now to confirm dispatch or send an instant refund.
                  </p>
                  <a
                    href={waHelpUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-amber-900 text-white rounded-lg text-xs font-semibold"
                  >
                    <WhatsAppIcon className="w-4 h-4" />
                    <span>Check Status on WhatsApp</span>
                  </a>
                </div>
              ) : isFailed ? (
                <div
                  data-testid="payment-failed-card"
                  className="p-5 bg-red-50 border border-red-200 rounded-xl text-xs text-red-950 space-y-3"
                >
                  <div className="flex items-center gap-2 font-semibold text-sm text-red-900">
                    <AlertCircleIcon className="w-5 h-5 text-red-700" />
                    <span>Payment Reference Not Confirmed</span>
                  </div>
                  <p className="leading-relaxed">
                    {order.payment?.verificationNotes ||
                      'We could not match your payment against bank records. Please check your UPI app or place a fresh order.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/shop"
                      className="px-4 py-2 bg-brand-maroon text-white rounded-lg text-xs font-semibold"
                    >
                      Order Again
                    </Link>
                    <a
                      href={waHelpUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-4 py-2 bg-white border border-stone-300 text-stone-800 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <WhatsAppIcon className="w-4 h-4 text-emerald-600" />
                      <span>Contact Studio</span>
                    </a>
                  </div>
                </div>
              ) : isUnderReview ? (
                <div
                  data-testid="payment-under-review-card"
                  className="p-5 bg-amber-50 border border-amber-300 rounded-xl text-[13px] text-amber-950 space-y-3"
                >
                  <div className="flex items-center gap-2 font-semibold text-base text-amber-900">
                    <RefreshCwIcon className="w-5 h-5 text-amber-700" />
                    <span>Payment Under Verification</span>
                  </div>
                  <p className="leading-relaxed">
                    We recorded your UPI reference{' '}
                    <span className="font-mono font-bold" data-testid="masked-claimed-utr">
                      {maskedClaimedUtr}
                    </span>
                    . A submitted reference number is not confirmed payment. Our Bengaluru studio team is matching it against bank records
                    {studioSettings.underReviewEtaText
                      ? ` (verification usually takes ${studioSettings.underReviewEtaText}, Mon\u2013Sat, 10 AM \u2013 7:30 PM IST)`
                      : ' before packing'}
                    .
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={waHelpUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-amber-300 text-amber-950 rounded-lg text-[13px] font-semibold hover:bg-amber-100"
                    >
                      <WhatsAppIcon className="w-4 h-4 text-emerald-700" />
                      <span>Questions? Chat on WhatsApp</span>
                    </a>
                    {canRequestCancellation && !order.cancellationRequestedAt && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelRequestError(null);
                          setCancelRequestReason('');
                          setShowCancelRequestModal(true);
                        }}
                        className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-white border border-amber-400 text-amber-950 rounded-lg text-[13px] font-semibold hover:bg-amber-100"
                      >
                        <span>Request Cancellation</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Server-anchored Payment Hold Banner OR Expired Card */}
                  {isExpired ? (
                    <div
                      data-testid="payment-expired-card"
                      className="p-5 bg-stone-100 border border-stone-300 rounded-xl text-xs text-stone-800 space-y-3"
                    >
                      <div className="flex items-center gap-2 font-semibold text-sm text-stone-900">
                        <AlertCircleIcon className="w-5 h-5 text-amber-700" />
                        <span>{paymentWindowMinutes}-Minute Stock Hold Expired</span>
                      </div>
                      <p className="leading-relaxed">
                        The temporary stock reservation for this order ended. If you already completed the UPI payment, share your 12-digit UTR below so our team can verify it.
                      </p>
                      <Link
                        href="/shop"
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-maroon text-white rounded-lg text-xs font-semibold"
                      >
                        Browse Pieces &amp; Re-order
                      </Link>
                    </div>
                  ) : (
                    <div
                      data-testid="payment-hold-countdown"
                      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs transition-colors ${
                        isCountdownUrgent
                          ? 'bg-amber-50/90 border-amber-200 text-amber-950'
                          : 'bg-brand-cream/70 border-brand-sand text-stone-800'
                      }`}
                    >
                      <span className="font-medium">
                        Pieces held for{' '}
                        <strong className="font-mono text-sm text-stone-900">{countdownText}</strong> while you complete UPI payment.
                      </span>
                      <span
                        className={`font-mono font-bold bg-white px-2.5 py-1 rounded border flex-shrink-0 ${
                          isCountdownUrgent ? 'text-amber-900 border-amber-200' : 'text-stone-900 border-brand-sand'
                        }`}
                      >
                        {countdownText}
                      </span>
                    </div>
                  )}

                  {upiReturnChecking && (
                    <div
                      data-testid="upi-return-banner"
                      className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 font-medium"
                    >
                      Checking with your bank for UPI confirmation...
                    </div>
                  )}

                  {/* Bank Transfer (NEFT / RTGS) Panel OR Desktop QR + Mobile UPI App Buttons */}
                  {order.paymentMethod === 'NET_BANKING_DIRECT' ? (
                    <div
                      data-testid="bank-transfer-instructions"
                      className="bg-brand-cream/60 rounded-xl border border-brand-sand/70 p-4 space-y-3 text-xs text-stone-800"
                    >
                      <span className="font-serif text-sm font-semibold text-stone-900 block">
                        Direct NEFT / RTGS / IMPS Bank Transfer
                      </span>
                      <p className="leading-relaxed text-stone-700">
                        Transfer exact amount{' '}
                        <strong className="text-brand-maroon">{formatPrice(order.totalPaise)}</strong> using reference{' '}
                        <span className="font-mono font-bold">{paymentNoteTag}</span>, then share the 12-digit UPI Reference / RRN below so our team can verify bank credit.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white p-3.5 rounded-lg border border-stone-200">
                        <div>
                          <span className="text-[11px] uppercase tracking-wider text-stone-500 block font-semibold">Beneficiary</span>
                          <span className="font-semibold text-stone-900">
                            {order.paymentInstructionSnapshot?.bankAccountName || studioSettings?.bankTransferAccountName || 'NAVA CREATIONS'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] uppercase tracking-wider text-stone-500 block font-semibold">Bank &amp; IFSC</span>
                          <span className="font-mono text-stone-900">
                            {order.paymentInstructionSnapshot?.bankName || studioSettings?.bankTransferBankName || 'Configured Atelier Account'}
                            {(order.paymentInstructionSnapshot?.bankIfsc || studioSettings?.bankTransferIfsc)
                              ? ` · ${order.paymentInstructionSnapshot?.bankIfsc || studioSettings?.bankTransferIfsc}`
                              : ''}
                          </span>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-[11px] uppercase tracking-wider text-stone-500 block font-semibold">Account Number</span>
                          <span className="font-mono font-bold text-stone-900 select-all">
                            {order.paymentInstructionSnapshot?.bankAccountNumber ||
                              studioSettings?.bankTransferAccountNumber ||
                              'Contact atelier WhatsApp desk if unconfigured'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                  <div className="bg-brand-cream/60 rounded-xl border border-brand-sand/70 p-4 sm:p-5 space-y-4">
                    {/* Mobile-only 1-tap UPI app launcher (hidden on desktop >= 768px) */}
                    {canonicalUpi ? (
                      <div className="md:hidden space-y-2.5">
                        <a
                          href={upiIntent?.upiUri || canonicalUpi.upiUri}
                          data-testid="open-upi-app-btn"
                          onClick={() => trackFunnelEvent('upi_intent_clicked', { app: 'generic', orderNumber: order.orderNumber })}
                          className="w-full min-h-[44px] flex items-center justify-center px-4 py-2.5 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg text-[13px] font-semibold transition-colors"
                        >
                          Pay with UPI App ({formatPrice(activePayablePaise)})
                        </a>

                        <div className="flex flex-wrap gap-2" data-testid="mobile-open-upi-apps">
                          <a
                            href={upiIntent?.appDeepLinks?.gpay || canonicalUpi.appDeepLinks.gpay}
                            data-testid="gpay-deep-link"
                            onClick={() => trackFunnelEvent('upi_intent_clicked', { app: 'gpay', orderNumber: order.orderNumber })}
                            className="flex-1 min-w-[74px] min-h-[44px] flex items-center justify-center px-3 py-2 bg-stone-900 text-white rounded-lg text-[13px] font-semibold hover:bg-stone-800"
                          >
                            GPay
                          </a>
                          <a
                            href={upiIntent?.appDeepLinks?.phonepe || canonicalUpi.appDeepLinks.phonepe}
                            data-testid="phonepe-deep-link"
                            onClick={() => trackFunnelEvent('upi_intent_clicked', { app: 'phonepe', orderNumber: order.orderNumber })}
                            className="flex-1 min-w-[74px] min-h-[44px] flex items-center justify-center px-3 py-2 bg-purple-700 text-white rounded-lg text-[13px] font-semibold hover:bg-purple-800"
                          >
                            PhonePe
                          </a>
                          <a
                            href={upiIntent?.appDeepLinks?.paytm || canonicalUpi.appDeepLinks.paytm}
                            data-testid="paytm-deep-link"
                            onClick={() => trackFunnelEvent('upi_intent_clicked', { app: 'paytm', orderNumber: order.orderNumber })}
                            className="flex-1 min-w-[74px] min-h-[44px] flex items-center justify-center px-3 py-2 bg-blue-600 text-white rounded-lg text-[13px] font-semibold hover:bg-blue-700"
                          >
                            Paytm
                          </a>
                          <a
                            href={upiIntent?.appDeepLinks?.bhim || canonicalUpi.appDeepLinks.bhim}
                            data-testid="bhim-deep-link"
                            onClick={() => trackFunnelEvent('upi_intent_clicked', { app: 'bhim', orderNumber: order.orderNumber })}
                            className="flex-1 min-w-[74px] min-h-[44px] flex items-center justify-center px-3 py-2 bg-emerald-700 text-white rounded-lg text-[13px] font-semibold hover:bg-emerald-800"
                          >
                            BHIM
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div
                        data-testid="upi-unconfigured-notice"
                        className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-[13px] text-amber-900"
                      >
                        Direct UPI collection is awaiting studio VPA configuration. Please contact our studio on WhatsApp or choose Cash on Delivery.
                      </div>
                    )}

                    {/* Primary Desktop Focal QR + Mobile Manual Fallback QR */}
                    <div className="flex flex-col md:flex-row items-center justify-between gap-5">
                      <div className="flex flex-col items-center justify-center p-3.5 bg-white rounded-xl border border-stone-200 text-center flex-shrink-0 shadow-xs">
                        {upiIntent?.qrDataUrl || clientQrDataUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={upiIntent?.qrDataUrl || clientQrDataUrl}
                            alt="UPI payment QR code"
                            data-testid="upi-qr-image"
                            className="w-44 h-44 rounded-lg"
                          />
                        ) : (
                          <div className="w-44 h-44 bg-stone-50 border border-stone-200 rounded flex items-center justify-center text-[13px] text-stone-500">
                            Generating QR...
                          </div>
                        )}
                        <span className="mt-2 text-[13px] font-medium text-stone-700 max-w-[200px]">
                          Scan with GPay, PhonePe, Paytm, or BHIM on your phone
                        </span>
                      </div>

                      {/* Clean Manual Details + Compact Inline Copy Icons */}
                      <div className="flex-1 w-full space-y-3 text-[13px] text-stone-700">
                        <div className="space-y-2" data-testid="honest-payment-instructions">
                          <p className="font-semibold text-sm text-stone-900">
                            How to complete payment
                          </p>
                          <ol className="space-y-1 text-[13px] text-stone-700 leading-relaxed">
                            <li>
                              <strong className="text-stone-900">1. Pay {formatPrice(activePayablePaise)}</strong> via QR scan
                              <span className="md:hidden"> or UPI app above</span>
                            </li>
                            <li>
                              <strong className="text-stone-900">2. Copy the 12-digit UTR / UPI Transaction ID</strong> from your payment receipt
                            </li>
                            <li>
                              <strong className="text-stone-900">3. Enter it below</strong> &mdash; our Bengaluru studio confirms within{' '}
                              {studioSettings.underReviewEtaText || '2–4 business hours'}
                            </li>
                          </ol>
                          <p className="text-[13px] text-stone-600">
                            Your order is confirmed once our studio verifies your payment. A submitted reference number is not confirmed payment.
                          </p>
                        </div>

                        <div className="bg-white rounded-xl border border-stone-200 divide-y divide-stone-100">
                          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                            <div className="min-w-0">
                              <span className="text-[11px] uppercase tracking-wider text-stone-500 block font-semibold">
                                UPI ID
                              </span>
                              <span className="font-mono font-semibold text-stone-900 text-[13px] break-all select-all">
                                {activeUpiVpa || 'Not configured'}
                              </span>
                            </div>
                            <button
                              type="button"
                              data-testid="copy-upi-id-btn"
                              aria-label="Copy UPI ID"
                              disabled={!activeUpiVpa}
                              onClick={handleCopyUpiId}
                              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 bg-stone-50 hover:bg-stone-100 disabled:opacity-50 border border-stone-200 rounded-lg text-[13px] font-medium text-stone-800 flex-shrink-0 transition-colors"
                            >
                              <CopyIcon className="w-3.5 h-3.5" />
                              <span>{copiedUpiId ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                            <div className="min-w-0">
                              <span className="text-[11px] uppercase tracking-wider text-stone-500 block font-semibold">
                                Exact Amount
                              </span>
                              <span className="font-mono font-bold text-brand-maroon text-[13px] select-all">
                                {formatPrice(activePayablePaise)}
                              </span>
                            </div>
                            <button
                              type="button"
                              data-testid="copy-upi-amount-btn"
                              aria-label="Copy Exact Amount"
                              onClick={handleCopyExactAmount}
                              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 bg-stone-50 hover:bg-stone-100 border border-stone-200 rounded-lg text-[13px] font-medium text-stone-800 flex-shrink-0 transition-colors"
                            >
                              <CopyIcon className="w-3.5 h-3.5" />
                              <span>{copiedAmount ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                            <div className="min-w-0">
                              <span className="text-[11px] uppercase tracking-wider text-stone-500 block font-semibold">
                                Payment Note
                              </span>
                              <span
                                data-testid="payment-note-value"
                                className="font-mono font-semibold text-stone-900 text-[13px] break-all select-all"
                              >
                                {paymentNoteTag}
                              </span>
                            </div>
                            <button
                              type="button"
                              data-testid="copy-order-ref-btn"
                              aria-label="Copy Payment Note"
                              onClick={handleCopyOrderReferenceTag}
                              className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 bg-stone-50 hover:bg-stone-100 border border-stone-200 rounded-lg text-[13px] font-medium text-stone-800 flex-shrink-0 transition-colors"
                            >
                              <CopyIcon className="w-3.5 h-3.5" />
                              <span>{copiedOrderRef ? 'Copied' : 'Copy'}</span>
                            </button>
                          </div>
                        </div>

                        <p className="md:hidden text-[13px] text-stone-600 leading-relaxed" data-testid="upi-manual-fallback-copy">
                          If your UPI app blocks direct links, copy the UPI ID and amount above, pay manually, and enter your 12-digit UTR below.
                        </p>
                      </div>
                    </div>
                  </div>
                  )}

                  {showTwoMinuteNudge && (
                    <div
                      data-testid="delayed-utr-nudge"
                      className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-[13px] text-amber-950 font-medium"
                    >
                      Already paid? Share your 12-digit UPI reference below so our team can confirm it.
                    </div>
                  )}

                  {/* C5: Always Expanded & Directly Accessible UTR Submission Form */}
                  {showUtrForm && (
                    <div
                      data-testid="utr-submission-section"
                      className="border-t border-stone-200 pt-4 space-y-3"
                    >
                      <h3 className="text-sm font-semibold text-stone-900">
                        Enter 12-Digit UTR / UPI Transaction ID
                      </h3>

                      {utrSuccessMsg && (
                        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded text-[13px]">
                          {utrSuccessMsg}
                        </div>
                      )}

                      {utrErrorMsg && (
                        <div
                          data-testid="utr-inline-error"
                          role="alert"
                          className="p-3 bg-red-50 border border-red-200 text-red-900 rounded text-[13px]"
                        >
                          {utrErrorMsg}
                        </div>
                      )}

                      <form onSubmit={handleSubmitUtr} noValidate className="space-y-3">
                        <label htmlFor="upi-utr-input" className="block text-[13px] text-stone-600">
                          GPay: UPI Transaction ID &middot; PhonePe: UTR &middot; Paytm: UPI Ref No
                        </label>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            id="upi-utr-input"
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            pattern="[0-9]{12}"
                            maxLength={12}
                            required
                            value={utrInput}
                            onChange={(e) => {
                              setUtrErrorMsg(null);
                              setUtrInput(e.target.value);
                            }}
                            placeholder="e.g. 431289110099 (12 digits)"
                            data-testid="modal-utr-input"
                            className="flex-1 text-base sm:text-[13px] font-mono border border-stone-300 rounded px-3 py-2.5 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon min-h-[44px]"
                          />
                          <button
                            type="submit"
                            disabled={isSubmittingUtr}
                            data-testid="modal-utr-submit-btn"
                            className="px-5 py-2.5 bg-brand-maroon text-white text-[13px] font-semibold rounded hover:bg-brand-deepMaroon transition-colors disabled:opacity-60 min-h-[44px]"
                          >
                            {isSubmittingUtr ? 'Submitting...' : 'Submit UTR Reference'}
                          </button>
                        </div>
                      </form>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

        </div>

        {/* Right: Order Breakdown + Shipping Destination */}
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
                      <span className="text-[11px] text-stone-500 font-mono">
                        SKU: {item.sku} &bull; Qty: {item.quantity}
                      </span>
                    </div>
                    <span className="font-semibold text-stone-900 flex-shrink-0">
                      {formatPrice(item.totalPaise)}
                    </span>
                  </div>
                  {isDelivered && (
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
                  )}
                </div>
              ))}
            </div>

            <div className="border-t border-stone-100 pt-3 space-y-2 text-xs">
              <div className="flex justify-between text-stone-600">
                <span>Subtotal</span>
                <span className="font-semibold text-stone-900">{formatPrice(order.subtotalPaise)}</span>
              </div>
              <div className="flex justify-between text-stone-600">
                <span>Delivery</span>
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

            {/* Bounce Email Inline Recovery Notice */}
            {emailBounced && (
              <div
                data-testid="email-bounced-notice"
                className="border-t border-amber-200 bg-amber-50/80 rounded-lg p-3.5 space-y-2 text-[13px] text-amber-950"
              >
                <p className="font-medium">
                  Your last order email could not be delivered. Update your email below to receive receipts and tracking updates.
                </p>
                <form onSubmit={handleUpdateBouncedEmail} className="flex flex-wrap gap-2">
                  <input
                    type="email"
                    required
                    value={newEmailInput}
                    onChange={(e) => setNewEmailInput(e.target.value)}
                    placeholder="you@example.com"
                    aria-label="Updated email address"
                    data-testid="update-order-email-input"
                    className="flex-1 min-w-[200px] min-h-[44px] text-base sm:text-[13px] border border-amber-300 rounded-lg px-3 py-2 bg-white text-stone-900"
                  />
                  <button
                    type="submit"
                    disabled={emailUpdateBusy}
                    data-testid="update-order-email-btn"
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-brand-maroon hover:bg-brand-deepMaroon text-white text-[13px] font-semibold disabled:opacity-50"
                  >
                    {emailUpdateBusy ? 'Updating...' : 'Update & Resend'}
                  </button>
                </form>
                {emailUpdateFeedback && (
                  <p
                    className={
                      emailUpdateFeedback.type === 'err' ? 'text-red-700 text-xs' : 'text-emerald-800 text-xs'
                    }
                  >
                    {emailUpdateFeedback.text}
                  </p>
                )}
              </div>
            )}

            {/* Subtle Secondary Order Actions inside Summary Card */}
            <div className="border-t border-stone-100 pt-3 flex flex-wrap items-center gap-2">
              <a
                href={sendSummaryWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="send-summary-whatsapp-btn"
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-200 rounded-lg text-[13px] font-medium transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 text-emerald-700" />
                <span>Send summary to my WhatsApp</span>
              </a>

              <a
                href={waHelpUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="whatsapp-help-btn"
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 bg-stone-50 hover:bg-stone-100 text-stone-800 border border-stone-200 rounded-lg text-[13px] font-medium transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 text-emerald-700" />
                <span>{isPaymentVerified ? 'Need Help? Order Support' : 'Need Help? Chat on WhatsApp'}</span>
              </a>

              {canShowOrderReceipt && (
                <>
                  <a
                    href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf`}
                    download
                    data-testid="download-receipt-pdf-btn"
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg text-[13px] font-medium transition-colors"
                  >
                    <span>Download Receipt (PDF)</span>
                  </a>
                  <button
                    type="button"
                    data-testid="print-invoice-btn"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 bg-stone-50 hover:bg-stone-100 text-stone-800 border border-stone-200 rounded-lg text-[13px] font-medium transition-colors"
                  >
                    <PrinterIcon className="w-4 h-4 text-stone-600" />
                    <span>Download / Print Order Receipt</span>
                  </button>
                </>
              )}

              {(order.giftWrap || order.giftMessage || order.hidePriceOnPackingSlip) && order.status !== 'CANCELLED' && (
                <a
                  href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf&type=gift`}
                  download
                  data-testid="download-gift-slip-pdf-btn"
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 bg-brand-cream hover:bg-brand-sand text-brand-maroon border border-brand-sand rounded-lg text-[13px] font-medium transition-colors"
                >
                  <span>Download Gift Slip</span>
                </a>
              )}

              {isCancellable && (
                <button
                  type="button"
                  data-testid="cancel-order-btn"
                  onClick={() => {
                    setCancelError(null);
                    setShowCancelModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 text-rose-700 hover:bg-rose-50 border border-stone-200 rounded-lg text-[13px] font-medium transition-colors"
                >
                  <span>{isCod || isPaid ? 'Cancel Order' : 'Cancel reservation'}</span>
                </button>
              )}

              {canRequestCancellation && !order.cancellationRequestedAt && (
                <button
                  type="button"
                  data-testid="request-cancellation-btn"
                  onClick={() => {
                    setCancelRequestError(null);
                    setCancelRequestReason('');
                    setShowCancelRequestModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 text-amber-900 hover:bg-amber-50 border border-amber-200 rounded-lg text-[13px] font-medium transition-colors"
                >
                  <span>Request Cancellation</span>
                </button>
              )}

              {isReturnable && (
                <button
                  type="button"
                  data-testid="request-return-btn"
                  onClick={() => {
                    setReturnError(null);
                    setShowReturnModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-2 bg-brand-cream hover:bg-brand-sand text-brand-maroon border border-brand-sand rounded-lg text-[13px] font-medium transition-colors"
                >
                  <span>Request Size Exchange / Return</span>
                </button>
              )}
            </div>
          </div>

          {isPaymentVerified && (
          <div className="bg-brand-cream/60 rounded-xl border border-brand-sand/60 p-4 space-y-3 text-xs text-stone-700">
            <div className="flex items-center gap-2">
              <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
              <span>Handcrafted bangles checked in our Bengaluru studio before dispatch.</span>
            </div>
            <div className="flex items-center gap-2">
              <TruckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
              <span>Packed flat in cushioned keepsake boxes for safe delivery.</span>
            </div>
          </div>
          )}

          {/* Shipping Destination Card (Balanced in Right Column on Desktop >=1024px) */}
          <div
            data-testid="shipping-destination-card"
            className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-3"
          >
            <h2 className="font-serif text-base font-medium text-stone-900 border-b border-stone-100 pb-2">
              Shipping Destination
            </h2>
            <div className="text-[13px] text-stone-700 space-y-1">
              <span className="font-semibold text-stone-900 block">{order.shippingAddress.name}</span>
              <span>{order.shippingAddress.addressLine1}</span>
              {order.shippingAddress.addressLine2 && <span>, {order.shippingAddress.addressLine2}</span>}
              <span className="block">
                {order.shippingAddress.city}, {order.shippingAddress.stateName} &mdash; {order.shippingAddress.postalCode}
              </span>
              <span className="block text-stone-600 pt-1">
                Contact: {order.shippingAddress.phone}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Share the Glow Referral Card (shown only after payment is verified or COD) */}
      {isPaymentVerified && (
      <div
        data-testid="referral-share-card"
        className="bg-gradient-to-r from-amber-50/90 via-brand-cream/80 to-amber-50/90 border border-brand-sand rounded-2xl p-6 sm:p-8 text-left shadow-xs space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-brand-maroon text-brand-gold flex items-center justify-center flex-shrink-0 shadow-sm">
              <SparklesIcon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-serif text-lg font-bold text-stone-900">
                Share the Glow &bull; Gift {friendRewardLabel}, Get {advocateRewardLabel}
              </h3>
              <p className="text-xs text-stone-600">
                Invite a friend: they get {friendRewardLabel} off their first order, and you earn {advocateRewardLabel} wallet credit after their order is delivered.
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
      )}

      {/* Printable Order Receipt (Gated: PAID or COD post-dispatch) */}
      {canShowOrderReceipt && (
        <div id="printable-tax-invoice" data-testid="printable-order-receipt" className="bg-white rounded-xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-100">
            <span className="text-[13px] font-medium text-emerald-800">
              {hasRealCustomerEmail && !emailBounced
                ? 'Your receipt is ready and will be sent to your email.'
                : 'Your receipt is ready.'}
            </span>
            <a
              href={`/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf`}
              download
              className="inline-flex items-center min-h-[44px] px-3.5 py-2 bg-brand-cream hover:bg-brand-sand text-brand-maroon border border-brand-sand rounded-lg text-[13px] font-medium transition-colors"
            >
              Download PDF copy
            </a>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-stone-200 pb-6">
            <div>
              <span className="font-serif text-2xl font-normal tracking-wide text-brand-maroon block">
                NAVA CREATIONS
              </span>
              <span className="text-[11px] text-stone-500 uppercase tracking-widest block font-semibold">
                Artisanal Bridal Jewellery Atelier &bull; Bengaluru
              </span>
              <p className="text-xs text-stone-600 mt-2">
                Bengaluru, Karnataka &bull; {gstNote}
              </p>
            </div>
            <div className="text-left sm:text-right text-xs text-stone-600 space-y-1">
              <span className="inline-block px-2.5 py-0.5 rounded bg-brand-cream text-brand-maroon font-bold text-xs">
                ORDER RECEIPT
              </span>
              <p className="font-mono text-stone-900 font-bold pt-1">Receipt #{order.orderNumber}</p>
              <p>Date: {formatIndianDate(order.createdAt, { dateStyle: 'long' })}</p>
              <p>Payment: {order.paymentMethod === 'COD' ? 'Cash on Delivery' : 'UPI'} &bull; Status: {order.payment?.status || order.status}</p>
              {(order.payment?.verifiedTransactionId || order.payment?.claimedUtr) && (
                <p className="font-mono text-[11px]">
                  Payment Ref: {maskPaymentRef(order.payment?.verifiedTransactionId || order.payment?.claimedUtr)}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs text-stone-700">
            <div className="p-4 bg-stone-50 rounded-lg space-y-1">
              <span className="font-semibold text-stone-900 block border-b pb-1 mb-1">
                Shipped To:
              </span>
              <span className="font-semibold text-stone-900 block">{order.shippingAddress.name}</span>
              <span>{order.shippingAddress.addressLine1}</span>
              {order.shippingAddress.addressLine2 && <span>, {order.shippingAddress.addressLine2}</span>}
              <span className="block">
                {order.shippingAddress.city}, {order.shippingAddress.stateName} &mdash; {order.shippingAddress.postalCode}
              </span>
              <span className="block text-stone-500">Mobile: {order.shippingAddress.phone}</span>
            </div>

            <div className="p-4 bg-stone-50 rounded-lg space-y-1">
              <span className="font-semibold text-stone-900 block border-b pb-1 mb-1">
                Fulfillment &amp; Courier Details:
              </span>
              <p><span className="text-stone-500">Order Channel:</span> NAVA Atelier Storefront</p>
              <p><span className="text-stone-500">Status:</span> {order.status.replace(/_/g, ' ')}</p>
              <p><span className="text-stone-500">Courier Partner:</span> {order.courierName || 'Assigned on dispatch'}</p>
              <p><span className="text-stone-500">AWB Code:</span> {order.courierAwb || 'Assigned on dispatch'}</p>
            </div>
          </div>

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
                  <td colSpan={5} className="py-2 px-3 text-right text-stone-600 font-medium">Courier Delivery</td>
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

          <div className="flex flex-col sm:flex-row items-center justify-between text-xs text-stone-500 pt-2 border-t border-stone-100">
            <span>Official Order Receipt for NAVA Creations.</span>
            <span>Support: {CONFIG.whatsapp.displayNumber} &bull; contact@nava-creations.com</span>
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
