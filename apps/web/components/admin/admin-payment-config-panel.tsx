'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { humanizePaymentStatus } from '@/lib/human-labels';

interface PaymentConfigVersionRow {
  id: string;
  versionNumber: number;
  upiMode: 'STANDARD_VPA' | 'VERIFIED_MERCHANT' | string;
  merchantCategoryCode: string | null;
  upiInstructions: string | null;
  whatsappConciergeNumber: string | null;
  upiVpa: string;
  merchantName: string;
  merchantQrUrl: string | null;
  verificationStatus: string;
  qrPayloadVerified: boolean;
  decodedQrPayload: string | null;
  bankName: string | null;
  bankAccountName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  upiEnabled: boolean;
  upiMinPaise: number;
  upiMaxPaise: number;
  upiDisplayOrder: number;
  upiSurchargePaise: number;
  upiMaintenance: boolean;
  bankTransferEnabled: boolean;
  bankMinPaise: number;
  bankDisplayOrder: number;
  bankSurchargePaise: number;
  bankMaintenance: boolean;
  codEnabled: boolean;
  codMinPaise: number;
  codMaxPaise: number;
  codDisplayOrder: number;
  codSurchargePaise: number;
  codMaintenance: boolean;
  reason: string;
  activatedAt: string | null;
  createdAt: string;
}

const STATUS_STYLES: Record<string, string> = {
  DRAFT: 'bg-stone-100 text-stone-800 border-stone-300',
  PENDING_VERIFICATION: 'bg-sky-50 text-sky-900 border-sky-200',
  VERIFIED: 'bg-indigo-50 text-indigo-900 border-indigo-200',
  ACTIVE: 'bg-emerald-100 text-emerald-950 border-emerald-300',
  SUSPENDED: 'bg-amber-100 text-amber-950 border-amber-300',
  RETIRED: 'bg-stone-200 text-stone-600 border-stone-300',
};

export function AdminPaymentConfigPanel({ adminRole }: { adminRole: string }) {
  const isOwner = adminRole === 'SUPER_ADMIN';
  const [versions, setVersions] = useState<PaymentConfigVersionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create draft form state
  const [showDraftForm, setShowDraftForm] = useState(false);
  const [upiMode, setUpiMode] = useState<'STANDARD_VPA' | 'VERIFIED_MERCHANT'>('STANDARD_VPA');
  const [merchantCategoryCode, setMerchantCategoryCode] = useState('');
  const [upiInstructions, setUpiInstructions] = useState(
    'Pay using the UPI QR code or UPI ID below. After completing your payment, enter your 12-digit UPI reference number (RRN). Our Bengaluru studio verifies payments against its bank records before packing.'
  );
  const [whatsappConciergeNumber, setWhatsappConciergeNumber] = useState('');
  const [upiVpa, setUpiVpa] = useState('nava.creations@okaxis');
  const [merchantName, setMerchantName] = useState('NAVA CREATIONS');
  const [bankAccountName, setBankAccountName] = useState('NAVA CREATIONS');
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [upiEnabled, setUpiEnabled] = useState(true);
  const [bankTransferEnabled, setBankTransferEnabled] = useState(false);
  const [codEnabled, setCodEnabled] = useState(true);
  const [upiMaxRupees, setUpiMaxRupees] = useState('100000');
  const [codMaxRupees, setCodMaxRupees] = useState('15000');
  const [codSurchargeRupees, setCodSurchargeRupees] = useState('49');
  const [reason, setReason] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [qrFile, setQrFile] = useState<File | null>(null);
  const [testQrPreview, setTestQrPreview] = useState<{ upiUri: string; dataUrl: string } | null>(null);

  // Lifecycle transition modal
  const [transitionTarget, setTransitionTarget] = useState<{
    version: PaymentConfigVersionRow;
    nextStatus: string;
  } | null>(null);
  const [confirmDestination, setConfirmDestination] = useState('');
  const [transitionReason, setTransitionReason] = useState('');
  const [transitionPassword, setTransitionPassword] = useState('');
  const [transitionTotp, setTransitionTotp] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadVersions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/payment-config', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setVersions(data.versions || []);
        const active = data.activeVersion as PaymentConfigVersionRow | null;
        if (active) {
          setUpiMode(active.upiMode === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA');
          setMerchantCategoryCode(active.merchantCategoryCode || '');
          if (active.upiInstructions) setUpiInstructions(active.upiInstructions);
          if (active.whatsappConciergeNumber) setWhatsappConciergeNumber(active.whatsappConciergeNumber);
          setUpiVpa(active.upiVpa);
          setMerchantName(active.merchantName);
          setBankAccountName(active.bankAccountName || 'NAVA CREATIONS');
          setBankName(active.bankName || '');
          setBankAccountNumber(active.bankAccountNumber || '');
          setBankIfsc(active.bankIfsc || '');
          setUpiEnabled(active.upiEnabled);
          setBankTransferEnabled(active.bankTransferEnabled);
          setCodEnabled(active.codEnabled);
          setUpiMaxRupees(String(Math.round(active.upiMaxPaise / 100)));
          setCodMaxRupees(String(Math.round(active.codMaxPaise / 100)));
          setCodSurchargeRupees(String(Math.round(active.codSurchargePaise / 100)));
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVersions();
  }, [loadVersions]);

  const activeVersion = versions.find((v) => v.verificationStatus === 'ACTIVE') || versions[0] || null;

  const handleGenerateTestQr = async (
    targetVpa: string,
    targetName: string,
    targetMode: 'STANDARD_VPA' | 'VERIFIED_MERCHANT' = 'STANDARD_VPA',
    targetMcc?: string | null
  ) => {
    setFeedback(null);
    const res = await fetch('/api/admin/payment-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'generate_test_qr',
        upiVpa: targetVpa,
        merchantName: targetName,
        upiMode: targetMode,
        merchantCategoryCode: targetMode === 'VERIFIED_MERCHANT' ? targetMcc || undefined : undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.dataUrl) {
      setTestQrPreview({ upiUri: data.upiUri, dataUrl: data.dataUrl });
    } else {
      setFeedback({ type: 'err', text: data.error || 'Could not generate test ₹1 QR.' });
    }
  };

  const handleCreateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      if (reauthPassword.trim()) {
        const reRes = await fetch('/api/admin/reauth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: reauthPassword }),
        });
        if (!reRes.ok) {
          const rd = await reRes.json().catch(() => ({}));
          setFeedback({ type: 'err', text: rd.error || 'Password verification failed.' });
          return;
        }
      }

      const fd = new FormData();
      fd.append('upiMode', upiMode);
      if (upiMode === 'VERIFIED_MERCHANT' && merchantCategoryCode.trim()) {
        fd.append('merchantCategoryCode', merchantCategoryCode.trim());
      }
      if (upiInstructions.trim()) {
        fd.append('upiInstructions', upiInstructions.trim());
      }
      if (whatsappConciergeNumber.trim()) {
        fd.append('whatsappConciergeNumber', whatsappConciergeNumber.trim());
      }
      fd.append('upiVpa', upiVpa.trim());
      fd.append('merchantName', merchantName.trim());
      fd.append('bankAccountName', bankAccountName.trim());
      fd.append('bankName', bankName.trim());
      fd.append('bankAccountNumber', bankAccountNumber.trim());
      fd.append('bankIfsc', bankIfsc.trim().toUpperCase());
      fd.append('upiEnabled', String(upiEnabled));
      fd.append('upiMaxPaise', String(Math.round((parseFloat(upiMaxRupees) || 100000) * 100)));
      fd.append('bankTransferEnabled', String(bankTransferEnabled));
      fd.append('codEnabled', String(codEnabled));
      fd.append('codMaxPaise', String(Math.round((parseFloat(codMaxRupees) || 15000) * 100)));
      fd.append('codSurchargePaise', String(Math.round((parseFloat(codSurchargeRupees) || 0) * 100)));
      fd.append('reason', reason.trim());
      if (qrFile) {
        fd.append('qrFile', qrFile);
      }

      const res = await fetch('/api/admin/payment-config', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Failed to create payment draft.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Created Draft v${data.version.versionNumber} (${data.version.upiVpa})${data.version.qrPayloadVerified ? ' — QR payload verified!' : ''}.`,
      });
      setShowDraftForm(false);
      setReason('');
      setQrFile(null);
      await loadVersions();
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmTransition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transitionTarget) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      if (transitionPassword.trim()) {
        const reRes = await fetch('/api/admin/reauth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: transitionPassword }),
        });
        if (!reRes.ok) {
          const rd = await reRes.json().catch(() => ({}));
          setFeedback({ type: 'err', text: rd.error || 'Password verification failed.' });
          return;
        }
      }

      const res = await fetch(`/api/admin/payment-config/${transitionTarget.version.id}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nextStatus: transitionTarget.nextStatus,
          reason: transitionReason.trim(),
          confirmDestination: confirmDestination.trim(),
          totpCode: transitionTotp.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || 'Lifecycle transition rejected.' });
        return;
      }
      setFeedback({
        type: 'ok',
        text: `Version v${data.version.versionNumber} moved to ${data.version.verificationStatus}.`,
      });
      setTransitionTarget(null);
      setConfirmDestination('');
      setTransitionReason('');
      setTransitionPassword('');
      setTransitionTotp('');
      await loadVersions();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      data-testid="payment-config-centre"
      className="bg-white rounded-xl border border-stone-200 shadow-sm p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-4">
        <div>
          <h2 className="font-serif text-lg sm:text-xl font-medium text-stone-900">
            Versioned Payment &amp; UPI Management Centre
          </h2>
          <p className="text-xs text-stone-600 mt-1">
            Manage checkout methods (UPI, Bank Transfer, COD), verify uploaded UPI QR links before activation, and preserve immutable order instructions.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {activeVersion && (
            <button
              type="button"
              data-testid="generate-test-1re-qr-btn"
              onClick={() =>
                handleGenerateTestQr(
                  activeVersion.upiVpa,
                  activeVersion.merchantName,
                  activeVersion.upiMode === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA',
                  activeVersion.merchantCategoryCode
                )
              }
              className="px-3.5 py-2 min-h-[40px] rounded-lg border border-stone-300 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-800"
            >
              Generate Test ₹1 QR
            </button>
          )}
          {isOwner && (
            <button
              type="button"
              data-testid="open-create-payment-version-btn"
              onClick={() => setShowDraftForm((v) => !v)}
              className="px-4 py-2 min-h-[40px] rounded-lg bg-brand-maroon hover:bg-brand-deepMaroon text-white text-xs font-semibold"
            >
              {showDraftForm ? 'Close Draft Form' : '+ New Payment Config Draft'}
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          data-testid="payment-config-feedback"
          className={`p-3 rounded-lg border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
              : 'bg-rose-50 border-rose-200 text-rose-950'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {activeVersion && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-stone-900">1. Studio UPI Collection</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${activeVersion.upiEnabled ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-200 text-stone-700'}`}>
                {activeVersion.upiEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="font-mono text-stone-800">{activeVersion.upiVpa}</div>
            <div className="text-[11px] font-medium text-brand-maroon">
              {activeVersion.upiMode === 'VERIFIED_MERCHANT'
                ? `Verified Merchant Mode${activeVersion.merchantCategoryCode ? ` (MCC ${activeVersion.merchantCategoryCode})` : ''}`
                : 'Standard UPI VPA Mode'}
            </div>
            <div className="text-stone-600">
              Range: ₹{(activeVersion.upiMinPaise / 100).toLocaleString('en-IN')} – ₹{(activeVersion.upiMaxPaise / 100).toLocaleString('en-IN')} · Fee: ₹{activeVersion.upiSurchargePaise / 100}
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-stone-900">2. Direct Bank Transfer</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${activeVersion.bankTransferEnabled ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-200 text-stone-700'}`}>
                {activeVersion.bankTransferEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="font-mono text-stone-800">
              {activeVersion.bankName ? `${activeVersion.bankName} · ${activeVersion.bankIfsc || ''}` : 'Bank details not set'}
            </div>
            <div className="text-stone-600">
              Min: ₹{(activeVersion.bankMinPaise / 100).toLocaleString('en-IN')} · Fee: ₹{activeVersion.bankSurchargePaise / 100}
            </div>
          </div>
          <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-stone-900">3. Cash on Delivery (COD)</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${activeVersion.codEnabled ? 'bg-emerald-100 text-emerald-900' : 'bg-stone-200 text-stone-700'}`}>
                {activeVersion.codEnabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <div className="text-stone-800">
              Cap: ₹{(activeVersion.codMaxPaise / 100).toLocaleString('en-IN')} · COD Fee: ₹{activeVersion.codSurchargePaise / 100}
            </div>
            <div className="text-stone-600">
              Lifecycle: {humanizePaymentStatus(activeVersion.verificationStatus)}
            </div>
          </div>
        </div>
      )}

      {testQrPreview && (
        <div
          data-testid="test-1re-qr-box"
          className="p-4 bg-brand-cream/50 border border-brand-sand rounded-xl flex flex-wrap items-center gap-4 text-xs"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={testQrPreview.dataUrl} alt="₹1 verification UPI QR" className="w-28 h-28 rounded border bg-white p-1" />
          <div className="space-y-1 flex-1 min-w-0">
            <div className="font-semibold text-stone-900">₹1 UPI Verification QR Ready</div>
            <p className="text-stone-700">Scan with Google Pay / PhonePe to confirm settlement credit to the exact VPA before activating live.</p>
            <div className="font-mono text-[11px] bg-white border border-stone-200 rounded px-2 py-1 break-all">
              {testQrPreview.upiUri}
            </div>
          </div>
        </div>
      )}

      {showDraftForm && isOwner && (
        <form
          onSubmit={handleCreateDraft}
          data-testid="create-payment-draft-form"
          className="p-4 bg-stone-50 border border-stone-200 rounded-xl space-y-4 text-xs"
        >
          <h3 className="font-serif text-base font-semibold text-stone-900">
            Create New Versioned Payment Configuration Draft
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="draft-upi-mode" className="block font-semibold text-stone-800 mb-1">
                UPI Account Type *
              </label>
              <select
                id="draft-upi-mode"
                data-testid="draft-upi-mode-select"
                value={upiMode}
                onChange={(e) =>
                  setUpiMode(e.target.value === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA')
                }
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white text-stone-900"
              >
                <option value="STANDARD_VPA">Mode 1: Standard UPI VPA (no merchant params)</option>
                <option value="VERIFIED_MERCHANT">Mode 2: Verified Merchant / Acquirer QR</option>
              </select>
            </div>
            {upiMode === 'VERIFIED_MERCHANT' ? (
              <div>
                <label htmlFor="draft-mcc" className="block font-semibold text-stone-800 mb-1">
                  Configured Merchant MCC (Optional 4-digit)
                </label>
                <input
                  id="draft-mcc"
                  type="text"
                  maxLength={4}
                  data-testid="draft-upi-mcc-input"
                  value={merchantCategoryCode}
                  onChange={(e) => setMerchantCategoryCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="e.g. 5944 (if acquirer assigned)"
                  className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white font-mono"
                />
              </div>
            ) : (
              <div>
                <span className="block font-semibold text-stone-800 mb-1">URI Parameter Profile</span>
                <p className="px-3 py-2 rounded-lg bg-white border border-stone-200 text-[11px] text-stone-600">
                  Uses clean <span className="font-mono">pa, pn, am, cu=INR, tn</span> without inventing MCC or acquirer tags.
                </p>
              </div>
            )}
            <div>
              <label htmlFor="draft-whatsapp-concierge" className="block font-semibold text-stone-800 mb-1">
                WhatsApp Concierge Number
              </label>
              <input
                id="draft-whatsapp-concierge"
                type="text"
                data-testid="draft-whatsapp-concierge-input"
                value={whatsappConciergeNumber}
                onChange={(e) => setWhatsappConciergeNumber(e.target.value)}
                placeholder="+91 98xxxxxxxx"
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white font-mono"
              />
            </div>
          </div>

          <div>
            <label htmlFor="draft-upi-instructions" className="block font-semibold text-stone-800 mb-1">
              Customer Payment Instructions
            </label>
            <textarea
              id="draft-upi-instructions"
              rows={2}
              data-testid="draft-upi-instructions-input"
              value={upiInstructions}
              onChange={(e) => setUpiInstructions(e.target.value)}
              className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white text-stone-900"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-stone-800 mb-1">UPI VPA *</label>
              <input
                type="text"
                required
                data-testid="draft-upi-vpa-input"
                value={upiVpa}
                onChange={(e) => setUpiVpa(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Merchant Name *</label>
              <input
                type="text"
                required
                data-testid="draft-merchant-name-input"
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Optional Merchant QR PNG/JPEG (Server Decoded)</label>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                data-testid="draft-qr-file-input"
                onChange={(e) => setQrFile(e.target.files?.[0] || null)}
                className="w-full px-2 py-1.5 border border-stone-300 rounded-lg bg-white text-[11px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Beneficiary Name</label>
              <input
                type="text"
                value={bankAccountName}
                onChange={(e) => setBankAccountName(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Bank Name</label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Account Number</label>
              <input
                type="text"
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">IFSC Code</label>
              <input
                type="text"
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div className="flex flex-wrap gap-3">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={upiEnabled} onChange={(e) => setUpiEnabled(e.target.checked)} />
                <span>UPI Enabled</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={bankTransferEnabled} onChange={(e) => setBankTransferEnabled(e.target.checked)} />
                <span>Bank Enabled</span>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={codEnabled} onChange={(e) => setCodEnabled(e.target.checked)} />
                <span>COD Enabled</span>
              </label>
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Audit Reason *</label>
              <input
                type="text"
                required
                minLength={5}
                data-testid="draft-reason-input"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason for new config version..."
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Owner Password (Re-auth)</label>
              <input
                type="password"
                data-testid="draft-reauth-password"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="Enter password if expired"
                className="w-full px-3 py-2 border border-stone-300 rounded-lg bg-white"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={submitting}
              data-testid="submit-payment-draft-btn"
              className="px-4 py-2 rounded-lg bg-brand-maroon text-white font-semibold hover:bg-brand-deepMaroon disabled:opacity-50"
            >
              {submitting ? 'Saving Draft...' : 'Save Versioned Draft'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-x-auto border border-stone-200 rounded-xl">
        <table className="min-w-full text-xs text-left divide-y divide-stone-200">
          <thead className="bg-stone-50 text-stone-600 uppercase text-[11px]">
            <tr>
              <th className="py-2.5 px-3">Version</th>
              <th className="py-2.5 px-3">UPI VPA / Merchant</th>
              <th className="py-2.5 px-3">QR Verified</th>
              <th className="py-2.5 px-3">Lifecycle Status</th>
              <th className="py-2.5 px-3">Reason</th>
              {isOwner && <th className="py-2.5 px-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100 bg-white">
            {loading ? (
              <tr>
                <td colSpan={6} className="py-4 text-center text-stone-500">
                  Loading payment config history...
                </td>
              </tr>
            ) : (
              versions.map((v) => (
                <tr key={v.id} data-testid={`payment-version-row-v${v.versionNumber}`}>
                  <td className="py-2.5 px-3 font-mono font-bold text-stone-900">v{v.versionNumber}</td>
                  <td className="py-2.5 px-3">
                    <div className="font-mono text-stone-900 font-semibold">{v.upiVpa}</div>
                    <div className="text-[11px] text-stone-500">
                      {v.merchantName} &bull; {v.upiMode === 'VERIFIED_MERCHANT' ? 'Verified Merchant' : 'Standard UPI VPA'}
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        v.qrPayloadVerified
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-stone-100 text-stone-600'
                      }`}
                    >
                      {v.qrPayloadVerified ? 'QR Link Verified' : 'Unverified'}
                    </span>
                  </td>
                  <td className="py-2.5 px-3">
                    <span
                      data-testid={`payment-version-status-v${v.versionNumber}`}
                      className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                        STATUS_STYLES[v.verificationStatus] || 'bg-stone-100 text-stone-700'
                      }`}
                    >
                      {v.verificationStatus}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-stone-700 max-w-xs truncate" title={v.reason}>
                    {v.reason}
                  </td>
                  {isOwner && (
                    <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                      {(v.verificationStatus === 'DRAFT' || v.verificationStatus === 'PENDING_VERIFICATION') && (
                        <button
                          type="button"
                          data-testid={`verify-version-v${v.versionNumber}`}
                          onClick={() => {
                            setTransitionTarget({ version: v, nextStatus: 'VERIFIED' });
                            setTransitionReason('Verified UPI handle and ₹1 test credit');
                            setConfirmDestination(v.upiVpa);
                          }}
                          className="px-2 py-1 rounded border border-indigo-300 bg-indigo-50 text-indigo-900 font-semibold hover:bg-indigo-100"
                        >
                          Verify
                        </button>
                      )}
                      {v.verificationStatus === 'VERIFIED' && (
                        <button
                          type="button"
                          data-testid={`activate-version-v${v.versionNumber}`}
                          onClick={() => {
                            setTransitionTarget({ version: v, nextStatus: 'ACTIVE' });
                            setTransitionReason('Promoting verified configuration to live checkout');
                            setConfirmDestination('');
                          }}
                          className="px-2 py-1 rounded bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
                        >
                          Activate Live
                        </button>
                      )}
                      {v.verificationStatus === 'ACTIVE' && (
                        <button
                          type="button"
                          data-testid={`suspend-version-v${v.versionNumber}`}
                          onClick={() => {
                            setTransitionTarget({ version: v, nextStatus: 'SUSPENDED' });
                            setTransitionReason('Temporary hold for payment destination review');
                            setConfirmDestination('');
                          }}
                          className="px-2 py-1 rounded border border-amber-300 bg-amber-50 text-amber-900 font-semibold hover:bg-amber-100"
                        >
                          Suspend
                        </button>
                      )}
                      {(v.verificationStatus === 'SUSPENDED' || v.verificationStatus === 'RETIRED') && (
                        <button
                          type="button"
                          onClick={() => {
                            setTransitionTarget({ version: v, nextStatus: 'ACTIVE' });
                            setTransitionReason('Reactivating previously verified configuration');
                            setConfirmDestination('');
                          }}
                          className="px-2 py-1 rounded bg-emerald-700 text-white font-semibold hover:bg-emerald-800"
                        >
                          Reactivate
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {transitionTarget && (
        <div
          data-testid="payment-transition-modal"
          className="fixed inset-0 z-50 bg-stone-950/60 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleConfirmTransition}
            className="bg-white rounded-xl border border-stone-200 shadow-2xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <h3 className="font-serif text-lg font-bold text-stone-900">
              Confirm v{transitionTarget.version.versionNumber} &rarr; {transitionTarget.nextStatus}
            </h3>
            <p className="text-stone-700">
              Type <strong className="font-mono">{transitionTarget.version.upiVpa}</strong>, provide an audit reason, and re-authenticate your owner password.
            </p>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Confirm Destination VPA *</label>
              <input
                type="text"
                required
                data-testid="transition-confirm-destination"
                value={confirmDestination}
                onChange={(e) => setConfirmDestination(e.target.value)}
                placeholder={transitionTarget.version.upiVpa}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Audit Reason *</label>
              <input
                type="text"
                required
                minLength={5}
                data-testid="transition-reason-input"
                value={transitionReason}
                onChange={(e) => setTransitionReason(e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">Owner Password (Step-Up Auth) *</label>
              <input
                type="password"
                data-testid="transition-password-input"
                value={transitionPassword}
                onChange={(e) => setTransitionPassword(e.target.value)}
                placeholder="Confirm studio password"
                className="w-full px-3 py-2 border border-stone-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-stone-800 mb-1">2FA Authenticator Code (if enabled)</label>
              <input
                type="text"
                data-testid="transition-totp-input"
                value={transitionTotp}
                onChange={(e) => setTransitionTotp(e.target.value)}
                placeholder="6-digit TOTP or recovery code"
                className="w-full px-3 py-2 border border-stone-300 rounded-lg font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-stone-100">
              <button
                type="button"
                onClick={() => setTransitionTarget(null)}
                className="px-4 py-2 border border-stone-300 rounded-lg font-semibold text-stone-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                data-testid="transition-submit-btn"
                className="px-4 py-2 bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg font-semibold disabled:opacity-50"
              >
                {submitting ? 'Applying...' : `Confirm ${transitionTarget.nextStatus}`}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
