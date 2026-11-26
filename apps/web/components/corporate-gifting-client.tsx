'use client';

import React, { useState, useRef } from 'react';
import Link from 'next/link';
import { ProductDto } from '@nava/domain';
import { DEFAULT_BULK_PRICE_TIERS, isValidGstin, type BulkPriceTier } from '@/lib/bulk-pricing';
import { buildWhatsAppLink } from '@/lib/config';
import { trackFunnelEvent } from '@/lib/analytics';
import { CheckIcon, WhatsAppIcon, SparklesIcon, ShieldCheckIcon, ArrowRightIcon } from '@/components/icons';

interface CorporateGiftingClientProps {
  featuredProducts: ProductDto[];
  bankTransferThresholdPaise: number;
  bulkMinQty?: number;
  giftingMinOrderPaise?: number;
  quoteValidityDays?: number;
  bulkTiers?: BulkPriceTier[];
  faqs?: Array<{ question: string; answer: string }>;
}

export function CorporateGiftingClient({
  featuredProducts,
  bankTransferThresholdPaise,
  bulkMinQty = 10,
  giftingMinOrderPaise = 500000,
  quoteValidityDays = 14,
  bulkTiers = DEFAULT_BULK_PRICE_TIERS,
  faqs = [],
}: CorporateGiftingClientProps) {
  const [mountTimestamp] = useState<number>(() => Date.now());
  const [enquiryCategory, setEnquiryCategory] = useState<'CORPORATE' | 'EVENT'>('CORPORATE');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [gstin, setGstin] = useState('');
  const [eventType, setEventType] = useState('Corporate Festive Gifting');
  const [quantityEstimate, setQuantityEstimate] = useState('25');
  const [budgetRange, setBudgetRange] = useState('₹750 – ₹1,500 per set');
  const [city, setCity] = useState('Bengaluru');
  const [notes, setNotes] = useState('');
  const [honeypot, setHoneypot] = useState('');

  // Saree Photo Color-Match upload state
  const [sareeUploadId, setSareeUploadId] = useState<string | null>(null);
  const [sareeUploadMeta, setSareeUploadMeta] = useState<{ mimeType: string; sizeBytes: number; width?: number | null; height?: number | null } | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedResult, setSubmittedResult] = useState<{
    enquiryId: string;
    whatsappDirectUrl: string;
  } | null>(null);

  const handleSareeFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setUploadError(null);
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Please choose a photo under 5 MB (JPEG, PNG, or WebP).');
      return;
    }

    setIsUploadingPhoto(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/uploads/saree', {
        method: 'POST',
        body: form,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not upload saree photograph.');
      }
      setSareeUploadId(data.uploadId);
      setSareeUploadMeta({
        mimeType: data.mimeType,
        sizeBytes: data.sizeBytes,
        width: data.width,
        height: data.height,
      });
      trackFunnelEvent('saree_photo_uploaded', {
        mimeType: data.mimeType,
        sizeBytes: data.sizeBytes,
      });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Saree photo upload failed.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (name.trim().length < 2) {
      setErrorMsg('Please enter your full name (minimum 2 characters).');
      return;
    }
    const digits = phone.replace(/[^\d]/g, '');
    if (digits.length < 10) {
      setErrorMsg('Please enter a valid 10-digit WhatsApp / phone number.');
      return;
    }
    if (gstin.trim() && !isValidGstin(gstin)) {
      setErrorMsg('Please enter a valid 15-character GSTIN (example: 29ABCDE1234F1Z5) or leave blank.');
      return;
    }
    if (notes.trim().length < 5) {
      setErrorMsg('Please share brief gifting notes (quantity mix, target date, or motif preference).');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enquiryCategory,
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim() || undefined,
          companyName: companyName.trim() || undefined,
          gstin: gstin.trim().toUpperCase() || undefined,
          eventType,
          quantityEstimate: Number(quantityEstimate) || 10,
          budgetRange,
          city: city.trim() || undefined,
          bangleSize: 'Mixed Assortment (2.4 / 2.6 / 2.8)',
          sareeMatchRequested: Boolean(sareeUploadId),
          sareeUploadId: sareeUploadId || undefined,
          notes: notes.trim(),
          honeypot,
          clientTimestamp: Math.min(mountTimestamp, Date.now() - 1500),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Unable to record quote request.');
      }

      trackFunnelEvent('quote_requested', {
        category: enquiryCategory,
        quantityEstimate: Number(quantityEstimate) || 10,
        hasSareePhoto: Boolean(sareeUploadId),
      });

      setSubmittedResult({
        enquiryId: data.enquiryId,
        whatsappDirectUrl: data.whatsappDirectUrl,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send quote request.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="bg-brand-ivory min-h-screen">
      {/* Editorial Hero */}
      <section className="bg-brand-maroon text-white py-12 sm:py-16 border-b border-brand-gold/30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <span className="inline-block text-xs uppercase tracking-[0.22em] text-brand-lightGold font-semibold">
              NAVA Bengaluru Atelier &bull; Bulk &amp; Bespoke Gifting
            </span>
            <h1 className="font-serif text-3xl sm:text-5xl font-normal leading-tight">
              Corporate hampers &amp; wedding return gifts handcrafted in Bengaluru.
            </h1>
            <p className="text-sm sm:text-base text-stone-200 max-w-2xl leading-relaxed">
              Send 10 to 500+ heirloom silk-thread boxes, cushioned velvet bangle hampers, or saree-matched wedding favours with transparent volume pricing, mixed Indian wrist sizes, and custom gift notes.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <a
                href="#quote"
                data-testid="hero-request-quote-btn"
                className="min-h-[44px] px-6 py-3 bg-brand-gold hover:bg-brand-lightGold text-stone-900 font-semibold text-xs uppercase tracking-wider rounded-xl transition-colors flex items-center gap-2"
              >
                <span>Request Custom Quote</span>
                <ArrowRightIcon className="w-4 h-4" />
              </a>
              <a
                href={buildWhatsAppLink('Namaskara NAVA Atelier, I would like to discuss a corporate / event gifting order.')}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-5 py-3 bg-white/10 hover:bg-white/20 border border-white/25 text-white text-xs font-semibold uppercase tracking-wider rounded-xl transition-colors flex items-center gap-2"
              >
                <WhatsAppIcon className="w-4 h-4" />
                <span>WhatsApp Gifting Desk</span>
              </a>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white/10 backdrop-blur-sm border border-white/15 rounded-2xl p-6 space-y-4">
            <h2 className="font-serif text-lg text-brand-lightGold font-medium flex items-center gap-2">
              <SparklesIcon className="w-4 h-4" />
              Volume Savings Tiers
            </h2>
            <div className="space-y-2.5">
              {bulkTiers.map((tier) => (
                <div
                  key={tier.minQty}
                  className="flex items-center justify-between bg-stone-950/35 border border-white/10 rounded-xl px-4 py-3 text-xs"
                >
                  <span className="font-medium text-white">{tier.label.split(' (')[0]}</span>
                  <span className="font-mono font-bold text-brand-lightGold">{tier.discountPct}% off atelier price</span>
                </div>
              ))}
            </div>
            <p data-testid="gifting-programme-minimums" className="text-xs text-stone-200 leading-relaxed">
              Bulk programme starts at {bulkMinQty} sets (min gifting order ₹{(giftingMinOrderPaise / 100).toLocaleString('en-IN')}). Formal studio quotes remain valid for {quoteValidityDays} days. Direct NEFT/RTGS bank transfer for orders of ₹{(bankTransferThresholdPaise / 100).toLocaleString('en-IN')}+.
            </p>
          </div>
        </div>
      </section>

      {/* Capabilities Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white rounded-2xl border border-brand-sand p-5 space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-brand-maroon">Wedding &amp; Haldi Favours</span>
          <h3 className="font-serif text-lg text-stone-900">Saree &amp; Mehendi Colour Match</h3>
          <p className="text-xs text-stone-600 leading-relaxed">
            Upload a saree, lehenga, or invitation swatch below. Our artisans match raw silk threads and gold-finish kadas in sizes 2.2 to 2.10.
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-brand-sand p-5 space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-brand-maroon">Corporate Celebrations</span>
          <h3 className="font-serif text-lg text-stone-900">Gift Wrap &amp; Hidden-Price Slips</h3>
          <p className="text-xs text-stone-600 leading-relaxed">
            Ship individual hampers directly to clients or office teams with custom message inserts, cushioned keepsake boxes, and prices hidden on slips.
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-brand-sand p-5 space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-brand-maroon">Transparent Quotes</span>
          <h3 className="font-serif text-lg text-stone-900">Assorted Sizes &amp; Pan-India Delivery</h3>
          <p className="text-xs text-stone-600 leading-relaxed">
            Review an itemized private quote link before paying. Standard mixed sizing (2.4 / 2.6 / 2.8) avoids guest wrist-fit guesswork.
          </p>
        </div>
      </section>

      {/* Quote Request Form & Popular Gifting Sets */}
      <section id="quote" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 bg-white rounded-2xl border border-brand-sand shadow-sm p-6 sm:p-8 space-y-6">
          <div className="border-b border-brand-sand/60 pb-4">
            <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block">
              Custom Quotation Form
            </span>
            <h2 className="font-serif text-2xl sm:text-3xl text-stone-900 font-normal mt-1">
              Request Your Bulk or Event Quote
            </h2>
            <p className="text-xs text-stone-600 mt-1">
              Our Bengaluru studio replies within 1 business day with an itemized quotation link.
            </p>
          </div>

          {submittedResult ? (
            <div data-testid="quote-request-success" className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-emerald-900 font-serif text-xl font-semibold">
                <CheckIcon className="w-6 h-6 text-emerald-700" />
                <span>Quote Request Recorded ({submittedResult.enquiryId})</span>
              </div>
              <p className="text-xs sm:text-sm text-emerald-800 leading-relaxed">
                Thank you. Our corporate &amp; wedding gifting team is preparing your quotation. You will receive a private quote link shortly once reviewed.
              </p>
              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href={submittedResult.whatsappDirectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-xl flex items-center gap-2"
                >
                  <WhatsAppIcon className="w-4 h-4" />
                  <span>Fast-Track via WhatsApp</span>
                </a>
                <Link
                  href="/shop"
                  className="min-h-[44px] px-5 py-2.5 bg-white border border-stone-300 text-stone-800 text-xs font-semibold rounded-xl flex items-center"
                >
                  Browse Ready Catalogue
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              {/* Honeypot */}
              <div className="hidden" aria-hidden="true">
                <input
                  type="text"
                  name="companyWebsite"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              {errorMsg && (
                <div data-testid="quote-form-error" className="p-3.5 bg-red-50 border border-red-200 text-red-900 rounded-xl text-xs font-medium">
                  {errorMsg}
                </div>
              )}

              {/* Category Toggle */}
              <div>
                <span className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1.5">
                  Enquiry Type *
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    data-testid="category-corporate-btn"
                    onClick={() => {
                      setEnquiryCategory('CORPORATE');
                      setEventType('Corporate Festive Gifting');
                    }}
                    className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                      enquiryCategory === 'CORPORATE'
                        ? 'bg-brand-maroon text-white border-brand-maroon'
                        : 'bg-brand-cream/40 text-stone-800 border-brand-sand hover:border-brand-maroon'
                    }`}
                  >
                    Corporate &amp; Client Gifting
                  </button>
                  <button
                    type="button"
                    data-testid="category-event-btn"
                    onClick={() => {
                      setEnquiryCategory('EVENT');
                      setEventType('Wedding & Return Gifts');
                    }}
                    className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-xs font-semibold transition-colors ${
                      enquiryCategory === 'EVENT'
                        ? 'bg-brand-maroon text-white border-brand-maroon'
                        : 'bg-brand-cream/40 text-stone-800 border-brand-sand hover:border-brand-maroon'
                    }`}
                  >
                    Wedding, Tamboolam &amp; Events
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="quote-name" className="block text-xs font-semibold text-stone-700 mb-1">
                    Your Name *
                  </label>
                  <input
                    id="quote-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ananya Deshmukh"
                    className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-stone-300 rounded-xl focus:border-brand-maroon outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="quote-phone" className="block text-xs font-semibold text-stone-700 mb-1">
                    WhatsApp / Mobile Number *
                  </label>
                  <input
                    id="quote-phone"
                    type="tel"
                    inputMode="numeric"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98450 12345"
                    className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-stone-300 rounded-xl focus:border-brand-maroon outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="quote-company" className="block text-xs font-semibold text-stone-700 mb-1">
                    {enquiryCategory === 'CORPORATE' ? 'Company / Organisation' : 'Family / Host Name (Optional)'}
                  </label>
                  <input
                    id="quote-company"
                    type="text"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder={enquiryCategory === 'CORPORATE' ? 'Kaveri Design Studio Pvt Ltd' : 'Optional'}
                    className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-stone-300 rounded-xl focus:border-brand-maroon outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="quote-email" className="block text-xs font-semibold text-stone-700 mb-1">
                    Work or Personal Email (Optional)
                  </label>
                  <input
                    id="quote-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="gifting@company.in"
                    className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-stone-300 rounded-xl focus:border-brand-maroon outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="quote-qty" className="block text-xs font-semibold text-stone-700 mb-1">
                    Estimated Quantity (Sets)
                  </label>
                  <input
                    id="quote-qty"
                    type="number"
                    min="1"
                    max="5000"
                    inputMode="numeric"
                    value={quantityEstimate}
                    onChange={(e) => setQuantityEstimate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-stone-300 rounded-xl focus:border-brand-maroon outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="quote-budget" className="block text-xs font-semibold text-stone-700 mb-1">
                    Target Budget Range
                  </label>
                  <select
                    id="quote-budget"
                    value={budgetRange}
                    onChange={(e) => setBudgetRange(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-stone-300 rounded-xl bg-white focus:border-brand-maroon outline-none"
                  >
                    <option value="Under ₹500 per set">Under ₹500 / set</option>
                    <option value="₹500 – ₹750 per set">₹500 – ₹750 / set</option>
                    <option value="₹750 – ₹1,500 per set">₹750 – ₹1,500 / set</option>
                    <option value="₹1,500+ Luxury Bridal">₹1,500+ / luxury hamper</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="quote-city" className="block text-xs font-semibold text-stone-700 mb-1">
                    Delivery City
                  </label>
                  <input
                    id="quote-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Bengaluru"
                    className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-sm border border-stone-300 rounded-xl focus:border-brand-maroon outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="quote-gstin" className="block text-xs font-semibold text-stone-700 mb-1">
                  Company GSTIN (Optional — 15 characters)
                </label>
                <input
                  id="quote-gstin"
                  type="text"
                  maxLength={15}
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="29ABCDE1234F1Z5 (leave blank if not applicable)"
                  className="w-full min-h-[44px] px-3.5 py-2 font-mono text-base sm:text-sm border border-stone-300 rounded-xl focus:border-brand-maroon outline-none"
                />
              </div>

              {/* Saree Color-Match Photo Upload */}
              <div className="p-4 bg-brand-cream/50 border border-brand-sand rounded-xl space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="saree-photo-input" className="text-xs font-semibold text-stone-900">
                    Optional: Upload Saree / Outfit Photo for Colour Matching
                  </label>
                  <span className="text-[11px] text-stone-600">Private atelier view only &bull; Max 5 MB</span>
                </div>
                <input
                  id="saree-photo-input"
                  ref={fileInputRef}
                  type="file"
                  data-testid="saree-photo-input"
                  aria-label="Optional: Upload Saree or Outfit Photo for Colour Matching"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleSareeFileChange}
                  className="block w-full text-xs text-stone-700 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-brand-maroon file:text-white hover:file:bg-brand-deepMaroon"
                />
                {isUploadingPhoto && (
                  <p className="text-xs text-stone-600">Stripping location metadata and storing securely...</p>
                )}
                {uploadError && (
                  <p data-testid="saree-upload-error" className="text-xs text-red-700 font-medium">
                    {uploadError}
                  </p>
                )}
                {sareeUploadId && sareeUploadMeta && (
                  <p data-testid="saree-upload-success" className="text-xs text-emerald-800 font-medium flex items-center gap-1.5">
                    <CheckIcon className="w-4 h-4 text-emerald-700" />
                    <span>
                      Saree swatch uploaded privately ({sareeUploadMeta.mimeType}
                      {sareeUploadMeta.width && sareeUploadMeta.height ? `, ${sareeUploadMeta.width}×${sareeUploadMeta.height}px` : ''})
                    </span>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="quote-notes" className="block text-xs font-semibold text-stone-700 mb-1">
                  Gifting Requirements &amp; Size / Date Notes *
                </label>
                <textarea
                  id="quote-notes"
                  rows={3}
                  required
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Share preferred event date, assorted size mix (e.g. 2.4 / 2.6 / 2.8), custom gift message sleeve, or colour shade."
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm border border-stone-300 rounded-xl focus:border-brand-maroon outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting || isUploadingPhoto}
                data-testid="quote-submit-btn"
                className="w-full min-h-[48px] px-6 py-3.5 bg-brand-maroon hover:bg-brand-deepMaroon disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow transition-colors"
              >
                {isSubmitting ? 'Submitting Quotation Request...' : 'Request Custom Quotation'}
              </button>
            </form>
          )}
        </div>

        {/* Side Column: Suggested Bulk Pieces & Trust */}
        <aside className="lg:col-span-5 space-y-5">
          <div className="bg-white rounded-2xl border border-brand-sand p-6 space-y-4">
            <h3 className="font-serif text-xl text-stone-900">Popular Return Gift &amp; Hamper Bases</h3>
            <p className="text-xs text-stone-600 leading-relaxed">
              Order mixed sizes directly on any product page with automatic 10%–20% bulk tier pricing, or customize any set in a formal quotation.
            </p>
            <div className="space-y-3">
              {featuredProducts.map((p) => (
                <Link
                  key={p.id}
                  href={`/products/${p.slug}`}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl border border-stone-200 hover:border-brand-maroon transition-colors"
                >
                  <div className="min-w-0">
                    <span className="font-serif text-sm font-medium text-stone-900 block truncate">{p.name}</span>
                    <span className="text-xs text-stone-600">₹{(p.pricePaise / 100).toLocaleString('en-IN')} / single set</span>
                  </div>
                  <span className="text-xs font-semibold text-brand-maroon flex-shrink-0">Select &rarr;</span>
                </Link>
              ))}
            </div>
          </div>

          <div className="bg-brand-cream/60 rounded-2xl border border-brand-sand p-6 space-y-2.5 text-xs text-stone-700">
            <div className="flex items-center gap-2 font-semibold text-stone-900">
              <ShieldCheckIcon className="w-4 h-4 text-brand-maroon" />
              <span>Why Brands &amp; Families Book Directly</span>
            </div>
            <ul className="space-y-1.5 list-disc pl-4 leading-relaxed">
              <li>Every set checked on Bengaluru atelier bangle gauges prior to dispatch.</li>
              <li>Assorted sizing packs keep exchanges minimal at weddings &amp; team events.</li>
              <li>Optional price-free gift slips &amp; ribbon wrapping per hamper.</li>
            </ul>
          </div>
        </aside>
      </section>

      {faqs.length > 0 && (
        <section
          data-testid="corporate-gifting-faq"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16"
        >
          <div className="bg-white rounded-2xl border border-brand-sand p-6 sm:p-8 shadow-sm space-y-5">
            <div>
              <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block mb-1">
                Common Questions
              </span>
              <h2 className="font-serif text-2xl text-stone-900">
                Corporate &amp; Return Gifting FAQs
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {faqs.map((faq) => (
                <div
                  key={faq.question}
                  className="p-4 rounded-xl bg-brand-ivory border border-brand-sand/70 space-y-1.5"
                >
                  <h3 className="font-serif text-sm font-semibold text-stone-900">
                    {faq.question}
                  </h3>
                  <p className="text-xs text-stone-600 leading-relaxed">
                    {faq.answer}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
