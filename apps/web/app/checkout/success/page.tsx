'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ChevronRightIcon,
  CheckIcon,
  ArrowRightIcon,
  ShoppingBagIcon,
  WhatsAppIcon,
  ShieldCheckIcon,
  TruckIcon,
  SparklesIcon,
  AlertCircleIcon,
  RefreshCwIcon,
} from '@/components/icons';
import { buildWhatsAppLink } from '@/lib/config';
import { trackFunnelEvent } from '@/lib/analytics';

function CheckoutSuccessContent() {
  const searchParams = useSearchParams();
  const orderNumber =
    searchParams.get('orderNumber') ||
    searchParams.get('order_id') ||
    searchParams.get('order') ||
    '';

  const [copied, setCopied] = useState(false);
  const [copiedReferral, setCopiedReferral] = useState(false);
  const [loadedOrder, setLoadedOrder] = useState(!orderNumber);
  const [orderTotalPaise, setOrderTotalPaise] = useState<number>(0);
  const [orderPaymentStatus, setOrderPaymentStatus] = useState<string | null>(null);
  const [orderPaymentState, setOrderPaymentState] = useState<string | null>(null);
  const [orderPaymentMethod, setOrderPaymentMethod] = useState<string | null>(null);
  const [orderStatus, setOrderStatus] = useState<string | null>(null);
  const [leadTimeDays, setLeadTimeDays] = useState<number>(4);
  const [underReviewEta, setUnderReviewEta] = useState<string>('2 to 4 business hours');
  const [referralFriendRewardPaise, setReferralFriendRewardPaise] = useState<number>(20000);
  const [referralAdvocateRewardPaise, setReferralAdvocateRewardPaise] = useState<number>(20000);
  const [shouldCelebrate, setShouldCelebrate] = useState<boolean>(false);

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

    fetch('/api/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.settings?.standardLeadTimeDays) {
          setLeadTimeDays(data.settings.standardLeadTimeDays);
        }
        if (data?.settings?.underReviewEtaText) {
          setUnderReviewEta(data.settings.underReviewEtaText);
        }
        if (typeof data?.settings?.referralFriendRewardPaise === 'number') {
          setReferralFriendRewardPaise(data.settings.referralFriendRewardPaise);
        }
        if (typeof data?.settings?.referralAdvocateRewardPaise === 'number') {
          setReferralAdvocateRewardPaise(data.settings.referralAdvocateRewardPaise);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!orderNumber) {
      setLoadedOrder(true);
      return;
    }

    Promise.all([
      fetch(`/api/orders/${encodeURIComponent(orderNumber)}/payment-status`).then((res) =>
        res.ok ? res.json() : null
      ),
      fetch(`/api/orders/${encodeURIComponent(orderNumber)}`).then((res) =>
        res.ok ? res.json() : null
      ),
    ])
      .then(([statusData, orderData]) => {
        if (statusData?.paymentStatus) setOrderPaymentStatus(statusData.paymentStatus);
        if (statusData?.paymentState) setOrderPaymentState(statusData.paymentState);
        if (statusData?.orderStatus) setOrderStatus(statusData.orderStatus);
        if (orderData?.order) {
          if (orderData.order.totalPaise) setOrderTotalPaise(orderData.order.totalPaise);
          if (orderData.order.status) setOrderStatus(orderData.order.status);
          if (orderData.order.paymentState) setOrderPaymentState(orderData.order.paymentState);
          if (orderData.order.paymentMethod) setOrderPaymentMethod(orderData.order.paymentMethod);
          if (orderData.order.payment?.status) setOrderPaymentStatus(orderData.order.payment.status);
        }
      })
      .catch(() => {})
      .finally(() => setLoadedOrder(true));
  }, [orderNumber]);

  const isPaidVerified =
    orderPaymentStatus === 'PAID' ||
    orderPaymentStatus === 'CONFIRMED' ||
    orderPaymentStatus === 'VERIFIED' ||
    orderPaymentState === 'paid' ||
    orderStatus === 'PAYMENT_CONFIRMED' ||
    orderStatus === 'PROCESSING' ||
    orderStatus === 'SHIPPED' ||
    orderStatus === 'OUT_FOR_DELIVERY' ||
    orderStatus === 'DELIVERED';

  const isCodConfirmed =
    orderPaymentMethod === 'COD' &&
    orderStatus !== 'CANCELLED' &&
    orderPaymentState !== 'failed';

  const isPaidOrCod = isPaidVerified || isCodConfirmed;

  const isUnderReview =
    !isPaidOrCod &&
    (orderPaymentState === 'under_review' ||
      orderStatus === 'AWAITING_PAYMENT_VERIFICATION' ||
      orderPaymentStatus === 'AWAITING_VERIFICATION');

  // Once-only purchase analytics & pure-CSS celebration: ONLY fire once per confirmed paid/COD order
  useEffect(() => {
    if (!orderNumber || !loadedOrder || !isPaidOrCod) return;
    try {
      const celebrateKey = `nava_celebrated_${orderNumber}`;
      if (window.sessionStorage.getItem(celebrateKey) !== '1') {
        window.sessionStorage.setItem(celebrateKey, '1');
        setShouldCelebrate(true);
      }

      const dedupeKey = `nava_purchase_tracked_${orderNumber}`;
      if (window.sessionStorage.getItem(dedupeKey) === '1') return;
      window.sessionStorage.setItem(dedupeKey, '1');
    } catch {
      // Proceed cleanly if sessionStorage unavailable
    }
    trackFunnelEvent('order_paid', {
      orderNumber,
      valuePaise: orderTotalPaise,
      paymentMethod: orderPaymentMethod,
    });
  }, [orderNumber, loadedOrder, isPaidOrCod, orderTotalPaise, orderPaymentMethod]);

  const formatRewardRupees = (paise: number) =>
    new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(paise / 100);

  const friendRewardLabel = formatRewardRupees(referralFriendRewardPaise);
  const advocateRewardLabel = formatRewardRupees(referralAdvocateRewardPaise);
  const totalFormatted = formatRewardRupees(orderTotalPaise);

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

  const handleCopy = () => {
    if (!orderNumber) return;
    navigator.clipboard.writeText(orderNumber);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  if (!loadedOrder) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-20 text-center text-sm text-stone-600">
        Confirming your order status...
      </div>
    );
  }

  // Dedicated screen for unpaid pending order landed here prematurely
  if (orderNumber && !isPaidOrCod && !isUnderReview) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16 space-y-6" data-testid="success-pending-payment">
        <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center mx-auto">
            <AlertCircleIcon className="w-8 h-8" />
          </div>
          <h1 className="font-serif text-2xl sm:text-3xl font-normal text-stone-900">
            Payment Needed to Confirm Order
          </h1>
          <p className="text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
            Order <span className="font-mono font-bold text-stone-900">{orderNumber}</span> has not received payment confirmation yet. Complete your UPI payment on the order page.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              href={`/orders/${encodeURIComponent(orderNumber)}`}
              data-testid="track-order-success-cta"
              className="inline-flex items-center gap-2 px-6 py-3 bg-brand-maroon text-white rounded-xl text-xs font-semibold hover:bg-brand-deepMaroon min-h-[44px]"
            >
              <span>Complete Payment</span>
              <ArrowRightIcon className="w-4 h-4" />
            </Link>
            <Link
              href="/shop"
              className="inline-flex items-center gap-2 px-6 py-3 bg-white border border-stone-300 text-stone-800 rounded-xl text-xs font-semibold hover:bg-stone-50 min-h-[44px]"
            >
              <span>Continue Shopping</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Dedicated screen for under_review UTR submission
  if (orderNumber && isUnderReview) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16 space-y-6" data-testid="success-under-review">
        <div className="bg-white rounded-2xl border border-amber-300 shadow-sm p-8 text-center space-y-5">
          <div className="w-16 h-16 rounded-full bg-amber-50 text-amber-700 border border-amber-200 flex items-center justify-center mx-auto">
            <RefreshCwIcon className="w-8 h-8" />
          </div>
          <div className="space-y-2">
            <span className="text-xs uppercase tracking-widest text-amber-800 font-semibold block">
              Payment Under Verification
            </span>
            <h1 className="font-serif text-2xl sm:text-3xl font-normal text-stone-900">
              Checking Your UPI Reference
            </h1>
            <p className="text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
              We recorded your UPI reference for <span className="font-mono font-bold text-stone-900">{orderNumber}</span>. Our studio team usually confirms payments within <strong>{underReviewEta}</strong> during business hours.
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              href={`/orders/${encodeURIComponent(orderNumber)}`}
              data-testid="track-order-success-cta"
              className="inline-flex items-center gap-2 px-6 py-3 bg-brand-maroon text-white rounded-xl text-xs font-semibold hover:bg-brand-deepMaroon min-h-[44px]"
            >
              <span>Track Order</span>
              <ArrowRightIcon className="w-4 h-4" />
            </Link>
            <Link
              href="/shop"
              className="inline-flex items-center gap-2 px-6 py-3 bg-white border border-stone-300 text-stone-800 rounded-xl text-xs font-semibold hover:bg-stone-50 min-h-[44px]"
            >
              <span>Continue Shopping</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const estimatedRewardPaise = Math.round(orderTotalPaise * 0.05) + (orderTotalPaise >= 349900 ? 25000 : 0);

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-6">
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" prefetch={true} className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <Link href="/shop" prefetch={true} className="hover:text-brand-maroon">
          Shop
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium">Order Confirmation</span>
      </nav>

      {/* Verified Confirmation Card (First: Confirmation, Summary & Primary CTAs) */}
      <div className="bg-white rounded-2xl border border-brand-sand shadow-sm p-6 sm:p-10 text-center space-y-6">
        <div
          data-testid="success-celebration"
          data-celebrated={shouldCelebrate ? 'true' : 'false'}
          className={`relative w-16 h-16 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center mx-auto ${
            shouldCelebrate ? 'nava-celebrate-badge' : ''
          }`}
        >
          <CheckIcon className="w-8 h-8" />
        </div>

        <div className="space-y-2">
          <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block">
            NAVA CREATIONS &bull; Bengaluru Studio
          </span>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal text-stone-900">
            Order Successfully Placed
          </h1>
          <p className="text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
            Your order is confirmed and queued for crafting &amp; quality inspection. Estimated dispatch within{' '}
            <strong>{leadTimeDays} business days</strong>.
          </p>
        </div>

        {orderNumber && (
          <div
            data-testid="success-order-summary"
            className="p-5 bg-brand-cream/60 rounded-xl border border-brand-sand max-w-md mx-auto space-y-3"
          >
            <span className="text-xs uppercase tracking-wider text-stone-600 font-medium block">
              Order Number
            </span>
            <div className="flex items-center justify-center gap-2">
              <span className="font-mono text-xl sm:text-2xl font-bold text-brand-maroon tracking-wider select-all">
                {orderNumber}
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="px-2.5 py-1 text-xs font-semibold bg-white border border-brand-sand rounded text-stone-700 hover:text-brand-maroon transition-colors"
                title="Copy Order ID"
              >
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
            {orderTotalPaise > 0 && (
              <div className="pt-2 border-t border-brand-sand/70 flex items-center justify-between text-xs text-stone-700">
                <span>{isCodConfirmed ? 'Cash on Delivery Total' : 'Amount Paid'}</span>
                <span className="font-semibold text-stone-900">{totalFormatted}</span>
              </div>
            )}
          </div>
        )}

        {orderNumber && (
          <div
            data-testid="wallet-cashback-badge"
            className="max-w-md mx-auto p-3.5 bg-gradient-to-r from-amber-50 to-brand-cream/80 border border-amber-200 rounded-xl flex items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2">
              <SparklesIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
              <span className="text-xs font-semibold text-stone-900">NAVA Wallet Reward</span>
            </div>
            <span className="text-xs font-semibold text-emerald-900 bg-emerald-100 px-2.5 py-0.5 rounded-full">
              {estimatedRewardPaise > 0
                ? `+${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(estimatedRewardPaise / 100)} unlocks post-delivery`
                : 'Unlocks 7 days post-delivery'}
            </span>
          </div>
        )}

        {/* Single Clean WhatsApp Opt-in Row */}
        {orderNumber && (
          <div className="max-w-md mx-auto p-4 bg-stone-50 border border-stone-200 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
            <span className="text-xs text-stone-700 font-medium">
              Save your order summary &amp; courier link on WhatsApp.
            </span>
            <a
              href={buildWhatsAppLink(`Hello NAVA Creations, please share confirmation for Order ${orderNumber}.`)}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="save-receipt-whatsapp-btn"
              className="inline-flex items-center justify-center gap-1.5 text-xs text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3.5 py-2 rounded-lg font-semibold flex-shrink-0"
            >
              <WhatsAppIcon className="w-3.5 h-3.5 text-emerald-700" />
              <span>Save on WhatsApp</span>
            </a>
          </div>
        )}

        {/* Strictly TWO Primary Actions */}
        <div data-testid="success-primary-actions" className="pt-2 flex flex-wrap justify-center gap-3">
          {orderNumber ? (
            <Link
              href={`/orders/${encodeURIComponent(orderNumber)}`}
              prefetch={true}
              data-testid="track-order-success-cta"
              className="inline-flex items-center gap-2 px-6 py-3 bg-brand-maroon text-white rounded-xl text-xs font-semibold hover:bg-brand-deepMaroon transition-all shadow-sm min-h-[44px]"
            >
              <span>Track Your Order</span>
              <ArrowRightIcon className="w-4 h-4" />
            </Link>
          ) : (
            <Link
              href="/account"
              prefetch={true}
              className="inline-flex items-center gap-2 px-6 py-3 bg-brand-maroon text-white rounded-xl text-xs font-semibold hover:bg-brand-deepMaroon transition-all shadow-sm min-h-[44px]"
            >
              <span>Track Your Order</span>
              <ArrowRightIcon className="w-4 h-4" />
            </Link>
          )}

          <Link
            href="/shop"
            prefetch={true}
            className="inline-flex items-center gap-2 px-6 py-3 bg-white border border-stone-300 text-stone-800 rounded-xl text-xs font-semibold hover:bg-stone-50 transition-colors min-h-[44px]"
          >
            <ShoppingBagIcon className="w-4 h-4 text-stone-500" />
            <span>Continue Shopping</span>
          </Link>
        </div>

        <div className="pt-4 border-t border-brand-sand/50 grid grid-cols-1 sm:grid-cols-2 gap-4 text-left text-xs text-stone-600">
          <div className="flex items-center gap-2.5">
            <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
            <span>Handcrafted in Bengaluru with protective keepsake packaging.</span>
          </div>
          <div className="flex items-center gap-2.5">
            <TruckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
            <span>Courier tracking link sent as soon as dispatched.</span>
          </div>
        </div>
      </div>

      {/* Dedicated Referral Card (Below Summary & Action Buttons) */}
      <div
        data-testid="referral-share-card"
        className="bg-gradient-to-r from-amber-50/90 via-brand-cream/80 to-amber-50/90 border border-brand-sand rounded-2xl p-6 text-left shadow-xs space-y-3"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-brand-maroon text-brand-gold flex items-center justify-center flex-shrink-0 text-sm">
            ✨
          </div>
          <div>
            <h2 className="font-serif text-base font-bold text-stone-900">
              Share the Glow &bull; Gift {friendRewardLabel}, Get {advocateRewardLabel}
            </h2>
            <p className="text-xs text-stone-600">
              Invite a friend: they get {friendRewardLabel} off their first order, and you earn {advocateRewardLabel} wallet credit after their order is delivered.
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 flex items-center bg-white border border-stone-200 rounded-lg px-3 py-2 text-xs font-mono text-stone-700 truncate">
            <span className="truncate">{referralUrl}</span>
          </div>
          <button
            type="button"
            data-testid="copy-referral-link-btn"
            onClick={handleCopyReferral}
            className="min-h-[44px] px-4 py-2 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800 flex-shrink-0"
          >
            {copiedReferral ? 'Copied!' : 'Copy Link'}
          </button>
          <a
            href={whatsappReferralShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="share-referral-whatsapp-btn"
            onClick={() => {
              trackFunnelEvent('referral_share', { orderNumber, referralCode, action: 'whatsapp_click' });
            }}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 py-2 px-4 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold flex-shrink-0"
          >
            <WhatsAppIcon className="w-3.5 h-3.5" />
            <span>Share</span>
          </a>
        </div>
      </div>

      <style jsx>{`
        @media (prefers-reduced-motion: no-preference) {
          .nava-celebrate-badge {
            animation: navaCelebratePop 0.65s cubic-bezier(0.22, 1, 0.36, 1) 1;
            box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.35);
          }
          @keyframes navaCelebratePop {
            0% {
              transform: scale(0.75);
              box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.45);
            }
            60% {
              transform: scale(1.08);
              box-shadow: 0 0 0 14px rgba(16, 185, 129, 0);
            }
            100% {
              transform: scale(1);
              box-shadow: 0 0 0 0 rgba(16, 185, 129, 0);
            }
          }
        }
      `}</style>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto px-4 py-20 text-center">
          <p className="text-sm text-stone-500">Loading order confirmation...</p>
        </div>
      }
    >
      <CheckoutSuccessContent />
    </Suspense>
  );
}
