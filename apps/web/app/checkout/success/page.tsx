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
  const [orderTotalPaise, setOrderTotalPaise] = useState<number>(0);
  const [orderPaymentStatus, setOrderPaymentStatus] = useState<string | null>(null);
  const [orderPaymentMethod, setOrderPaymentMethod] = useState<string | null>(null);
  const [orderStatus, setOrderStatus] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<Array<{
    channel: string;
    recipient: string;
    status: string;
    timestamp: string;
  }>>([]);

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

  const referralUrl = `${origin}/shop?ref=${referralCode}`;
  const whatsappReferralShareUrl = `https://wa.me/?text=${encodeURIComponent(
    `Hey! Discover NAVA Creations for bespoke handcrafted bangles from Bengaluru. Use my invite code "${referralCode}" to get ₹200 off your first bridal or festive order: ${referralUrl}`
  )}`;

  useEffect(() => {
    if (orderNumber) {
      trackFunnelEvent('order_paid', { orderNumber });
      fetch(`/api/orders/${encodeURIComponent(orderNumber)}/payment-status`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.notifications) {
            setNotifications(data.notifications);
          }
          if (data?.paymentStatus) {
            setOrderPaymentStatus(data.paymentStatus);
          }
        })
        .catch(() => {});

      fetch(`/api/orders/${encodeURIComponent(orderNumber)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.order) {
            if (data.order.totalPaise) {
              setOrderTotalPaise(data.order.totalPaise);
            }
            if (data.order.status) {
              setOrderStatus(data.order.status);
            }
            if (data.order.paymentMethod) {
              setOrderPaymentMethod(data.order.paymentMethod);
            }
            if (data.order.payment?.status) {
              setOrderPaymentStatus(data.order.payment.status);
            }
          }
        })
        .catch(() => {});
    }
  }, [orderNumber]);

  const isPaidOrCod =
    orderPaymentStatus === 'PAID' ||
    orderPaymentStatus === 'CONFIRMED' ||
    orderPaymentStatus === 'VERIFIED' ||
    orderStatus === 'PAYMENT_CONFIRMED' ||
    orderStatus === 'PROCESSING' ||
    orderStatus === 'SHIPPED' ||
    orderStatus === 'DELIVERED' ||
    orderPaymentMethod === 'COD';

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

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-20 space-y-8">
      {/* Breadcrumb */}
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

      {/* Main Confirmation Card */}
      <div className="bg-white rounded-2xl border border-brand-sand shadow-sm p-8 sm:p-12 text-center space-y-6">
        <div className="w-20 h-20 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center mx-auto shadow-inner">
          <CheckIcon className="w-10 h-10" />
        </div>

        <div className="space-y-2">
          <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block">
            NAVA CREATIONS Atelier &bull; Bengaluru
          </span>
          <h1 className="font-serif text-3xl sm:text-4xl font-normal text-stone-900">
            Order Successfully Placed
          </h1>
          <p className="text-xs sm:text-sm text-stone-600 max-w-md mx-auto leading-relaxed">
            Thank you for shopping with NAVA Creations. Our Bengaluru artisans are preparing your bespoke jewellery parcel.
          </p>
        </div>

        {orderNumber ? (
          <div className="p-6 bg-brand-cream/60 rounded-xl border border-brand-sand max-w-md mx-auto space-y-3">
            <span className="text-xs uppercase tracking-wider text-stone-500 font-medium block">
              Your Atelier Order Identifier
            </span>
            <div className="flex items-center justify-center gap-2">
              <span className="font-mono text-2xl sm:text-3xl font-bold text-brand-maroon tracking-wider select-all">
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
            <p className="text-[11px] text-stone-500 leading-relaxed">
              {isPaidOrCod
                ? 'Please save this order number. Real-time updates queued/dispatched to your registered contact.'
                : 'Please save this order number. Payment verification is pending and updates automatically upon confirmation.'}
            </p>
          </div>
        ) : (
          <div className="p-4 bg-amber-50 rounded-xl border border-amber-200 max-w-md mx-auto text-xs text-amber-900">
            Order confirmed. You can view all your active orders in your customer account.
          </div>
        )}

        {/* NAVA Wallet Cashback Badge */}
        {orderNumber && (
          <div
            data-testid="wallet-cashback-badge"
            className="max-w-md mx-auto p-3.5 bg-gradient-to-r from-amber-50 to-brand-cream/80 border border-amber-200/90 rounded-xl flex items-center justify-between shadow-xs"
          >
            <div className="flex items-center gap-2">
              <SparklesIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
              <span className="text-xs font-semibold text-stone-900">NAVA Atelier Wallet Reward</span>
            </div>
            <span className="text-xs font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full font-mono">
              +{new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 0 }).format(
                Math.max(1, (Math.round(orderTotalPaise * 0.05) + (orderTotalPaise >= 349900 ? 25000 : 0)) / 100)
              )} NAVA Wallet Cashback Credited
            </span>
          </div>
        )}

        {/* Multi-Channel Notification Badges */}
        {orderNumber && (
          <div className="max-w-lg mx-auto p-4 bg-stone-50 border border-stone-200 rounded-xl space-y-3 text-left">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-stone-800">
                Automated Confirmation Dispatch
              </span>
              <a
                href={buildWhatsAppLink(`Hello NAVA Atelier, I am confirming receipt of Order ${orderNumber}`)}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="save-receipt-whatsapp-btn"
                className="inline-flex items-center gap-1.5 text-[11px] text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-1 rounded font-medium"
              >
                <WhatsAppIcon className="w-3.5 h-3.5 text-emerald-600" />
                <span>Save on WhatsApp</span>
              </a>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[
                { channel: 'SMS', label: 'SMS', icon: '📱' },
                { channel: 'WHATSAPP', label: 'WhatsApp', icon: '💬' },
                { channel: 'EMAIL', label: 'Email', icon: '✉️' },
              ].map((c) => {
                const log = notifications.find((n) => n.channel === c.channel);
                const statusLabel =
                  log?.status === 'DELIVERED'
                    ? 'Delivered'
                    : log?.status === 'SENT'
                    ? 'Sent'
                    : log?.status === 'FAILED'
                    ? 'Failed'
                    : 'Queued';
                const badgeClass =
                  statusLabel === 'Delivered' || statusLabel === 'Sent'
                    ? 'bg-emerald-100 text-emerald-800'
                    : statusLabel === 'Failed'
                    ? 'bg-red-100 text-red-700'
                    : 'bg-stone-100 text-stone-600';

                return (
                  <div
                    key={c.channel}
                    className="p-2 rounded bg-white border border-stone-200 flex flex-col items-center"
                  >
                    <span className="text-sm">{c.icon}</span>
                    <span className="text-[10px] font-semibold text-stone-800 mt-0.5">{c.channel}</span>
                    <span
                      className={`text-[9px] px-1.5 py-0.2 rounded-full font-medium mt-1 ${badgeClass}`}
                    >
                      {statusLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* "Share the Glow — Gift ₹200, Get ₹200" Referral Card */}
        <div
          data-testid="referral-share-card"
          className="max-w-lg mx-auto bg-gradient-to-r from-amber-50/90 via-brand-cream/80 to-amber-50/90 border border-brand-sand rounded-2xl p-6 text-left shadow-xs space-y-4"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-brand-maroon text-brand-gold flex items-center justify-center flex-shrink-0 text-lg shadow-sm">
              ✨
            </div>
            <div>
              <h3 className="font-serif text-base font-bold text-stone-900">
                Share the Glow &bull; Gift ₹200, Get ₹200
              </h3>
              <p className="text-xs text-stone-600">
                Give your loved ones ₹200 off handcrafted Bengaluru bangles. Earn ₹200 store credit when their order delivers.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
            <div className="flex-1 flex items-center bg-white border border-stone-200 rounded-lg px-3 py-2 text-xs font-mono text-stone-700 truncate shadow-inner">
              <span className="truncate">{referralUrl}</span>
            </div>
            <button
              type="button"
              data-testid="copy-referral-link-btn"
              onClick={handleCopyReferral}
              className="px-3.5 py-2 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800 transition-colors flex-shrink-0"
            >
              {copiedReferral ? 'Copied!' : 'Copy Link'}
            </button>
          </div>

          <a
            href={whatsappReferralShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="share-referral-whatsapp-btn"
            onClick={() => {
              trackFunnelEvent('referral_share', { orderNumber, referralCode, action: 'whatsapp_click' });
            }}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-semibold transition-colors shadow-xs"
          >
            <WhatsAppIcon className="w-4 h-4" />
            <span>Share Invite on WhatsApp</span>
          </a>
        </div>

        {/* Bangle Care & Storage Tips */}
        <div className="max-w-lg mx-auto p-4 bg-brand-cream/40 border border-brand-sand/70 rounded-xl text-left space-y-2 text-xs text-stone-700">
          <div className="flex items-center gap-2 font-semibold text-brand-maroon">
            <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
            <span>Artisan Bangle Care &amp; Preservation Tips:</span>
          </div>
          <p className="text-[11px] text-stone-600 leading-relaxed">
            &bull; Keep Kundan &amp; Lac pieces away from direct water, cosmetics, and perfumes.<br />
            &bull; Always store pairs flat in your provided velvet keepsake box for long-term stone luster.
          </p>
        </div>

        <div className="pt-4 flex flex-wrap justify-center gap-4">
          {orderNumber ? (
            <Link
              href={`/orders/${encodeURIComponent(orderNumber)}`}
              prefetch={true}
              data-testid="track-order-success-cta"
              className="inline-flex items-center gap-2 px-6 py-3 bg-brand-maroon text-white rounded-xl text-xs font-semibold hover:bg-brand-deepMaroon transition-all shadow-sm"
            >
              <span>{isPaidOrCod ? 'Track Your Order' : 'Track Order & Submit UTR'}</span>
              <ArrowRightIcon className="w-4 h-4" />
            </Link>
          ) : (
            <Link
              href="/account"
              prefetch={true}
              className="inline-flex items-center gap-2 px-6 py-3 bg-brand-maroon text-white rounded-xl text-xs font-semibold hover:bg-brand-deepMaroon transition-all shadow-sm"
            >
              <span>View My Account Orders</span>
              <ArrowRightIcon className="w-4 h-4" />
            </Link>
          )}

          <Link
            href="/shop"
            prefetch={true}
            className="inline-flex items-center gap-2 px-6 py-3 bg-white border border-stone-300 text-stone-800 rounded-xl text-xs font-semibold hover:bg-stone-50 transition-colors"
          >
            <ShoppingBagIcon className="w-4 h-4 text-stone-500" />
            <span>Continue Shopping</span>
          </Link>
        </div>

        <div className="pt-6 border-t border-brand-sand/50 grid grid-cols-1 sm:grid-cols-2 gap-4 text-left text-xs text-stone-600">
          <div className="flex items-center gap-2.5">
            <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
            <span>Direct studio dispatch. Handcrafted in Bengaluru workshop.</span>
          </div>
          <div className="flex items-center gap-2.5">
            <TruckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
            <span>Insured courier transit in protective keepsake boxes.</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-4xl mx-auto px-4 py-20 text-center">
          <p className="text-sm text-stone-500">Loading order receipt...</p>
        </div>
      }
    >
      <CheckoutSuccessContent />
    </Suspense>
  );
}
