'use client';

import React, { useState, useEffect } from 'react';
import {
  ShieldCheckIcon,
  RefreshCwIcon,
  AlertCircleIcon,
} from '@/components/admin-icons';
import { CheckIcon } from '@/components/icons';
import { StudioSettingsDto } from '@/lib/settings-service';

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<StudioSettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Form Fields State
  const [studioName, setStudioName] = useState('');
  const [studioCity, setStudioCity] = useState('');
  const [studioState, setStudioState] = useState('');
  const [originStateCode, setOriginStateCode] = useState('');

  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [whatsappDisplay, setWhatsappDisplay] = useState('');
  const [instagramHandle, setInstagramHandle] = useState('');

  const [upiVpa, setUpiVpa] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [merchantQrUrl, setMerchantQrUrl] = useState('');
  const [isMerchantConfirmed, setIsMerchantConfirmed] = useState(false);

  const [codEnabled, setCodEnabled] = useState(false);
  const [codMaxRupees, setCodMaxRupees] = useState('');
  const [codCourierChargeRupees, setCodCourierChargeRupees] = useState('');
  const [freeShippingThresholdRupees, setFreeShippingThresholdRupees] = useState('');
  const [standardShippingFeeRupees, setStandardShippingFeeRupees] = useState('');
  const [codOtpThresholdRupees, setCodOtpThresholdRupees] = useState('2500');
  const [standardLeadTimeDays, setStandardLeadTimeDays] = useState('4');
  const [returnWindowDays, setReturnWindowDays] = useState('7');
  const [minReviewsForBadge, setMinReviewsForBadge] = useState('3');
  const [paymentWindowMinutes, setPaymentWindowMinutes] = useState('10');
  const [alreadyPaidDelaySeconds, setAlreadyPaidDelaySeconds] = useState('120');
  const [referralFriendRewardRupees, setReferralFriendRewardRupees] = useState('200');
  const [referralAdvocateRewardRupees, setReferralAdvocateRewardRupees] = useState('200');
  const [underReviewEtaText, setUnderReviewEtaText] = useState('2 to 4 business hours');
  const [gstStatus, setGstStatus] = useState<'none' | 'composition' | 'regular'>('none');
  const [paymentApproverRoles, setPaymentApproverRoles] = useState<string[]>(['SUPER_ADMIN', 'STORE_MANAGER']);
  const [analyticsConsentRequired, setAnalyticsConsentRequired] = useState(false);
  const [maxDirectQtyPerLine, setMaxDirectQtyPerLine] = useState('20');
  const [bankTransferThresholdRupees, setBankTransferThresholdRupees] = useState('25000');
  const [bankTransferAccountName, setBankTransferAccountName] = useState('NAVA CREATIONS');
  const [bankTransferBankName, setBankTransferBankName] = useState('');
  const [bankTransferAccountNumber, setBankTransferAccountNumber] = useState('');
  const [bankTransferIfsc, setBankTransferIfsc] = useState('');
  const [retainedOrderDays, setRetainedOrderDays] = useState('365');
  const [retainedSessionDays, setRetainedSessionDays] = useState('90');
  const [bulkMinQty, setBulkMinQty] = useState('10');
  const [bulkTier1DiscountPct, setBulkTier1DiscountPct] = useState('10');
  const [bulkTier2MinQty, setBulkTier2MinQty] = useState('25');
  const [bulkTier2DiscountPct, setBulkTier2DiscountPct] = useState('15');
  const [bulkTier3MinQty, setBulkTier3MinQty] = useState('50');
  const [bulkTier3DiscountPct, setBulkTier3DiscountPct] = useState('20');
  const [giftingMinOrderRupees, setGiftingMinOrderRupees] = useState('5000');
  const [quoteValidityDays, setQuoteValidityDays] = useState('14');
  const [upiLimitThresholdRupees, setUpiLimitThresholdRupees] = useState('100000');
  const [anonymizeCustomerKey, setAnonymizeCustomerKey] = useState('');
  const [anonymizeReason, setAnonymizeReason] = useState('Customer erasure request (DPDP Act 2023)');
  const [anonymizing, setAnonymizing] = useState(false);
  const [anonymizeResult, setAnonymizeResult] = useState<string | null>(null);

  const fetchSettings = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/admin/settings');
      if (res.ok) {
        const data = await res.json();
        const s: StudioSettingsDto = data.settings;
        setSettings(s);
        setStudioName(s.studioName || '');
        setStudioCity(s.studioCity || '');
        setStudioState(s.studioState || '');
        setOriginStateCode(s.originStateCode || '29');
        setWhatsappNumber(s.whatsappNumber || '');
        setWhatsappDisplay(s.whatsappDisplay || '');
        setInstagramHandle(s.instagramHandle || '');
        setUpiVpa(s.upiVpa || '');
        setMerchantName(s.merchantName || '');
        setMerchantQrUrl(s.merchantQrUrl || '');
        setIsMerchantConfirmed(Boolean(s.isMerchantConfirmed));
        setCodEnabled(Boolean(s.codEnabled));
        setCodMaxRupees((s.codMaxPaise / 100).toString());
        setCodCourierChargeRupees((s.codCourierChargePaise / 100).toString());
        setFreeShippingThresholdRupees((s.freeShippingThresholdPaise / 100).toString());
        setStandardShippingFeeRupees(((s.standardShippingFeePaise ?? 15000) / 100).toString());
        setCodOtpThresholdRupees(((s.codOtpThresholdPaise ?? 250000) / 100).toString());
        setStandardLeadTimeDays((s.standardLeadTimeDays ?? 4).toString());
        setReturnWindowDays((s.returnWindowDays ?? 7).toString());
        setMinReviewsForBadge((s.minReviewsForBadge ?? 3).toString());
        setPaymentWindowMinutes((s.paymentWindowMinutes ?? 10).toString());
        setAlreadyPaidDelaySeconds((s.alreadyPaidDelaySeconds ?? 120).toString());
        setReferralFriendRewardRupees(((s.referralFriendRewardPaise ?? 20000) / 100).toString());
        setReferralAdvocateRewardRupees(((s.referralAdvocateRewardPaise ?? 20000) / 100).toString());
        setUnderReviewEtaText(s.underReviewEtaText || '2 to 4 business hours');
        setGstStatus(s.gstStatus || 'none');
        setPaymentApproverRoles(
          Array.isArray(s.paymentApproverRoles) && s.paymentApproverRoles.length > 0
            ? s.paymentApproverRoles
            : ['SUPER_ADMIN', 'STORE_MANAGER']
        );
        setAnalyticsConsentRequired(Boolean(s.analyticsConsentRequired));
        setMaxDirectQtyPerLine((s.maxDirectQtyPerLine ?? 20).toString());
        setBankTransferThresholdRupees(((s.bankTransferThresholdPaise ?? 2500000) / 100).toString());
        setBankTransferAccountName(s.bankTransferAccountName || 'NAVA CREATIONS');
        setBankTransferBankName(s.bankTransferBankName || '');
        setBankTransferAccountNumber(s.bankTransferAccountNumber || '');
        setBankTransferIfsc(s.bankTransferIfsc || '');
        setRetainedOrderDays((s.retainedOrderDays ?? 365).toString());
        setRetainedSessionDays((s.retainedSessionDays ?? 90).toString());
        setBulkMinQty((s.bulkMinQty ?? 10).toString());
        setBulkTier1DiscountPct((s.bulkTier1DiscountPct ?? 10).toString());
        setBulkTier2MinQty((s.bulkTier2MinQty ?? 25).toString());
        setBulkTier2DiscountPct((s.bulkTier2DiscountPct ?? 15).toString());
        setBulkTier3MinQty((s.bulkTier3MinQty ?? 50).toString());
        setBulkTier3DiscountPct((s.bulkTier3DiscountPct ?? 20).toString());
        setGiftingMinOrderRupees(((s.giftingMinOrderPaise ?? 500000) / 100).toString());
        setQuoteValidityDays((s.quoteValidityDays ?? 14).toString());
        setUpiLimitThresholdRupees(((s.upiLimitThresholdPaise ?? 10000000) / 100).toString());
      } else {
        setErrorMessage('Failed to load studio settings.');
      }
    } catch (_e) {
      setErrorMessage('Network error loading studio settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setActionMessage(null);
    setSaving(true);

    try {
      const payload: Partial<StudioSettingsDto> = {
        studioName: studioName.trim(),
        studioCity: studioCity.trim(),
        studioState: studioState.trim(),
        originStateCode: originStateCode.trim(),
        whatsappNumber: whatsappNumber.trim(),
        whatsappDisplay: whatsappDisplay.trim(),
        supportPhone: whatsappDisplay.trim(),
        instagramHandle: instagramHandle.trim(),
        upiVpa: upiVpa.trim(),
        merchantName: merchantName.trim(),
        merchantQrUrl: merchantQrUrl.trim(),
        isMerchantConfirmed,
        codEnabled,
        codMaxPaise: Math.round((parseFloat(codMaxRupees) || 0) * 100),
        codCourierChargePaise: Math.round((parseFloat(codCourierChargeRupees) || 0) * 100),
        freeShippingThresholdPaise: Math.round((parseFloat(freeShippingThresholdRupees) || 0) * 100),
        standardShippingFeePaise: Math.round((parseFloat(standardShippingFeeRupees) || 0) * 100),
        codOtpThresholdPaise: Math.round((parseFloat(codOtpThresholdRupees) || 0) * 100),
        standardLeadTimeDays: parseInt(standardLeadTimeDays, 10) || 4,
        returnWindowDays: parseInt(returnWindowDays, 10) || 7,
        minReviewsForBadge: parseInt(minReviewsForBadge, 10) || 3,
        paymentWindowMinutes: parseInt(paymentWindowMinutes, 10) || 10,
        alreadyPaidDelaySeconds: Number.isFinite(parseInt(alreadyPaidDelaySeconds, 10))
          ? parseInt(alreadyPaidDelaySeconds, 10)
          : 120,
        referralFriendRewardPaise: Math.round((parseFloat(referralFriendRewardRupees) || 200) * 100),
        referralAdvocateRewardPaise: Math.round((parseFloat(referralAdvocateRewardRupees) || 200) * 100),
        underReviewEtaText: underReviewEtaText.trim() || '2 to 4 business hours',
        gstStatus,
        paymentApproverRoles,
        analyticsConsentRequired,
        maxDirectQtyPerLine: parseInt(maxDirectQtyPerLine, 10) || 20,
        bankTransferThresholdPaise: Math.round((parseFloat(bankTransferThresholdRupees) || 25000) * 100),
        bankTransferAccountName: bankTransferAccountName.trim() || 'NAVA CREATIONS',
        bankTransferBankName: bankTransferBankName.trim(),
        bankTransferAccountNumber: bankTransferAccountNumber.trim(),
        bankTransferIfsc: bankTransferIfsc.trim().toUpperCase(),
        retainedOrderDays: parseInt(retainedOrderDays, 10) || 365,
        retainedSessionDays: parseInt(retainedSessionDays, 10) || 90,
        bulkMinQty: parseInt(bulkMinQty, 10) || 10,
        bulkTier1DiscountPct: parseInt(bulkTier1DiscountPct, 10) || 10,
        bulkTier2MinQty: parseInt(bulkTier2MinQty, 10) || 25,
        bulkTier2DiscountPct: parseInt(bulkTier2DiscountPct, 10) || 15,
        bulkTier3MinQty: parseInt(bulkTier3MinQty, 10) || 50,
        bulkTier3DiscountPct: parseInt(bulkTier3DiscountPct, 10) || 20,
        giftingMinOrderPaise: Math.round((parseFloat(giftingMinOrderRupees) || 0) * 100),
        quoteValidityDays: parseInt(quoteValidityDays, 10) || 14,
        upiLimitThresholdPaise: Math.round((parseFloat(upiLimitThresholdRupees) || 100000) * 100),
      };

      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (res.ok) {
        setSettings(data.settings);
        setActionMessage('Studio configuration updated successfully.');
        setTimeout(() => setActionMessage(null), 4000);
      } else {
        setErrorMessage(data.message || data.error || 'Failed to save settings.');
      }
    } catch (_e) {
      setErrorMessage('Network error while saving settings.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 p-8 flex items-center justify-center min-h-[500px]">
        <div className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-maroon mx-auto"></div>
          <p className="mt-4 text-xs font-medium text-stone-500 uppercase tracking-widest">
            Loading Studio Configuration...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 p-6 md:p-8 max-w-6xl mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <h1 className="font-serif text-2xl font-bold text-stone-900 tracking-tight">
            Studio Settings & Policies
          </h1>
          <p className="text-xs text-stone-500 mt-1">
            Configure atelier branding, UPI payment credentials, customer communication channels, and shipping thresholds.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {settings?.updatedAt && (
            <span className="text-[11px] text-stone-400">
              Last saved: {new Date(settings.updatedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            onClick={fetchSettings}
            className="p-2 border border-stone-300 rounded hover:bg-stone-50 text-stone-600 transition-colors"
            title="Reload settings"
          >
            <RefreshCwIcon className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Action Notification */}
      {actionMessage && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs p-3 rounded-lg flex items-center gap-2 shadow-sm">
          <CheckIcon className="w-4 h-4 text-emerald-600 flex-shrink-0" />
          <span>{actionMessage}</span>
        </div>
      )}

      {/* Error Notification */}
      {errorMessage && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs p-3 rounded-lg flex items-center gap-2 shadow-sm">
          <AlertCircleIcon className="w-4 h-4 text-rose-600 flex-shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSaveSettings} className="space-y-6">
        {/* Section 1: Sovereign UPI & BharatPe Payment Gateway */}
        <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-stone-50 border-b border-stone-200 flex items-center justify-between">
            <div>
              <h2 className="font-serif text-base font-semibold text-stone-900 flex items-center gap-2">
                <ShieldCheckIcon className="w-4 h-4 text-brand-maroon" />
                Sovereign Direct UPI Gateway
              </h2>
              <p className="text-xs text-stone-500 mt-0.5">
                Zero-fee instant settlement directly into the studio&apos;s current account via NPCI UPI rails.
              </p>
            </div>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300">
              Owner Sign-off Protected
            </span>
          </div>

          <div className="p-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  UPI VPA / Virtual ID *
                </label>
                <input
                  type="text"
                  required
                  value={upiVpa}
                  onChange={(e) => setUpiVpa(e.target.value)}
                  placeholder="studio@bankupi"
                  data-testid="admin-upi-vpa-input"
                  className="w-full text-xs font-mono border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                />
                <span className="text-xs text-stone-600 mt-1 block">
                  Must match your verified merchant UPI ID. Dynamic order-locked QR codes are generated automatically per order.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Merchant Account Name *
                </label>
                <input
                  type="text"
                  required
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  placeholder="NAVA CREATIONS"
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                />
                <span className="text-[10px] text-stone-400 mt-1 block">
                  Legal recipient name that customers see in GPay/PhonePe/Paytm.
                </span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                Optional Fallback QR Reference URL (Dynamic QR Always Primary)
              </label>
              <input
                type="text"
                value={merchantQrUrl}
                onChange={(e) => setMerchantQrUrl(e.target.value)}
                placeholder="Auto-generated dynamic QR per order"
                className="w-full text-xs font-mono border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
              />
              <span className="text-xs text-stone-600 mt-1 block">
                Storefront payment pages generate dynamic amount- and order-locked QR codes directly from your Merchant UPI VPA.
              </span>
            </div>

            {/* Merchant Confirmation Toggle */}
            <div className="mt-4 p-4 rounded-lg bg-stone-50 border border-stone-200 flex items-start gap-3">
              <input
                type="checkbox"
                id="isMerchantConfirmed"
                checked={isMerchantConfirmed}
                onChange={(e) => setIsMerchantConfirmed(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-stone-300 text-brand-maroon focus:ring-brand-maroon cursor-pointer"
              />
              <div className="text-xs">
                <label htmlFor="isMerchantConfirmed" className="font-semibold text-stone-900 cursor-pointer block">
                  Live Production Merchant Account Confirmation
                </label>
                <p className="text-stone-500 mt-0.5 leading-relaxed">
                  Checking this confirms the business owner has completed ₹1 test transfers, verified transaction reflections in the studio bank statement, and authorized live customers to pay directly to this VPA.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Section 2: Studio Identity & GST Logistics */}
        <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-stone-50 border-b border-stone-200">
            <h2 className="font-serif text-base font-semibold text-stone-900">
              Atelier Identity & Dispatch Origin
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Legal studio details displayed on packing slips, invoices, and shipment manifests.
            </p>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                Studio Brand Name *
              </label>
              <input
                type="text"
                required
                value={studioName}
                onChange={(e) => setStudioName(e.target.value)}
                placeholder="NAVA CREATIONS"
                className="w-full text-xs border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                Origin City
              </label>
              <input
                type="text"
                value={studioCity}
                onChange={(e) => setStudioCity(e.target.value)}
                placeholder="Bengaluru"
                className="w-full text-xs border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                State & Code
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={studioState}
                  onChange={(e) => setStudioState(e.target.value)}
                  placeholder="Karnataka"
                  className="w-2/3 text-xs border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                />
                <input
                  type="text"
                  value={originStateCode}
                  onChange={(e) => setOriginStateCode(e.target.value)}
                  placeholder="29"
                  title="GST State Code"
                  className="w-1/3 text-xs font-mono text-center border border-stone-300 rounded px-2 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Section 3: WhatsApp Concierge & Social Channels */}
        <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-stone-50 border-b border-stone-200">
            <h2 className="font-serif text-base font-semibold text-stone-900">
              Customer Concierge & Social Channels
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Contact numbers used by the customer WhatsApp enquiry button and order confirmation messages.
            </p>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                WhatsApp Digits (with country code) *
              </label>
              <input
                type="text"
                required
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="919876543210"
                className="w-full text-xs font-mono border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
              />
              <span className="text-[10px] text-stone-400 mt-1 block">
                Digits only, e.g. 919876543210 for +91 98765 43210.
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                WhatsApp Display Format
              </label>
              <input
                type="text"
                value={whatsappDisplay}
                onChange={(e) => setWhatsappDisplay(e.target.value)}
                placeholder="+91 98765 43210"
                className="w-full text-xs border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
              />
              <span className="text-[10px] text-stone-400 mt-1 block">
                Formatted text shown in header and footer.
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                Instagram Handle
              </label>
              <input
                type="text"
                value={instagramHandle}
                onChange={(e) => setInstagramHandle(e.target.value)}
                placeholder="@navacreations"
                className="w-full text-xs border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
              />
              <span className="text-[10px] text-stone-400 mt-1 block">
                Handle for Instagram studio profile.
              </span>
            </div>
          </div>
        </div>

        {/* Section 4: Shipping, Thresholds & Cash On Delivery */}
        <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-stone-50 border-b border-stone-200">
            <h2 className="font-serif text-base font-semibold text-stone-900">
              Shipping Rates & Cash on Delivery (COD) Rules
            </h2>
            <p className="text-xs text-stone-500 mt-0.5">
              Control free courier delivery qualification and COD risk limits.
            </p>
          </div>

          <div className="p-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Free Shipping Threshold (₹) *
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs text-stone-400">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={freeShippingThresholdRupees}
                    onChange={(e) => setFreeShippingThresholdRupees(e.target.value)}
                    placeholder="1999"
                    className="w-full text-xs pl-7 pr-3 py-2 border border-stone-300 rounded focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                </div>
                <span className="text-[10px] text-stone-400 mt-1 block">
                  Cart subtotals above this amount receive free standard shipping.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Standard Shipping Fee (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs text-stone-400">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    required
                    value={standardShippingFeeRupees}
                    onChange={(e) => setStandardShippingFeeRupees(e.target.value)}
                    placeholder="150"
                    className="w-full text-xs pl-7 pr-3 py-2 border border-stone-300 rounded focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                </div>
                <span className="text-[10px] text-stone-400 mt-1 block">
                  Flat delivery fee applied to orders below the free-shipping threshold.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  COD Courier Surcharge (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs text-stone-400">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={codCourierChargeRupees}
                    onChange={(e) => setCodCourierChargeRupees(e.target.value)}
                    placeholder="90"
                    className="w-full text-xs pl-7 pr-3 py-2 border border-stone-300 rounded focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                </div>
                <span className="text-[10px] text-stone-400 mt-1 block">
                  Handling charge added when customer selects Cash on Delivery.
                </span>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  COD Maximum Order Ceiling (₹)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs text-stone-400">₹</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={codMaxRupees}
                    onChange={(e) => setCodMaxRupees(e.target.value)}
                    placeholder="5000"
                    className="w-full text-xs pl-7 pr-3 py-2 border border-stone-300 rounded focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                </div>
                <span className="text-[10px] text-stone-400 mt-1 block">
                  Orders above this value must be prepaid via UPI.
                </span>
              </div>
            </div>

            <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 flex items-center justify-between">
              <div>
                <span className="text-xs font-semibold text-stone-900 block">
                  Enable Cash on Delivery (COD) Checkout Option
                </span>
                <span className="text-[11px] text-stone-500 block mt-0.5">
                  When enabled, buyers can choose COD up to the ceiling limit with an additional courier fee.
                </span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={codEnabled}
                  onChange={(e) => setCodEnabled(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-stone-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>
          </div>
        </div>

        {/* Section 5: Operations, Tax, Verification Roles & Analytics Privacy */}
        <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 bg-stone-50 border-b border-stone-200">
            <h2 className="font-serif text-base font-semibold text-stone-900">
              Operations SLA, GST Tax Status, Roles &amp; Privacy
            </h2>
            <p className="text-xs text-stone-600 mt-0.5">
              Configure customer lead times, COD OTP safeguard threshold, review ETA, GST status, approver roles, and analytics consent banner.
            </p>
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Standard Dispatch Lead Time (Days)
                </label>
                <input
                  type="number"
                  min="1"
                  max="30"
                  data-testid="settings-lead-time-input"
                  value={standardLeadTimeDays}
                  onChange={(e) => setStandardLeadTimeDays(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  COD OTP Safeguard Threshold (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="100"
                  data-testid="settings-cod-otp-threshold-input"
                  value={codOtpThresholdRupees}
                  onChange={(e) => setCodOtpThresholdRupees(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Size Exchange / Return Window (Days)
                </label>
                <input
                  type="number"
                  min="0"
                  max="30"
                  data-testid="settings-return-window-input"
                  value={returnWindowDays}
                  onChange={(e) => setReturnWindowDays(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Min Verified Reviews for Star Rating
                </label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  data-testid="settings-min-reviews-input"
                  value={minReviewsForBadge}
                  onChange={(e) => setMinReviewsForBadge(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  UPI Payment Hold Window (Minutes)
                </label>
                <input
                  type="number"
                  min="5"
                  max="30"
                  data-testid="settings-payment-window-input"
                  value={paymentWindowMinutes}
                  onChange={(e) => setPaymentWindowMinutes(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Already-Paid UTR Prompt Delay (Seconds)
                </label>
                <input
                  type="number"
                  min="0"
                  max="600"
                  data-testid="settings-already-paid-delay-input"
                  value={alreadyPaidDelaySeconds}
                  onChange={(e) => setAlreadyPaidDelaySeconds(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Referral Friend Discount (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  max="5000"
                  data-testid="settings-referral-friend-input"
                  value={referralFriendRewardRupees}
                  onChange={(e) => setReferralFriendRewardRupees(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Referral Advocate Reward (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  max="5000"
                  data-testid="settings-referral-advocate-input"
                  value={referralAdvocateRewardRupees}
                  onChange={(e) => setReferralAdvocateRewardRupees(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Max Direct Qty Per Line (Retail Cap)
                </label>
                <input
                  type="number"
                  min="1"
                  max="100"
                  data-testid="settings-max-qty-input"
                  value={maxDirectQtyPerLine}
                  onChange={(e) => setMaxDirectQtyPerLine(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Bank Transfer (NEFT/RTGS) Threshold (₹)
                </label>
                <input
                  type="number"
                  min="0"
                  step="500"
                  data-testid="settings-bank-threshold-input"
                  value={bankTransferThresholdRupees}
                  onChange={(e) => setBankTransferThresholdRupees(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-4 bg-stone-50 rounded-lg border border-stone-200">
              <div>
                <label className="block text-[11px] font-semibold text-stone-700 uppercase mb-1">
                  Studio Bank Account Name
                </label>
                <input
                  type="text"
                  value={bankTransferAccountName}
                  onChange={(e) => setBankTransferAccountName(e.target.value)}
                  placeholder="NAVA CREATIONS"
                  className="w-full text-xs border border-stone-300 rounded px-2.5 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-700 uppercase mb-1">
                  Bank Name
                </label>
                <input
                  type="text"
                  value={bankTransferBankName}
                  onChange={(e) => setBankTransferBankName(e.target.value)}
                  placeholder="Configured bank name"
                  className="w-full text-xs border border-stone-300 rounded px-2.5 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-700 uppercase mb-1">
                  Current Account No.
                </label>
                <input
                  type="text"
                  value={bankTransferAccountNumber}
                  onChange={(e) => setBankTransferAccountNumber(e.target.value)}
                  placeholder="Set for NEFT quotes"
                  className="w-full text-xs font-mono border border-stone-300 rounded px-2.5 py-2 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-700 uppercase mb-1">
                  IFSC Code
                </label>
                <input
                  type="text"
                  value={bankTransferIfsc}
                  onChange={(e) => setBankTransferIfsc(e.target.value.toUpperCase())}
                  placeholder="HDFC000..."
                  className="w-full text-xs font-mono border border-stone-300 rounded px-2.5 py-2 bg-white"
                />
              </div>
            </div>

            {/* Gifting and Bulk Orders Card (Section 5) */}
            <div
              data-testid="admin-gifting-bulk-card"
              className="p-5 bg-brand-cream/40 rounded-xl border border-brand-sand space-y-4"
            >
              <div className="border-b border-brand-sand/80 pb-3">
                <h3 className="font-serif text-base font-bold text-stone-900">
                  Gifting and Bulk Orders
                </h3>
                <p className="text-xs text-stone-600 mt-0.5">
                  Configure corporate/event gifting minimums, volume discount tiers, quote expiry, and payment thresholds. Changes reflect immediately on /corporate-gifting and product pages.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="settings-bulk-min-qty" className="block text-xs font-semibold text-stone-700 mb-1">
                    Bulk Programme Minimum (sets)
                  </label>
                  <input
                    id="settings-bulk-min-qty"
                    data-testid="settings-bulk-min-qty-input"
                    type="number"
                    min="2"
                    max="100"
                    value={bulkMinQty}
                    onChange={(e) => setBulkMinQty(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-xs text-stone-600">Bounds: 2 – 100 sets</span>
                </div>

                <div>
                  <label htmlFor="settings-bulk-t1-pct" className="block text-xs font-semibold text-stone-700 mb-1">
                    Tier 1 Discount (%)
                  </label>
                  <input
                    id="settings-bulk-t1-pct"
                    data-testid="settings-bulk-t1-pct-input"
                    type="number"
                    min="1"
                    max="40"
                    value={bulkTier1DiscountPct}
                    onChange={(e) => setBulkTier1DiscountPct(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-xs text-stone-600">Bounds: 1% – 40%</span>
                </div>

                <div>
                  <label htmlFor="settings-bulk-t2-qty" className="block text-xs font-semibold text-stone-700 mb-1">
                    Tier 2 Minimum (sets)
                  </label>
                  <input
                    id="settings-bulk-t2-qty"
                    type="number"
                    min="3"
                    max="250"
                    value={bulkTier2MinQty}
                    onChange={(e) => setBulkTier2MinQty(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-xs text-stone-600">Bounds: &gt; Tier 1 – 250 sets</span>
                </div>

                <div>
                  <label htmlFor="settings-bulk-t2-pct" className="block text-xs font-semibold text-stone-700 mb-1">
                    Tier 2 Discount (%)
                  </label>
                  <input
                    id="settings-bulk-t2-pct"
                    type="number"
                    min="1"
                    max="50"
                    value={bulkTier2DiscountPct}
                    onChange={(e) => setBulkTier2DiscountPct(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-xs text-stone-600">Bounds: &ge; Tier 1 – 50%</span>
                </div>

                <div>
                  <label htmlFor="settings-bulk-t3-qty" className="block text-xs font-semibold text-stone-700 mb-1">
                    Tier 3 Minimum (sets)
                  </label>
                  <input
                    id="settings-bulk-t3-qty"
                    type="number"
                    min="4"
                    max="500"
                    value={bulkTier3MinQty}
                    onChange={(e) => setBulkTier3MinQty(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-xs text-stone-600">Bounds: &gt; Tier 2 – 500 sets</span>
                </div>

                <div>
                  <label htmlFor="settings-bulk-t3-pct" className="block text-xs font-semibold text-stone-700 mb-1">
                    Tier 3 Discount (%)
                  </label>
                  <input
                    id="settings-bulk-t3-pct"
                    type="number"
                    min="1"
                    max="60"
                    value={bulkTier3DiscountPct}
                    onChange={(e) => setBulkTier3DiscountPct(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-xs text-stone-600">Bounds: &ge; Tier 2 – 60%</span>
                </div>

                <div>
                  <label htmlFor="settings-gifting-min-order" className="block text-xs font-semibold text-stone-700 mb-1">
                    Min Gifting Order Value (₹)
                  </label>
                  <input
                    id="settings-gifting-min-order"
                    data-testid="settings-gifting-min-order-input"
                    type="number"
                    min="0"
                    max="100000"
                    step="500"
                    value={giftingMinOrderRupees}
                    onChange={(e) => setGiftingMinOrderRupees(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-xs text-stone-600">Bounds: ₹0 – ₹1,00,000</span>
                </div>

                <div>
                  <label htmlFor="settings-quote-validity" className="block text-xs font-semibold text-stone-700 mb-1">
                    Quote Validity (days)
                  </label>
                  <input
                    id="settings-quote-validity"
                    data-testid="settings-quote-validity-input"
                    type="number"
                    min="1"
                    max="60"
                    value={quoteValidityDays}
                    onChange={(e) => setQuoteValidityDays(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-xs text-stone-600">Bounds: 1 – 60 days</span>
                </div>

                <div>
                  <label htmlFor="settings-upi-limit" className="block text-xs font-semibold text-stone-700 mb-1">
                    UPI Limit Threshold (₹)
                  </label>
                  <input
                    id="settings-upi-limit"
                    data-testid="settings-upi-limit-input"
                    type="number"
                    min="1000"
                    max="200000"
                    step="1000"
                    value={upiLimitThresholdRupees}
                    onChange={(e) => setUpiLimitThresholdRupees(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-xs text-stone-600">Bounds: ₹1,000 – ₹2,00,000</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Under-Review Verification ETA Copy
                </label>
                <input
                  type="text"
                  data-testid="settings-under-review-eta-input"
                  value={underReviewEtaText}
                  onChange={(e) => setUnderReviewEtaText(e.target.value)}
                  placeholder="2 to 4 business hours"
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  GST Registration Status
                </label>
                <select
                  data-testid="settings-gst-status-select"
                  value={gstStatus}
                  onChange={(e) => setGstStatus(e.target.value as 'none' | 'composition' | 'regular')}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2 bg-white"
                >
                  <option value="none">Unregistered / Non-GST (Order Receipt Only)</option>
                  <option value="composition">Composition Scheme (Bill of Supply)</option>
                  <option value="regular">Regular GST Registered</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 space-y-2">
                <span className="text-xs font-semibold text-stone-900 block">
                  Payment Approval Roles
                </span>
                <div className="flex flex-wrap gap-3 text-xs">
                  {(['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR'] as const).map((role) => {
                    const checked = paymentApproverRoles.includes(role);
                    return (
                      <label key={role} className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          data-testid={`settings-role-${role}`}
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setPaymentApproverRoles((prev) => Array.from(new Set([...prev, role])));
                            } else if (paymentApproverRoles.length > 1) {
                              setPaymentApproverRoles((prev) => prev.filter((r) => r !== role));
                            }
                          }}
                          className="rounded border-stone-300 text-brand-maroon"
                        />
                        <span>{role}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 flex items-center justify-between">
                <div>
                  <span className="text-xs font-semibold text-stone-900 block">
                    Require Cookie Consent Before Analytics
                  </span>
                  <span className="text-xs text-stone-600 block mt-0.5">
                    Shows consent banner before loading GA4, Meta Pixel, or funnel tracking.
                  </span>
                </div>
                <input
                  type="checkbox"
                  data-testid="settings-consent-toggle"
                  checked={analyticsConsentRequired}
                  onChange={(e) => setAnalyticsConsentRequired(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-brand-maroon"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Order Retention Period (Days)
                </label>
                <input
                  type="number"
                  min={90}
                  max={3650}
                  data-testid="settings-retained-order-days"
                  value={retainedOrderDays}
                  onChange={(e) => setRetainedOrderDays(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                  Session &amp; Private Swatch Retention (Days)
                </label>
                <input
                  type="number"
                  min={7}
                  max={365}
                  data-testid="settings-retained-session-days"
                  value={retainedSessionDays}
                  onChange={(e) => setRetainedSessionDays(e.target.value)}
                  className="w-full text-xs border border-stone-300 rounded px-3 py-2"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Submit Action Bar */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-stone-200">
          <button
            type="button"
            onClick={fetchSettings}
            className="px-4 py-2 text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 transition-colors"
          >
            Reset Changes
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2 text-xs font-medium text-white bg-brand-maroon rounded-lg hover:bg-brand-burgundy transition-colors disabled:opacity-50 flex items-center gap-2 shadow-sm"
          >
            {saving && <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-white"></div>}
            <span>{saving ? 'Saving Settings...' : 'Save Configuration'}</span>
          </button>
        </div>
      </form>

      {/* Section 9: Audited Customer Data Anonymization (DPDP Act 2023) */}
      <div className="bg-white rounded-xl border border-rose-200 shadow-sm overflow-hidden">
        <div className="px-6 py-4 bg-rose-50/70 border-b border-rose-200">
          <h2 className="font-serif text-base font-semibold text-stone-900">
            Customer Data Privacy &amp; Erasure Requests (DPDP Act 2023)
          </h2>
          <p className="text-xs text-stone-600 mt-0.5">
            Anonymizes a customer&apos;s personal profile, saved addresses, and active sessions while keeping anonymized accounting totals. Action is permanently logged in the Audit Log.
          </p>
        </div>
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                Customer Email or User UUID
              </label>
              <input
                type="text"
                data-testid="admin-anonymize-input"
                value={anonymizeCustomerKey}
                onChange={(e) => setAnonymizeCustomerKey(e.target.value)}
                placeholder="customer@example.com or UUID"
                className="w-full text-xs border border-stone-300 rounded px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                Audit Reason
              </label>
              <input
                type="text"
                data-testid="admin-anonymize-reason"
                value={anonymizeReason}
                onChange={(e) => setAnonymizeReason(e.target.value)}
                className="w-full text-xs border border-stone-300 rounded px-3 py-2"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              data-testid="admin-anonymize-btn"
              disabled={anonymizing || !anonymizeCustomerKey.trim()}
              onClick={async () => {
                setAnonymizing(true);
                setErrorMessage(null);
                setAnonymizeResult(null);
                try {
                  const res = await fetch(
                    `/api/admin/customers/${encodeURIComponent(anonymizeCustomerKey.trim())}/anonymize`,
                    {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ reason: anonymizeReason.trim() }),
                    }
                  );
                  const data = await res.json();
                  if (!res.ok) {
                    setErrorMessage(data.error || 'Could not anonymize customer.');
                  } else {
                    setAnonymizeResult(data.message || 'Customer anonymized successfully.');
                    setAnonymizeCustomerKey('');
                  }
                } catch {
                  setErrorMessage('Network error during customer anonymization.');
                } finally {
                  setAnonymizing(false);
                }
              }}
              className="px-4 py-2 bg-rose-800 hover:bg-rose-900 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              {anonymizing ? 'Anonymizing...' : 'Anonymize Customer Data'}
            </button>

            {anonymizeResult && (
              <span data-testid="admin-anonymize-result" className="text-xs font-semibold text-emerald-800">
                {anonymizeResult}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
