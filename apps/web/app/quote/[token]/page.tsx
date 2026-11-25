'use client';

import React, { useState, useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { lookupLocalIndianPincode } from '@/lib/pincode-lookup';
import { isValidGstin } from '@/lib/bulk-pricing';
import { formatIndianDate } from '@/lib/format-utils';
import { CheckIcon, ShieldCheckIcon, AlertCircleIcon } from '@/components/icons';

interface QuoteItemDto {
  id: string;
  title: string;
  size?: string | null;
  quantity: number;
  unitPricePaise: number;
  totalPaise: number;
}

interface QuoteDto {
  quoteNumber: string;
  accessToken: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  companyName?: string | null;
  gstin?: string | null;
  city?: string | null;
  status: string;
  notes?: string | null;
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  totalPaise: number;
  validUntil: string;
  items: QuoteItemDto[];
}

interface QuotePaymentOptions {
  upiEnabled: boolean;
  codEnabled: boolean;
  codMaxPaise: number;
  bankTransferEnabled: boolean;
  bankTransferThresholdPaise: number;
  bankTransferDetails: {
    accountName: string;
    bankName: string;
    accountNumber: string;
    ifsc: string;
  } | null;
}

export default function QuoteAcceptancePage() {
  const params = useParams();
  const router = useRouter();
  const token = String(params?.token || '');

  const [quote, setQuote] = useState<QuoteDto | null>(null);
  const [paymentOptions, setPaymentOptions] = useState<QuotePaymentOptions | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [city, setCity] = useState('');
  const [stateCode, setStateCode] = useState('29');
  const [stateName, setStateName] = useState('Karnataka');
  const [companyName, setCompanyName] = useState('');
  const [gstin, setGstin] = useState('');
  const [giftWrap, setGiftWrap] = useState(false);
  const [giftMessage, setGiftMessage] = useState('');
  const [hidePriceOnPackingSlip, setHidePriceOnPackingSlip] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'UPI_MERCHANT_QR' | 'COD' | 'NET_BANKING_DIRECT'>('UPI_MERCHANT_QR');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetch(`/api/quotes/${encodeURIComponent(token)}`, { cache: 'no-store' })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Quotation not found.');
        setQuote(data.quote);
        setPaymentOptions(data.paymentOptions);
        setName(data.quote.customerName || '');
        setPhone(data.quote.customerPhone || '');
        setEmail(data.quote.customerEmail || '');
        setCity(data.quote.city || '');
        setCompanyName(data.quote.companyName || '');
        setGstin(data.quote.gstin || '');
        if (data.paymentOptions?.bankTransferEnabled) {
          setPaymentMethod('NET_BANKING_DIRECT');
        } else if (!data.paymentOptions?.upiEnabled && data.paymentOptions?.codEnabled) {
          setPaymentMethod('COD');
        }
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load quotation.');
      })
      .finally(() => setLoading(false));
  }, [token]);

  const handlePostalChange = (val: string) => {
    const clean = val.replace(/\D/g, '').slice(0, 6);
    setPostalCode(clean);
    if (clean.length === 6) {
      const hit = lookupLocalIndianPincode(clean);
      if (hit) {
        setCity(hit.city);
        setStateCode(hit.stateCode);
        setStateName(hit.stateName);
      }
    }
  };

  const formatRupees = (paise: number) =>
    `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    if (!addressLine1.trim() || addressLine1.trim().length < 5) {
      setSubmitError('Please enter a complete delivery street address.');
      return;
    }
    if (!/^\d{6}$/.test(postalCode.trim())) {
      setSubmitError('Please enter a valid 6-digit Indian PIN code.');
      return;
    }
    if (gstin.trim() && !isValidGstin(gstin)) {
      setSubmitError('Please enter a valid 15-character GSTIN or leave blank.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/quotes/${encodeURIComponent(token)}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          paymentMethod,
          giftWrap,
          giftMessage: giftMessage.trim() || undefined,
          hidePriceOnPackingSlip,
          companyName: companyName.trim() || undefined,
          gstin: gstin.trim().toUpperCase() || undefined,
          shippingAddress: {
            name: name.trim(),
            phone: phone.trim(),
            email: email.trim() || undefined,
            addressLine1: addressLine1.trim(),
            city: city.trim() || 'Bengaluru',
            stateCode,
            stateName,
            postalCode: postalCode.trim(),
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not accept quotation.');
      }
      router.push(data.redirectUrl || `/orders/${encodeURIComponent(data.order.orderNumber)}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to process quote acceptance.');
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-8 text-xs text-stone-600">
        Loading bespoke quotation...
      </div>
    );
  }

  if (error || !quote) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-4">
        <AlertCircleIcon className="w-10 h-10 text-amber-700 mx-auto" />
        <h1 className="font-serif text-2xl text-stone-900">Quotation Unavailable</h1>
        <p className="text-xs text-stone-600">{error || 'This quotation link is invalid or expired.'}</p>
        <Link href="/corporate-gifting" className="inline-block px-5 py-2.5 bg-brand-maroon text-white rounded-xl text-xs font-semibold">
          Request a New Quote
        </Link>
      </div>
    );
  }

  return (
    <div className="bg-brand-ivory min-h-screen py-10 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-brand-sand p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-brand-sand pb-4">
            <div>
              <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block">
                NAVA Bengaluru Atelier Quotation
              </span>
              <h1 className="font-serif text-2xl sm:text-3xl text-stone-900 mt-1" data-testid="quote-number-heading">
                Quotation #{quote.quoteNumber}
              </h1>
              <p className="text-xs text-stone-600 mt-1">
                Valid until {formatIndianDate(quote.validUntil)} &bull; Status: <strong>{quote.status}</strong>
              </p>
            </div>
            {quote.companyName && (
              <div className="text-right text-xs text-stone-700 bg-brand-cream/60 px-3 py-2 rounded-lg border border-brand-sand">
                <span className="font-semibold block">{quote.companyName}</span>
                {quote.gstin && <span className="font-mono text-[11px]">GSTIN: {quote.gstin}</span>}
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-stone-200 text-stone-600 uppercase">
                  <th className="py-2 pr-3">Item</th>
                  <th className="py-2 px-2 text-center">Qty</th>
                  <th className="py-2 px-2 text-right">Unit</th>
                  <th className="py-2 pl-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {quote.items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 pr-3 font-medium text-stone-900">
                      {item.title}
                      {item.size && <span className="text-stone-500 block text-[11px]">Size: {item.size}</span>}
                    </td>
                    <td className="py-3 px-2 text-center font-mono">{item.quantity}</td>
                    <td className="py-3 px-2 text-right font-mono">{formatRupees(item.unitPricePaise)}</td>
                    <td className="py-3 pl-2 text-right font-mono font-semibold">{formatRupees(item.totalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {quote.notes && (
            <div className="p-3.5 bg-brand-cream/50 border border-brand-sand rounded-xl text-xs text-stone-700">
              <strong className="text-stone-900">Atelier Notes:</strong> {quote.notes}
            </div>
          )}

          <div className="border-t border-brand-sand pt-4 space-y-1.5 text-xs">
            <div className="flex justify-between text-stone-600">
              <span>Subtotal</span>
              <span className="font-mono">{formatRupees(quote.subtotalPaise)}</span>
            </div>
            {quote.discountPaise > 0 && (
              <div className="flex justify-between text-emerald-800 font-medium">
                <span>Volume / Gifting Privilege</span>
                <span className="font-mono">&minus; {formatRupees(quote.discountPaise)}</span>
              </div>
            )}
            <div className="flex justify-between text-stone-600">
              <span>Packaging &amp; Insured Courier</span>
              <span className="font-mono">{quote.shippingPaise === 0 ? 'Complimentary' : formatRupees(quote.shippingPaise)}</span>
            </div>
            <div className="flex justify-between font-serif text-lg font-semibold text-stone-900 pt-2 border-t border-stone-200">
              <span>Quote Total</span>
              <span className="text-brand-maroon font-mono">{formatRupees(quote.totalPaise)}</span>
            </div>
          </div>
        </div>

        {/* Confirm & Pay Form */}
        <form onSubmit={handleAccept} className="lg:col-span-5 bg-white rounded-2xl border border-brand-sand p-6 space-y-4">
          <h2 className="font-serif text-xl text-stone-900 flex items-center gap-2">
            <ShieldCheckIcon className="w-5 h-5 text-brand-maroon" />
            <span>Accept Quote &amp; Confirm Dispatch</span>
          </h2>

          {submitError && (
            <div className="p-3 bg-red-50 border border-red-200 text-red-900 rounded-xl text-xs">
              {submitError}
            </div>
          )}

          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-semibold text-stone-700 mb-1">Recipient Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 border border-stone-300 rounded-xl text-base sm:text-xs"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-700 mb-1">Phone / WhatsApp *</label>
              <input
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 border border-stone-300 rounded-xl text-base sm:text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-stone-700 mb-1">PIN Code *</label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  value={postalCode}
                  onChange={(e) => handlePostalChange(e.target.value)}
                  placeholder="560038"
                  className="w-full min-h-[44px] px-3 py-2 border border-stone-300 rounded-xl text-base sm:text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-stone-700 mb-1">City *</label>
                <input
                  type="text"
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-stone-300 rounded-xl text-base sm:text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block font-semibold text-stone-700 mb-1">Delivery Address *</label>
              <input
                type="text"
                required
                value={addressLine1}
                onChange={(e) => setAddressLine1(e.target.value)}
                placeholder="Office floor / residence / venue address"
                className="w-full min-h-[44px] px-3 py-2 border border-stone-300 rounded-xl text-base sm:text-xs"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-stone-700 mb-1">Company (Optional)</label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-stone-300 rounded-xl text-base sm:text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-stone-700 mb-1">GSTIN (Optional)</label>
                <input
                  type="text"
                  maxLength={15}
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="29ABCDE1234F1Z5"
                  className="w-full min-h-[44px] px-3 py-2 font-mono border border-stone-300 rounded-xl text-base sm:text-xs"
                />
              </div>
            </div>

            {/* Gift Packaging Toggles */}
            <div className="p-3 bg-brand-cream/40 border border-brand-sand rounded-xl space-y-2">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={giftWrap}
                  onChange={(e) => setGiftWrap(e.target.checked)}
                  className="h-4 w-4 text-brand-maroon rounded"
                />
                <span className="font-medium text-stone-800">Add cushioned gift wrap &amp; ribbon</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hidePriceOnPackingSlip}
                  onChange={(e) => setHidePriceOnPackingSlip(e.target.checked)}
                  className="h-4 w-4 text-brand-maroon rounded"
                />
                <span className="font-medium text-stone-800">Hide item prices on packing slip</span>
              </label>
              <input
                type="text"
                maxLength={250}
                value={giftMessage}
                onChange={(e) => setGiftMessage(e.target.value)}
                placeholder="Optional gift card message"
                className="w-full min-h-[40px] px-3 py-1.5 border border-stone-300 rounded-lg text-xs"
              />
            </div>

            {/* Payment Method */}
            <div className="space-y-2 pt-1">
              <span className="font-semibold text-stone-800 block uppercase tracking-wider">Payment Option *</span>
              {paymentOptions?.bankTransferEnabled && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 hover:border-brand-maroon cursor-pointer">
                  <input
                    type="radio"
                    name="quotePaymentMethod"
                    checked={paymentMethod === 'NET_BANKING_DIRECT'}
                    onChange={() => setPaymentMethod('NET_BANKING_DIRECT')}
                    className="mt-0.5"
                  />
                  <div>
                    <span className="font-semibold text-stone-900 block">
                      NEFT / RTGS / IMPS Direct Bank Transfer
                    </span>
                    <span className="text-stone-600 block">
                      Recommended for bulk quotes ≥ ₹{((paymentOptions.bankTransferThresholdPaise || 2500000) / 100).toLocaleString('en-IN')}. Verified manually by our studio team.
                    </span>
                  </div>
                </label>
              )}
              {paymentOptions?.upiEnabled && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 hover:border-brand-maroon cursor-pointer">
                  <input
                    type="radio"
                    name="quotePaymentMethod"
                    checked={paymentMethod === 'UPI_MERCHANT_QR'}
                    onChange={() => setPaymentMethod('UPI_MERCHANT_QR')}
                    className="mt-0.5"
                  />
                  <div>
                    <span className="font-semibold text-stone-900 block">Direct Studio UPI</span>
                    <span className="text-stone-600 block">Dynamic QR &amp; UPI app deep links.</span>
                  </div>
                </label>
              )}
              {paymentOptions?.codEnabled && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl border border-stone-200 hover:border-brand-maroon cursor-pointer">
                  <input
                    type="radio"
                    name="quotePaymentMethod"
                    checked={paymentMethod === 'COD'}
                    onChange={() => setPaymentMethod('COD')}
                    className="mt-0.5"
                  />
                  <div>
                    <span className="font-semibold text-stone-900 block">Cash on Delivery</span>
                    <span className="text-stone-600 block">Available up to ₹{((paymentOptions.codMaxPaise || 500000) / 100).toLocaleString('en-IN')}.</span>
                  </div>
                </label>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || quote.status === 'EXPIRED'}
            data-testid="accept-quote-submit-btn"
            className="w-full min-h-[48px] px-6 py-3 bg-brand-maroon hover:bg-brand-deepMaroon disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider rounded-xl flex items-center justify-center gap-2"
          >
            <CheckIcon className="w-4 h-4" />
            <span>{submitting ? 'Confirming Quote Order...' : 'Accept Quote & Proceed to Payment'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
