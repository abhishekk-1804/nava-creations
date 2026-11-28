'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ChevronRightIcon,
  SearchIcon,
  TruckIcon,
  CheckIcon,
  AlertCircleIcon,
  ArrowRightIcon,
  WhatsAppIcon,
  ShieldCheckIcon,
} from '@/components/icons';
import { buildWhatsAppLink } from '@/lib/config';
import { humanizeOrderStatus, humanizePaymentMethod } from '@/lib/human-labels';
import { formatIndianDate } from '@/lib/format-utils';

interface TrackedOrder {
  id: string;
  orderNumber: string;
  customerName?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  status: string;
  totalPaise: number;
  totalFormatted: string;
  currentStage: number; // 0 to 5
  paymentMethod: string;
  paymentStatus: string;
  courierName?: string | null;
  trackingNumber?: string | null;
  trackingUrl?: string | null;
  items?: Array<{
    title: string;
    sku: string;
    quantity: number;
    pricePaise?: number;
    unitPricePaise?: number;
  }>;
  shippingAddress?: {
    recipientName?: string;
    name?: string;
    city?: string;
    state?: string;
    stateName?: string;
    postalCode?: string;
  } | null;
  createdAt: string;
  paidAt?: string | null;
  notifications: Array<{
    channel: string;
    recipient: string;
    status: string;
    timestamp: string;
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
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrder | null>(null);

  const handleTrackSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    const cleanOrderNumber = orderNumberInput.trim().toUpperCase();
    const cleanIdentifier = identifierInput.trim();

    if (!cleanOrderNumber) {
      setErrorMessage('Please enter your Order ID (e.g. NAV-20261124-XXXX).');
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
          orderNumber: cleanOrderNumber,
          identifier: cleanIdentifier,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || data.error || 'Failed to locate order.');
      }

      setTrackedOrder({
        ...data.order,
        notifications: data.notifications || data.order?.notifications || [],
      });
    } catch (err: unknown) {
      setTrackedOrder(null);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to verify order with the provided details.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8">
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
        <span className="text-stone-900 font-medium">Track Order</span>
      </nav>

      {/* Hero Header */}
      <div className="border-b border-brand-sand pb-4">
        <span className="text-[10px] tracking-widest uppercase text-brand-darkGold font-semibold block">
          NAVA CREATIONS &bull; Live Shipment Hub
        </span>
        <h1 className="font-serif text-3xl sm:text-4xl font-normal text-stone-900 mt-1">
          Track Your Jewellery Parcel
        </h1>
        <p className="text-xs sm:text-sm text-stone-500 mt-1">
          Instant real-time dispatch timeline and courier tracking from our Bengaluru atelier.
        </p>
      </div>

      {/* Lookup Card */}
      <div className="bg-white rounded-2xl border border-stone-200 p-6 sm:p-8 shadow-sm">
        <form onSubmit={handleTrackSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Order Identifier *
              </label>
              <input
                type="text"
                required
                data-testid="track-order-number-input"
                value={orderNumberInput}
                onChange={(e) => setOrderNumberInput(e.target.value.toUpperCase())}
                placeholder="e.g. NAV-20261124-7890"
                className="w-full text-xs font-mono uppercase border border-stone-300 rounded-lg px-3 py-2.5 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 mb-1">
                Mobile Number or Email *
              </label>
              <input
                type="text"
                required
                data-testid="track-identifier-input"
                value={identifierInput}
                onChange={(e) => setIdentifierInput(e.target.value)}
                placeholder="10-digit mobile or order email"
                className="w-full text-xs border border-stone-300 rounded-lg px-3 py-2.5 bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon"
              />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-2">
            <span className="text-[11px] text-stone-500 flex items-center gap-1.5">
              <ShieldCheckIcon className="w-4 h-4 text-emerald-600 flex-shrink-0" />
              <span>Contact verification required for strict customer privacy.</span>
            </span>

            <button
              type="submit"
              disabled={isLoading}
              data-testid="track-submit-btn"
              className="w-full sm:w-auto px-6 py-2.5 bg-brand-maroon text-white text-xs font-semibold rounded-lg hover:bg-brand-deepMaroon transition-all shadow-sm flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {isLoading ? (
                <span>Locating Parcel...</span>
              ) : (
                <>
                  <SearchIcon className="w-4 h-4" />
                  <span>Track Order</span>
                </>
              )}
            </button>
          </div>
        </form>

        {errorMessage && (
          <div className="mt-4 p-4 bg-red-50 border border-red-200 text-red-900 rounded-xl text-xs flex items-center gap-2.5">
            <AlertCircleIcon className="w-5 h-5 text-red-600 flex-shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {/* Tracking Result View */}
      {trackedOrder && (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-300">
          {/* Header Strip */}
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
              <p className="text-xs text-stone-500">
                Booked on {formatIndianDate(trackedOrder.createdAt, { dateStyle: 'long' })} &bull; Bengaluru Atelier
              </p>
            </div>

            <div className="text-left md:text-right">
              <span className="text-xs text-stone-500 block">Total Value</span>
              <span className="font-serif text-2xl font-bold text-brand-maroon">
                {trackedOrder.totalFormatted}
              </span>
            </div>
          </div>

          {/* Billed & Shipped To Card */}
          <div
            data-testid="billed-and-shipped-to-card"
            className="bg-white rounded-2xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-serif text-base font-semibold text-stone-900 flex items-center gap-2">
                <span>Billed &amp; Shipped To</span>
              </h3>
              <span className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                Verified Patron
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="space-y-1">
                <span className="text-xs text-stone-600 font-semibold uppercase tracking-wider block">
                  Customer Name
                </span>
                <span className="font-semibold text-stone-900 block text-sm">
                  {trackedOrder.customerName || trackedOrder.shippingAddress?.recipientName || trackedOrder.shippingAddress?.name || 'Valued Patron'}
                </span>
              </div>
              <div className="space-y-1">
                <span className="text-xs text-stone-600 font-semibold uppercase tracking-wider block">
                  Verified Contact Phone
                </span>
                <span className="font-mono text-stone-700 block text-sm">
                  {trackedOrder.customerPhone || '******'}
                </span>
              </div>
              <div className="space-y-1">
                <span className="text-xs text-stone-600 font-semibold uppercase tracking-wider block">
                  Registered Email Receipt
                </span>
                <span className="font-mono text-stone-700 block text-sm">
                  {trackedOrder.customerEmail || 'Contact on WhatsApp'}
                </span>
              </div>
            </div>
          </div>

          {/* 5-Stage Visual Order & Shipment Timeline */}
          <div className="bg-white rounded-2xl border border-stone-200 p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-stone-100 pb-3">
              <h3 className="font-serif text-lg font-medium text-stone-900 flex items-center gap-2">
                <TruckIcon className="w-5 h-5 text-brand-maroon" />
                <span>5-Stage Order &amp; Delivery Progress</span>
              </h3>
              <span className="text-xs font-semibold text-stone-600">
                Stage {Math.max(1, trackedOrder.currentStage)} of 5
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
                      {isCurrent && (
                        <span className="text-[10px] font-semibold text-brand-maroon bg-white px-1.5 py-0.5 rounded border border-brand-sand">
                          Active
                        </span>
                      )}
                    </div>
                    <div>
                      <span className="text-xs font-semibold text-stone-900 block">
                        {s.label}
                      </span>
                      <p className="text-xs text-stone-600 mt-0.5 leading-snug">
                        {s.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Courier Dispatch Info Card */}
            {trackedOrder.trackingNumber && (
              <div className="p-4 bg-brand-cream/50 border border-brand-sand rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold text-stone-900 block">
                    Courier Partner: {trackedOrder.courierName || 'BlueDart Express'}
                  </span>
                  <span className="text-xs text-stone-600">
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
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-stone-900 text-white text-xs font-semibold rounded-lg hover:bg-stone-800 transition-colors shadow-sm self-start sm:self-auto"
                  >
                    <span>Track on BlueDart</span>
                    <ArrowRightIcon className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Multi-Channel Automated Confirmation Strip */}
          <div className="bg-white rounded-2xl border border-stone-200 p-6 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-stone-100 pb-3">
              <span className="font-serif text-base font-medium text-stone-900">
                Multi-Channel Dispatch Notification Status
              </span>
              <a
                href={buildWhatsAppLink(
                  `Hello NAVA Atelier, I am requesting the verified digital receipt for Order ${trackedOrder.orderNumber}`
                )}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="save-receipt-whatsapp-btn"
                className="inline-flex items-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-lg font-medium transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 text-emerald-600" />
                <span>Save Receipt on WhatsApp</span>
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { channel: 'SMS', icon: '📱', desc: 'Order SMS alerts' },
                { channel: 'WHATSAPP', icon: '💬', desc: 'WhatsApp order & sizing updates' },
                { channel: 'EMAIL', icon: '✉️', desc: 'Email confirmation & receipt' },
              ].map((c) => {
                const log = (trackedOrder.notifications || []).find((n) => n.channel === c.channel);
                const isSent = Boolean(log);

                return (
                  <div
                    key={c.channel}
                    className="p-3 rounded-xl border border-stone-200 bg-stone-50 flex items-center justify-between"
                  >
                    <div className="flex items-center gap-2.5">
                      <span className="text-lg">{c.icon}</span>
                      <div>
                        <span className="text-xs font-semibold text-stone-800 block">
                          {c.channel} Notification
                        </span>
                        <span className="text-xs text-stone-600">{c.desc}</span>
                      </div>
                    </div>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                        isSent
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-200 text-stone-700'
                      }`}
                    >
                      {isSent ? 'Sent' : 'Queued'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Item Breakdown & Destination */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-stone-200 p-6 shadow-sm space-y-3">
              <h4 className="font-serif text-sm font-semibold text-stone-900 border-b border-stone-100 pb-2">
                Jewellery Items ({(trackedOrder.items || []).length})
              </h4>
              <div className="divide-y divide-stone-100 text-xs">
                {(trackedOrder.items || []).map((item: any, idx: number) => {
                  const unitPrice = item.unitPricePaise || item.pricePaise || 0;
                  const qty = item.quantity || 1;
                  return (
                    <div key={idx} className="py-2.5 first:pt-0 last:pb-0 flex justify-between">
                      <div>
                        <span className="font-medium text-stone-900 block">{item.title}</span>
                        <span className="text-[10px] text-stone-500 font-mono">
                          Qty: {qty} &bull; SKU: {item.sku}
                        </span>
                      </div>
                      <span className="font-semibold text-stone-900">
                        ₹{((unitPrice * qty) / 100).toFixed(0)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-stone-200 p-6 shadow-sm space-y-3">
              <h4 className="font-serif text-sm font-semibold text-stone-900 border-b border-stone-100 pb-2">
                Verified Shipping Destination
              </h4>
              <div className="text-xs text-stone-700 space-y-1">
                <span className="font-semibold text-stone-900 block">
                  {trackedOrder.shippingAddress?.recipientName || trackedOrder.shippingAddress?.name || 'Customer'}
                </span>
                <span>
                  {trackedOrder.shippingAddress?.city}, {trackedOrder.shippingAddress?.stateName || trackedOrder.shippingAddress?.state} — {trackedOrder.shippingAddress?.postalCode}
                </span>
                <span className="text-stone-500 block pt-1">
                  Dispatched via insured transit partner from Bengaluru Workshop.
                </span>
              </div>
              <div className="pt-2">
                <Link
                  href={`/orders/${trackedOrder.orderNumber}`}
                  prefetch={true}
                  className="inline-flex items-center gap-1.5 text-xs text-brand-maroon hover:underline font-semibold"
                >
                  <span>Open Full Order Invoice &amp; Receipt</span>
                  <ArrowRightIcon className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
