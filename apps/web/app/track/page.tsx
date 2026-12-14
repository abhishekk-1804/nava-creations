'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ChevronRightIcon,
  SearchIcon,
  TruckIcon,
  CheckIcon,
  AlertCircleIcon,
  ArrowRightIcon,
  ShieldCheckIcon,
} from '@/components/icons';
import { humanizeOrderStatus, humanizePaymentMethod } from '@/lib/human-labels';
import { formatIndianDate } from '@/lib/format-utils';

interface TrackedOrder {
  orderNumber: string;
  status: string;
  totalPaise: number;
  totalFormatted: string;
  currentStage: number; // 0 to 5
  paymentMethod: string;
  courierName?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  items?: Array<{
    title: string;
    sku: string;
    quantity: number;
  }>;
  destinationSummary?: {
    city?: string;
    stateName?: string;
  } | null;
  createdAt: string;
  notifications: Array<{
    channel: string;
    eventType?: string;
    status: string;
    sentAt?: string | null;
  }>;
}

const STAGES = [
  { step: 1, label: 'Order Confirmed', desc: 'Payment verified & order booked' },
  { step: 2, label: 'Artisan Craft & QC', desc: 'Handcrafted by Bengaluru artisans' },
  { step: 3, label: 'Keepsake Box Packing', desc: 'Secure protective velvet box packing' },
  { step: 4, label: 'Dispatched via Courier', desc: 'In-transit with air express partner' },
  { step: 5, label: 'Delivered', desc: 'Handed over at your doorstep' },
];

export default function TrackOrderPage() {
  const [orderNumberInput, setOrderNumberInput] = useState('');
  const [identifierInput, setIdentifierInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrder | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const qOrder = (params.get('order') || '').trim().toUpperCase();
      if (qOrder) {
        setOrderNumberInput(qOrder);
      }
    } catch {
      // Ignore query parsing failure
    }
  }, []);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    const cleanOrderNumber = orderNumberInput.trim().toUpperCase();
    const cleanIdentifier = identifierInput.trim();

    if (!cleanOrderNumber) {
      setErrorMessage('Please enter your Order Number (e.g. NAV-261214-0001).');
      return;
    }

    if (!cleanIdentifier) {
      setErrorMessage('Please enter your 10-digit mobile number or email address for verification.');
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch('/api/orders/track-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'send',
          orderNumber: cleanOrderNumber,
          identifier: cleanIdentifier,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || data.error || 'Failed to send verification code.');
      }

      setInfoMessage(
        data.message ||
          'If the order number and contact match our records, a 6-digit verification code has been sent.'
      );
      setStep('verify');
    } catch (err: unknown) {
      setTrackedOrder(null);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to verify order with the provided details.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanOrderNumber = orderNumberInput.trim().toUpperCase();
    const cleanIdentifier = identifierInput.trim();
    const cleanOtp = otpInput.trim();

    if (!/^\d{6}$/.test(cleanOtp)) {
      setErrorMessage('Please enter the 6-digit verification code.');
      return;
    }

    setIsLoading(true);
    try {
      const response = await fetch('/api/orders/track-lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify',
          orderNumber: cleanOrderNumber,
          identifier: cleanIdentifier,
          otp: cleanOtp,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.message || data.error || 'Invalid or expired verification code.');
      }

      setTrackedOrder({
        ...data.order,
        notifications: data.notifications || data.order?.notifications || [],
      });
    } catch (err: unknown) {
      setTrackedOrder(null);
      setErrorMessage(
        err instanceof Error ? err.message : 'Invalid or expired verification code.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8">
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" prefetch={true} className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <Link href="/shop" prefetch={true} className="hover:text-brand-maroon">
          Shop
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium">Track Order</span>
      </nav>

      <div className="border-b border-brand-sand pb-4">
        <span className="text-[11px] tracking-widest uppercase text-brand-darkGold font-semibold block">
          NAVA CREATIONS &bull; Shipment Status
        </span>
        <h1 className="font-serif text-3xl sm:text-4xl font-normal text-stone-900 mt-1">
          Track Your Jewellery Parcel
        </h1>
        <p className="text-[13px] text-stone-600 mt-1">
          Verify ownership with a 6-digit code to view dispatch status and courier tracking from our Bengaluru studio.
        </p>
      </div>

      {/* Lookup Card */}
      <div className="bg-white rounded-2xl border border-stone-200 p-6 sm:p-8 shadow-sm">
        {step === 'request' ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="track-order-number-input"
                  className="block text-[13px] font-semibold text-stone-700 mb-1"
                >
                  Order Number *
                </label>
                <input
                  id="track-order-number-input"
                  type="text"
                  required
                  data-testid="track-order-number-input"
                  value={orderNumberInput}
                  onChange={(e) => setOrderNumberInput(e.target.value.toUpperCase())}
                  placeholder="e.g. NAV-261214-0001"
                  className="w-full min-h-[44px] text-base sm:text-[13px] font-mono uppercase border border-stone-300 rounded-lg px-3 py-2.5 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                />
              </div>

              <div>
                <label
                  htmlFor="track-identifier-input"
                  className="block text-[13px] font-semibold text-stone-700 mb-1"
                >
                  Mobile Number or Email *
                </label>
                <input
                  id="track-identifier-input"
                  type="text"
                  required
                  data-testid="track-identifier-input"
                  value={identifierInput}
                  onChange={(e) => setIdentifierInput(e.target.value)}
                  placeholder="10-digit mobile or order email"
                  className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded-lg px-3 py-2.5 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
              <span className="text-[13px] text-stone-600 flex items-center gap-1.5">
                <ShieldCheckIcon className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>6-digit verification protects your address and personal contact details.</span>
              </span>

              <button
                type="submit"
                disabled={isLoading}
                data-testid="track-submit-btn"
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 bg-brand-maroon text-white text-[13px] font-semibold rounded-lg hover:bg-brand-deepMaroon transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <SearchIcon className="w-4 h-4" />
                <span>{isLoading ? 'Sending Code...' : 'Send Verification Code'}</span>
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            {infoMessage && (
              <div
                data-testid="track-otp-sent-banner"
                className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg text-[13px]"
              >
                {infoMessage}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <label
                  htmlFor="track-otp-input"
                  className="block text-[13px] font-semibold text-stone-700 mb-1"
                >
                  6-Digit Verification Code *
                </label>
                <input
                  id="track-otp-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  data-testid="track-otp-input"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="Enter 6-digit code"
                  className="w-full min-h-[44px] text-base sm:text-[13px] font-mono tracking-widest border border-stone-300 rounded-lg px-3 py-2.5 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={isLoading}
                  data-testid="track-verify-otp-btn"
                  className="min-h-[44px] px-6 py-2.5 bg-brand-maroon text-white text-[13px] font-semibold rounded-lg hover:bg-brand-deepMaroon transition-all shadow-sm disabled:opacity-60"
                >
                  {isLoading ? 'Verifying...' : 'Verify & Track Order'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStep('request');
                    setOtpInput('');
                    setErrorMessage(null);
                  }}
                  className="min-h-[44px] px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-800 text-[13px] font-medium rounded-lg border border-stone-300 transition-colors"
                >
                  Change Details
                </button>
              </div>
            </div>
          </form>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-4 p-4 bg-red-50 border border-red-200 text-red-900 rounded-xl text-[13px] flex items-center gap-2.5"
          >
            <AlertCircleIcon className="w-5 h-5 text-red-600 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {/* Redacted Tracking Result View (no full address, no phone/email, no invoice, no mutations) */}
      {trackedOrder && (
        <div data-testid="track-redacted-result" className="space-y-6">
          <div className="bg-white rounded-2xl border border-stone-200 p-6 sm:p-8 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-3">
                <h2 className="font-serif text-2xl font-semibold text-stone-900">
                  {trackedOrder.orderNumber}
                </h2>
                <span className="text-xs px-2.5 py-1 rounded-full font-semibold tracking-wide bg-emerald-100 text-emerald-800">
                  {humanizeOrderStatus(trackedOrder.status)}
                </span>
                <span className="text-xs px-2.5 py-1 rounded-full font-mono font-medium bg-stone-100 text-stone-700">
                  {humanizePaymentMethod(trackedOrder.paymentMethod)}
                </span>
              </div>
              <p className="text-[13px] text-stone-600">
                Placed on {formatIndianDate(trackedOrder.createdAt, { dateStyle: 'long' })}
                {trackedOrder.destinationSummary?.city
                  ? ` • Destination: ${trackedOrder.destinationSummary.city}${
                      trackedOrder.destinationSummary.stateName
                        ? `, ${trackedOrder.destinationSummary.stateName}`
                        : ''
                    }`
                  : ''}
              </p>
            </div>

            <div className="text-left md:text-right">
              <span className="text-xs text-stone-500 block">Order Total</span>
              <span className="font-serif text-2xl font-bold text-brand-maroon">
                {trackedOrder.totalFormatted}
              </span>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-serif text-lg font-medium text-stone-900 flex items-center gap-2">
                <TruckIcon className="w-5 h-5 text-brand-maroon" />
                <span>Order &amp; Delivery Progress</span>
              </h3>
              <span className="text-xs font-semibold text-stone-600">
                {trackedOrder.currentStage > 0
                  ? `Stage ${trackedOrder.currentStage} of 5`
                  : 'Awaiting Payment Verification'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-4 relative">
              {STAGES.map((s) => {
                const isPassed = trackedOrder.currentStage >= s.step;
                const isCurrent = trackedOrder.currentStage === s.step;

                return (
                  <div
                    key={s.step}
                    className={`p-4 rounded-xl border flex flex-col justify-between transition-all ${
                      isPassed
                        ? 'border-emerald-300 bg-emerald-50/60'
                        : isCurrent
                        ? 'border-brand-maroon bg-brand-cream/60 ring-2 ring-brand-maroon/20'
                        : 'border-stone-200 bg-stone-50/40 opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                          isPassed
                            ? 'bg-emerald-600 text-white'
                            : isCurrent
                            ? 'bg-brand-maroon text-white'
                            : 'bg-stone-200 text-stone-600'
                        }`}
                      >
                        {isPassed ? <CheckIcon className="w-4 h-4" /> : s.step}
                      </span>
                    </div>
                    <div>
                      <span className="text-[13px] font-semibold text-stone-900 block">
                        {s.label}
                      </span>
                      <p className="text-xs text-stone-600 mt-0.5 leading-snug">{s.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>

            {trackedOrder.trackingNumber && (
              <div className="p-4 bg-brand-cream/50 border border-brand-sand rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="text-[13px] font-semibold text-stone-900 block">
                    Courier Partner: {trackedOrder.courierName || 'BlueDart Express'}
                  </span>
                  <span className="text-[13px] text-stone-700">
                    AWB Tracking Code:{' '}
                    <span className="font-mono font-bold text-stone-900">
                      {trackedOrder.trackingNumber}
                    </span>
                  </span>
                </div>
                {trackedOrder.trackingUrl && (
                  <a
                    href={trackedOrder.trackingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 bg-stone-900 text-white text-[13px] font-semibold rounded-lg hover:bg-stone-800 transition-colors shadow-sm self-start sm:self-auto"
                  >
                    <span>Track Shipment</span>
                    <ArrowRightIcon className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Item Summary & Notification Status (No PII) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-stone-200 p-6 shadow-sm space-y-3">
              <h4 className="font-serif text-base font-semibold text-stone-900 border-b border-stone-100 pb-2">
                Jewellery Pieces ({(trackedOrder.items || []).length})
              </h4>
              <div className="divide-y divide-stone-100 text-[13px]">
                {(trackedOrder.items || []).map((item, idx) => (
                  <div key={idx} className="py-2.5 first:pt-0 last:pb-0 flex justify-between gap-3">
                    <div>
                      <span className="font-medium text-stone-900 block">{item.title}</span>
                      <span className="text-xs text-stone-500 font-mono">
                        Qty: {item.quantity} &bull; SKU: {item.sku}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-stone-200 p-6 shadow-sm space-y-3">
              <h4 className="font-serif text-base font-semibold text-stone-900 border-b border-stone-100 pb-2">
                Order Updates &amp; Portal
              </h4>
              <div className="space-y-2">
                {(['WHATSAPP', 'SMS', 'EMAIL'] as const).map((channel) => {
                  const log = (trackedOrder.notifications || []).find((n) => n.channel === channel);
                  return (
                    <div
                      key={channel}
                      className="px-3 py-2 rounded-lg border border-stone-200 bg-stone-50 flex items-center justify-between text-[13px]"
                    >
                      <span className="font-medium text-stone-800">{channel} Updates</span>
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                          log ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-200 text-stone-700'
                        }`}
                      >
                        {log ? 'Sent' : 'Queued'}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="text-xs text-stone-500 pt-1">
                Need to submit a UPI reference or download an invoice? Sign in on your account or verify full order access on the order portal.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
