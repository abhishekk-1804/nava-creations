'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ShieldCheckIcon,
  RefreshCwIcon,
  AlertCircleIcon,
} from '@/components/admin-icons';
import { CheckIcon } from '@/components/icons';
import type { StudioSettingsDto } from '@/lib/settings-service';
import { humanizeRole, humanizePaymentStatus } from '@/lib/human-labels';
import { DEFAULT_WHATSAPP_TEMPLATES } from '@/lib/whatsapp-concierge';

type SettingsTabKey = 'payments' | 'contact' | 'shipping' | 'alerts' | 'gifting' | 'security';

interface PaymentVersionSummary {
  id: string;
  versionNumber: number;
  upiVpa: string;
  upiMode: string;
  merchantCategoryCode: string | null;
  merchantName: string;
  status: string;
  changeReason: string | null;
  createdAt: string;
}

function maskSensitiveAccountDigits(val: string): string {
  const clean = String(val || '').replace(/\s+/g, '');
  if (!clean) return '(empty)';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

const HIGH_RISK_FIELD_LABELS: Record<string, string> = {
  upiVpa: 'UPI ID',
  upiMode: 'UPI Account Type',
  merchantCategoryCode: 'Merchant Category Code',
  upiInstructions: 'Payment Instructions',
  merchantName: 'Account Holder Name',
  merchantQrUrl: 'Backup QR Image Link',
  bankTransferAccountName: 'Bank Account Holder Name',
  bankTransferAccountNumber: 'Bank Account Number',
  bankTransferIfsc: 'IFSC Code',
  bankTransferBankName: 'Bank Name',
  bankTransferThresholdPaise: 'Bank Transfer Minimum Order',
  paymentApproverRoles: 'Payment Approver Roles',
  isMerchantConfirmed: 'Live UPI Verification Status',
  upiEnabled: 'UPI Checkout Enabled',
  bankTransferEnabled: 'Direct Bank Transfer Enabled',
  codEnabled: 'Cash on Delivery Enabled',
  codBlockedPincodes: 'Blocked COD Pincodes',
  codAllowedPincodes: 'Allowed COD Pincodes',
  codBlockedCategoryIds: 'COD-Blocked Categories',
  codRiskPhones: 'COD Risk Phone List',
  codBlockCustomised: 'Block COD for Customised Pieces',
  ownerAlertEmail: 'Owner Alert Email',
  ownerAlertWhatsapp: 'Owner Alert WhatsApp',
};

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
  const [whatsappSecondaryNumber, setWhatsappSecondaryNumber] = useState('');
  const [whatsappSecondaryDisplay, setWhatsappSecondaryDisplay] = useState('');
  const [whatsappOrderConfirmTemplate, setWhatsappOrderConfirmTemplate] = useState<string>(
    DEFAULT_WHATSAPP_TEMPLATES.whatsappOrderConfirmTemplate
  );
  const [whatsappPaymentReminderTemplate, setWhatsappPaymentReminderTemplate] = useState<string>(
    DEFAULT_WHATSAPP_TEMPLATES.whatsappPaymentReminderTemplate
  );
  const [whatsappShippingUpdateTemplate, setWhatsappShippingUpdateTemplate] = useState<string>(
    DEFAULT_WHATSAPP_TEMPLATES.whatsappShippingUpdateTemplate
  );
  const [whatsappEnquiryFollowUpTemplate, setWhatsappEnquiryFollowUpTemplate] = useState<string>(
    DEFAULT_WHATSAPP_TEMPLATES.whatsappEnquiryFollowUpTemplate
  );
  const [instagramHandle, setInstagramHandle] = useState('');

  const [upiVpa, setUpiVpa] = useState('');
  const [upiMode, setUpiMode] = useState<'STANDARD_VPA' | 'VERIFIED_MERCHANT'>('STANDARD_VPA');
  const [merchantCategoryCode, setMerchantCategoryCode] = useState('');
  const [upiInstructions, setUpiInstructions] = useState(
    'Pay using the UPI QR code or UPI ID below. After completing your payment, enter your 12-digit UPI reference. Our Bengaluru studio verifies payments against its bank records before packing.'
  );
  const [merchantName, setMerchantName] = useState('');
  const [merchantQrUrl, setMerchantQrUrl] = useState('');
  const [isMerchantConfirmed, setIsMerchantConfirmed] = useState(false);
  const [paymentVersions, setPaymentVersions] = useState<PaymentVersionSummary[]>([]);
  const [paymentHistoryOpen, setPaymentHistoryOpen] = useState(false);

  const [upiEnabled, setUpiEnabled] = useState(true);
  const [bankTransferEnabled, setBankTransferEnabled] = useState(false);
  const [codEnabled, setCodEnabled] = useState(false);
  const [codBlockedPincodesText, setCodBlockedPincodesText] = useState('');
  const [codAllowedPincodesText, setCodAllowedPincodesText] = useState('');
  const [codBlockedCategoryIds, setCodBlockedCategoryIds] = useState<string[]>([]);
  const [availableCategories, setAvailableCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [avgProductMarginPct, setAvgProductMarginPct] = useState<number | null>(null);
  const [codRiskPhonesText, setCodRiskPhonesText] = useState('');
  const [codBlockCustomised, setCodBlockCustomised] = useState(true);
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
  const [taxInvoiceCaConfirmed, setTaxInvoiceCaConfirmed] = useState(false);
  const [receiptLegalTitle, setReceiptLegalTitle] = useState('Order Receipt');
  const [receiptFooterNote, setReceiptFooterNote] = useState(
    'Thank you for choosing handcrafted artistry from NAVA Creations Bengaluru.'
  );
  const [studioGstin, setStudioGstin] = useState('');
  const [studioAddress, setStudioAddress] = useState('Bengaluru, Karnataka, India');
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
  const [ownerAlertEmail, setOwnerAlertEmail] = useState('');
  const [ownerAlertWhatsapp, setOwnerAlertWhatsapp] = useState('');
  const [alertRetentionDays, setAlertRetentionDays] = useState('30');
  const [adminIdleTimeoutMinutes, setAdminIdleTimeoutMinutes] = useState('30');
  const [adminSessionMaxHours, setAdminSessionMaxHours] = useState('12');
  const [require2faForApprovers, setRequire2faForApprovers] = useState(false);

  const [storeStatus, setStoreStatus] = useState<'OPEN' | 'PAUSED'>('OPEN');
  const [storePausedMessage, setStorePausedMessage] = useState('');
  const [storeResumeDate, setStoreResumeDate] = useState('');
  const [cashbackRatePct, setCashbackRatePct] = useState('5');
  const [cashbackMinOrderRupees, setCashbackMinOrderRupees] = useState('3499');
  const [cashbackMaxPerOrderRupees, setCashbackMaxPerOrderRupees] = useState('250');
  const [adSpendRupees, setAdSpendRupees] = useState('0');
  const [assumptionPackagingRupees, setAssumptionPackagingRupees] = useState('65');
  const [assumptionShippingRupees, setAssumptionShippingRupees] = useState('120');
  const [assumptionReturnReservePct, setAssumptionReturnReservePct] = useState('2');

  const [activeTab, setActiveTab] = useState<SettingsTabKey>('payments');
  const [isDirty, setIsDirty] = useState(false);

  const [pendingHighRiskPayload, setPendingHighRiskPayload] = useState<Partial<StudioSettingsDto> | null>(null);
  const [highRiskDiffs, setHighRiskDiffs] = useState<Array<{ key: string; label: string; oldVal: string; newVal: string }>>([]);
  const [reauthPassword, setReauthPassword] = useState('');
  const [confirmVpaOrBank, setConfirmVpaOrBank] = useState('');
  const [changeReason, setChangeReason] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [isConflictError, setIsConflictError] = useState(false);
  const [activePaymentVersionNumber, setActivePaymentVersionNumber] = useState<number | null>(null);
  const [actorRole, setActorRole] = useState<string>('');
  const [testAlertBusy, setTestAlertBusy] = useState<'EMAIL' | 'TELEGRAM' | null>(null);
  const [testAlertFeedback, setTestAlertFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [messagingStatus, setMessagingStatus] = useState<{
    emailConfigured: boolean;
    emailProvider: 'RESEND' | 'BREVO' | 'SMTP' | 'NONE';
    whatsappCloudConfigured: boolean;
    dltSmsConfigured: boolean;
    smsProvider: 'MSG91' | 'FAST2SMS' | 'GENERIC_DLT' | 'NONE';
    telegramConfigured?: boolean;
    telegramChatCount?: number;
  } | null>(null);
  const modalPasswordRef = useRef<HTMLInputElement | null>(null);

  const applySettingsToForm = useCallback((s: StudioSettingsDto, versionNum?: number | null) => {
    setSettings(s);
    setActivePaymentVersionNumber(versionNum ?? s.activePaymentVersionNumber ?? null);
    setStudioName(s.studioName || '');
    setStudioCity(s.studioCity || '');
    setStudioState(s.studioState || '');
    setOriginStateCode(s.originStateCode || '29');
    setWhatsappNumber(s.whatsappNumber || '');
    setWhatsappDisplay(s.whatsappDisplay || '');
    setWhatsappSecondaryNumber(s.whatsappSecondaryNumber || '');
    setWhatsappSecondaryDisplay(s.whatsappSecondaryDisplay || '');
    setWhatsappOrderConfirmTemplate(
      s.whatsappOrderConfirmTemplate || DEFAULT_WHATSAPP_TEMPLATES.whatsappOrderConfirmTemplate
    );
    setWhatsappPaymentReminderTemplate(
      s.whatsappPaymentReminderTemplate || DEFAULT_WHATSAPP_TEMPLATES.whatsappPaymentReminderTemplate
    );
    setWhatsappShippingUpdateTemplate(
      s.whatsappShippingUpdateTemplate || DEFAULT_WHATSAPP_TEMPLATES.whatsappShippingUpdateTemplate
    );
    setWhatsappEnquiryFollowUpTemplate(
      s.whatsappEnquiryFollowUpTemplate || DEFAULT_WHATSAPP_TEMPLATES.whatsappEnquiryFollowUpTemplate
    );
    setInstagramHandle(s.instagramHandle || '');
    setUpiVpa(s.upiVpa || '');
    setUpiMode(s.upiMode === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA');
    setMerchantCategoryCode(s.merchantCategoryCode || '');
    setUpiInstructions(
      s.upiInstructions ||
        'Pay using the UPI QR code or UPI ID below. After completing your payment, enter your 12-digit UPI reference. Our Bengaluru studio verifies payments against its bank records before packing.'
    );
    setMerchantName(s.merchantName || '');
    setMerchantQrUrl(s.merchantQrUrl || '');
    setIsMerchantConfirmed(Boolean(s.isMerchantConfirmed));
    setUpiEnabled(s.upiEnabled !== false);
    setBankTransferEnabled(Boolean(s.bankTransferEnabled));
    setCodEnabled(Boolean(s.codEnabled));
    setCodBlockedPincodesText(Array.isArray(s.codBlockedPincodes) ? s.codBlockedPincodes.join(', ') : '');
    setCodAllowedPincodesText(Array.isArray(s.codAllowedPincodes) ? s.codAllowedPincodes.join(', ') : '');
    setCodBlockedCategoryIds(Array.isArray(s.codBlockedCategoryIds) ? s.codBlockedCategoryIds : []);
    setCodRiskPhonesText(Array.isArray(s.codRiskPhones) ? s.codRiskPhones.join(', ') : '');
    setCodBlockCustomised(s.codBlockCustomised !== false);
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
    setTaxInvoiceCaConfirmed(Boolean(s.taxInvoiceCaConfirmed));
    setReceiptLegalTitle(s.receiptLegalTitle || 'Order Receipt');
    setReceiptFooterNote(
      s.receiptFooterNote ||
        'Thank you for choosing handcrafted artistry from NAVA Creations Bengaluru.'
    );
    setStudioGstin(s.studioGstin || '');
    setStudioAddress(s.studioAddress || 'Bengaluru, Karnataka, India');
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
    setOwnerAlertEmail(s.ownerAlertEmail || '');
    setOwnerAlertWhatsapp(s.ownerAlertWhatsapp || '');
    setAlertRetentionDays((s.alertRetentionDays ?? 30).toString());
    setAdminIdleTimeoutMinutes((s.adminIdleTimeoutMinutes ?? 30).toString());
    setAdminSessionMaxHours((s.adminSessionMaxHours ?? 12).toString());
    setRequire2faForApprovers(Boolean(s.require2faForApprovers));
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
    setStoreStatus(s.storeStatus || 'OPEN');
    setStorePausedMessage(s.storePausedMessage || '');
    setStoreResumeDate(s.storeResumeDate || '');
    setCashbackRatePct((s.cashbackRatePct ?? 5).toString());
    setCashbackMinOrderRupees(((s.cashbackMinOrderPaise ?? 349900) / 100).toString());
    setCashbackMaxPerOrderRupees(((s.cashbackMaxPerOrderPaise ?? 25000) / 100).toString());
    setAdSpendRupees(((s.adSpendPaise ?? 0) / 100).toString());
    setAssumptionPackagingRupees(((s.assumptionPackagingPaise ?? 6500) / 100).toString());
    setAssumptionShippingRupees(((s.assumptionShippingPaise ?? 12000) / 100).toString());
    setAssumptionReturnReservePct((s.assumptionReturnReservePct ?? 2).toString());
    setIsDirty(false);
  }, []);

  const fetchSettings = useCallback(async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch('/api/admin/settings', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data.messagingStatus) {
          setMessagingStatus(data.messagingStatus);
        }
        if (typeof data.actorRole === 'string') {
          setActorRole(data.actorRole);
        }
        applySettingsToForm(
          data.settings,
          data.activePaymentVersionNumber ?? data.settings?.activePaymentVersionNumber ?? null
        );
      } else {
        setErrorMessage('Failed to load studio settings.');
      }
    } catch (_e) {
      setErrorMessage('Network error loading studio settings.');
    } finally {
      setLoading(false);
    }
  }, [applySettingsToForm]);

  const fetchPaymentVersions = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/payment-config', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.versions)) {
          setPaymentVersions(data.versions);
        }
      }
    } catch {
      // Optional history list; ignore transient errors on mount
    }
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const param = new URLSearchParams(window.location.search).get('tab');
      if (
        param === 'payments' ||
        param === 'contact' ||
        param === 'shipping' ||
        param === 'alerts' ||
        param === 'gifting' ||
        param === 'security'
      ) {
        setActiveTab(param);
      }
    }
    fetchSettings();
    fetchPaymentVersions();
    fetch('/api/admin/catalog/categories')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.categories) setAvailableCategories(d.categories);
      })
      .catch(() => {});
    fetch('/api/admin/catalog/products?limit=50')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const items = Array.isArray(d?.items) ? d.items : Array.isArray(d?.products) ? d.products : [];
        const withCost = items.filter((p: { pricePaise?: number; costPricePaise?: number | null }) => p.pricePaise && p.costPricePaise != null);
        if (withCost.length > 0) {
          const avg =
            withCost.reduce(
              (acc: number, p: { pricePaise: number; costPricePaise: number }) =>
                acc + ((p.pricePaise - p.costPricePaise) / p.pricePaise) * 100,
              0
            ) / withCost.length;
          setAvgProductMarginPct(Number(avg.toFixed(1)));
        }
      })
      .catch(() => {});
  }, [fetchSettings, fetchPaymentVersions]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const buildDiffPayload = (fullPayload: Partial<StudioSettingsDto>): Partial<StudioSettingsDto> => {
    if (!settings) return fullPayload;
    const diff: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(fullPayload)) {
      const k = key as keyof StudioSettingsDto;
      if (JSON.stringify(settings[k]) !== JSON.stringify(val)) {
        diff[key] = val;
      }
    }
    if (diff.whatsappDisplay !== undefined && diff.supportPhone === undefined) {
      diff.supportPhone = diff.whatsappDisplay;
    }
    return diff as Partial<StudioSettingsDto>;
  };

  useEffect(() => {
    if (!pendingHighRiskPayload) return;
    setTimeout(() => modalPasswordRef.current?.focus(), 20);
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !saving) {
        setPendingHighRiskPayload(null);
        setHighRiskDiffs([]);
        setModalError(null);
        setIsConflictError(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingHighRiskPayload, saving]);

  const executeSettingsPatch = async (
    changedPayload: Partial<StudioSettingsDto>,
    opts?: {
      fromModal?: boolean;
      typedConfirm?: string;
      reasonText?: string;
      activatePayments?: boolean;
    }
  ) => {
    const bodyToSend: Record<string, unknown> = {
      ...changedPayload,
      ...(settings?.updatedAt ? { expectedUpdatedAt: settings.updatedAt } : {}),
      ...(activePaymentVersionNumber !== null
        ? { expectedPaymentVersionNumber: activePaymentVersionNumber }
        : {}),
    };
    if (opts?.typedConfirm) bodyToSend.confirmVpaOrBank = opts.typedConfirm;
    if (opts?.reasonText) bodyToSend.reason = opts.reasonText;
    if (opts?.activatePayments) bodyToSend.activateImmediately = true;

    const res = await fetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyToSend),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      applySettingsToForm(
        data.settings,
        data.activePaymentVersionNumber ?? data.settings?.activePaymentVersionNumber ?? null
      );
      fetchPaymentVersions();
      setPendingHighRiskPayload(null);
      setHighRiskDiffs([]);
      setReauthPassword('');
      setConfirmVpaOrBank('');
      setChangeReason('');
      setModalError(null);
      setIsConflictError(false);
      setActionMessage('Studio configuration updated successfully.');
      setTimeout(() => setActionMessage(null), 5000);
      return true;
    }

    const msg = data.message || data.error || 'Failed to save settings.';
    if (opts?.fromModal) {
      setModalError(msg);
      if (res.status === 409) setIsConflictError(true);
    } else {
      setErrorMessage(msg);
    }
    return false;
  };

  const handleConfirmHighRiskModal = async () => {
    if (!pendingHighRiskPayload) return;
    setModalError(null);
    setIsConflictError(false);

    if (!reauthPassword.trim()) {
      setModalError('Enter your admin password to confirm high-risk changes.');
      return;
    }

    const changedKeys = Object.keys(pendingHighRiskPayload);
    const upiChanged = changedKeys.includes('upiVpa');
    const bankDetailsChanged = changedKeys.some((k) =>
      [
        'bankTransferAccountName',
        'bankTransferAccountNumber',
        'bankTransferIfsc',
        'bankTransferBankName',
      ].includes(k)
    );
    const requiresTypedConfirm = upiChanged || bankDetailsChanged;

    if (requiresTypedConfirm) {
      const expectedTarget = upiChanged
        ? String(pendingHighRiskPayload.upiVpa || '').trim()
        : String(
            pendingHighRiskPayload.bankTransferAccountNumber ??
              settings?.bankTransferAccountNumber ??
              ''
          ).trim();
      if (!confirmVpaOrBank.trim() || confirmVpaOrBank.trim() !== expectedTarget) {
        setModalError(
          upiChanged
            ? `Typed confirmation does not match new UPI ID "${expectedTarget}".`
            : 'Typed confirmation does not match the bank account number.'
        );
        return;
      }
      if (changeReason.trim().length < 5) {
        setModalError('Please enter a brief reason (minimum 5 characters) for this payment change.');
        return;
      }
    }

    setSaving(true);
    try {
      const reauthRes = await fetch('/api/admin/reauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: reauthPassword }),
      });
      if (!reauthRes.ok) {
        const rd = await reauthRes.json().catch(() => ({}));
        setModalError(rd.message || rd.error || 'Incorrect admin password. Please try again.');
        return;
      }

      await executeSettingsPatch(pendingHighRiskPayload, {
        fromModal: true,
        typedConfirm: confirmVpaOrBank.trim() || undefined,
        reasonText: changeReason.trim() || undefined,
        activatePayments: requiresTypedConfirm,
      });
    } catch (_err) {
      setModalError('Network error while saving settings. Your edits have been preserved.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setActionMessage(null);
    setModalError(null);
    setIsConflictError(false);
    setSaving(true);

    try {
      const fullPayload: Partial<StudioSettingsDto> = {
        studioName: studioName.trim(),
        studioCity: studioCity.trim(),
        studioState: studioState.trim(),
        originStateCode: originStateCode.trim(),
        whatsappNumber: whatsappNumber.trim(),
        whatsappDisplay: whatsappDisplay.trim(),
        whatsappSecondaryNumber: whatsappSecondaryNumber.trim(),
        whatsappSecondaryDisplay: whatsappSecondaryDisplay.trim(),
        whatsappOrderConfirmTemplate: whatsappOrderConfirmTemplate.trim(),
        whatsappPaymentReminderTemplate: whatsappPaymentReminderTemplate.trim(),
        whatsappShippingUpdateTemplate: whatsappShippingUpdateTemplate.trim(),
        whatsappEnquiryFollowUpTemplate: whatsappEnquiryFollowUpTemplate.trim(),
        supportPhone: whatsappDisplay.trim(),
        instagramHandle: instagramHandle.trim(),
        upiVpa: upiVpa.trim(),
        upiMode,
        merchantCategoryCode: upiMode === 'VERIFIED_MERCHANT' ? merchantCategoryCode.trim() : '',
        upiInstructions: upiInstructions.trim(),
        merchantName: merchantName.trim(),
        merchantQrUrl: merchantQrUrl.trim(),
        isMerchantConfirmed,
        upiEnabled,
        bankTransferEnabled,
        codEnabled,
        codBlockedPincodes: codBlockedPincodesText.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean),
        codAllowedPincodes: codAllowedPincodesText.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean),
        codBlockedCategoryIds,
        codRiskPhones: codRiskPhonesText.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean),
        codBlockCustomised,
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
        taxInvoiceCaConfirmed,
        receiptLegalTitle: receiptLegalTitle.trim() || 'Order Receipt',
        receiptFooterNote: receiptFooterNote.trim(),
        studioGstin: studioGstin.trim().toUpperCase(),
        studioAddress: studioAddress.trim() || 'Bengaluru, Karnataka, India',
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
        ownerAlertEmail: ownerAlertEmail.trim(),
        ownerAlertWhatsapp: ownerAlertWhatsapp.trim(),
        alertRetentionDays: parseInt(alertRetentionDays, 10) || 30,
        adminIdleTimeoutMinutes: parseInt(adminIdleTimeoutMinutes, 10) || 30,
        adminSessionMaxHours: parseInt(adminSessionMaxHours, 10) || 12,
        require2faForApprovers,
        storeStatus,
        storePausedMessage: storePausedMessage.trim(),
        storeResumeDate: storeResumeDate.trim() || null,
        cashbackRatePct: parseFloat(cashbackRatePct) || 5,
        cashbackMinOrderPaise: Math.round((parseFloat(cashbackMinOrderRupees) || 0) * 100),
        cashbackMaxPerOrderPaise: Math.round((parseFloat(cashbackMaxPerOrderRupees) || 0) * 100),
        adSpendPaise: Math.round((parseFloat(adSpendRupees) || 0) * 100),
        assumptionPackagingPaise: Math.round((parseFloat(assumptionPackagingRupees) || 0) * 100),
        assumptionShippingPaise: Math.round((parseFloat(assumptionShippingRupees) || 0) * 100),
        assumptionReturnReservePct: parseFloat(assumptionReturnReservePct) || 0,
      };

      const changedPayload = buildDiffPayload(fullPayload);
      if (Object.keys(changedPayload).length === 0) {
        setIsDirty(false);
        setActionMessage('All settings are already saved.');
        setSaving(false);
        return;
      }

      const highRiskKeys: Array<keyof StudioSettingsDto> = [
        'upiVpa',
        'upiMode',
        'merchantCategoryCode',
        'upiInstructions',
        'merchantName',
        'merchantQrUrl',
        'bankTransferAccountName',
        'bankTransferAccountNumber',
        'bankTransferIfsc',
        'bankTransferBankName',
        'bankTransferThresholdPaise',
        'paymentApproverRoles',
        'isMerchantConfirmed',
        'upiEnabled',
        'bankTransferEnabled',
        'codEnabled',
        'codBlockedPincodes',
        'codAllowedPincodes',
        'codBlockedCategoryIds',
        'codRiskPhones',
        'codBlockCustomised',
        'ownerAlertEmail',
        'ownerAlertWhatsapp',
      ];
      const changedHighRisk: Array<{ key: string; label: string; oldVal: string; newVal: string }> = [];
      if (settings) {
        for (const k of highRiskKeys) {
          if (Object.prototype.hasOwnProperty.call(changedPayload, k)) {
            const rawOld = String(settings[k] ?? '');
            const rawNew = String(changedPayload[k] ?? '');
            const formatSensitive = (val: string) =>
              k === 'bankTransferAccountNumber' ? maskSensitiveAccountDigits(val) : val || '(empty)';
            changedHighRisk.push({
              key: String(k),
              label: HIGH_RISK_FIELD_LABELS[String(k)] || String(k),
              oldVal: formatSensitive(rawOld),
              newVal: formatSensitive(rawNew),
            });
          }
        }
      }

      if (changedHighRisk.length > 0) {
        setHighRiskDiffs(changedHighRisk);
        setPendingHighRiskPayload(changedPayload);
        setReauthPassword('');
        setConfirmVpaOrBank('');
        setChangeReason('');
        setModalError(null);
        setSaving(false);
        return;
      }

      await executeSettingsPatch(changedPayload, { fromModal: false });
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
    <div className="flex-1 w-full min-w-0 p-4 sm:p-6 md:p-8 max-w-6xl mx-auto space-y-6">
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

      <div className="flex flex-wrap gap-1.5 bg-white p-2 rounded-xl border border-stone-200" data-testid="settings-tab-bar" role="tablist" aria-label="Studio settings sections">
        {(
          [
            ['payments', 'Payments & UPI'],
            ['contact', 'Store & Contact'],
            ['shipping', 'Shipping & COD'],
            ['alerts', 'WhatsApp & Alerts'],
            ['gifting', 'Gifting & Policies'],
            ['security', 'Security'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={activeTab === key}
            data-testid={`settings-tab-${key}`}
            onClick={() => setActiveTab(key)}
            className={`px-3.5 py-2 rounded-lg text-[13px] font-semibold transition-colors min-h-[44px] ${
              activeTab === key
                ? 'bg-brand-maroon text-white shadow-sm'
                : 'text-stone-700 hover:bg-stone-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <form
        onSubmit={handleSaveSettings}
        onChange={() => setIsDirty(true)}
        className="space-y-6"
      >
        {/* Tab 1: Payments & UPI */}
        {activeTab === 'payments' && (
          <div className="space-y-6" data-testid="settings-panel-payments">
            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-serif text-base font-semibold text-stone-900 flex items-center gap-2">
                    <ShieldCheckIcon className="w-4 h-4 text-brand-maroon" />
                    Direct UPI Payments
                  </h2>
                  <p className="text-[13px] text-stone-600 mt-0.5">
                    Customers pay directly into your studio UPI account. Match credits against your bank statement before packing.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold border ${
                      isMerchantConfirmed
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                        : 'bg-amber-50 text-amber-900 border-amber-300'
                    }`}
                  >
                    {isMerchantConfirmed ? 'Live & Verified' : 'Awaiting ₹1 Test Verification'}
                  </span>
                  <span className="inline-flex items-center px-2.5 py-1 rounded text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                    Owner Sign-off Protected
                  </span>
                </div>
              </div>

              <div className="p-4 sm:p-6 space-y-5 text-[13px]">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="settings-upi-mode" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      Account Type
                    </label>
                    <select
                      id="settings-upi-mode"
                      data-testid="settings-upi-mode-select"
                      value={upiMode}
                      onChange={(e) =>
                        setUpiMode(e.target.value === 'VERIFIED_MERCHANT' ? 'VERIFIED_MERCHANT' : 'STANDARD_VPA')
                      }
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white focus:ring-1 focus:ring-brand-maroon outline-none"
                    >
                      <option value="STANDARD_VPA">Standard UPI ID</option>
                      <option value="VERIFIED_MERCHANT">Verified Merchant / Acquirer</option>
                    </select>
                    <span className="text-[13px] text-stone-600 mt-1 block">
                      Choose Standard UPI ID for regular bank or current-account handles, or Verified Merchant if your bank gave you an official merchant code.
                    </span>
                  </div>

                  {upiMode === 'VERIFIED_MERCHANT' && (
                    <div>
                      <label htmlFor="settings-upi-mcc" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                        Merchant Category Code (4 digits)
                      </label>
                      <input
                        id="settings-upi-mcc"
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        value={merchantCategoryCode}
                        onChange={(e) => setMerchantCategoryCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="5944"
                        className="w-full min-h-[44px] text-base sm:text-[13px] font-mono border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                      />
                      <span className="text-[13px] text-stone-600 mt-1 block">
                        4-digit merchant classification code provided by your acquirer (optional).
                      </span>
                    </div>
                  )}

                  <div>
                    <label htmlFor="settings-upi-id" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      UPI ID *
                    </label>
                    <input
                      id="settings-upi-id"
                      type="text"
                      required
                      value={upiVpa}
                      onChange={(e) => setUpiVpa(e.target.value)}
                      placeholder="studio@bankupi"
                      data-testid="admin-upi-vpa-input"
                      className="w-full min-h-[44px] text-base sm:text-[13px] font-mono border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                    />
                    <span className="text-[13px] text-stone-600 mt-1 block">
                      Customers pay directly into your studio UPI account. Order-locked QR codes generate automatically at checkout.
                    </span>
                  </div>

                  <div>
                    <label htmlFor="settings-merchant-name" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      Account Holder Name *
                    </label>
                    <input
                      id="settings-merchant-name"
                      type="text"
                      required
                      value={merchantName}
                      onChange={(e) => setMerchantName(e.target.value)}
                      placeholder="NAVA CREATIONS"
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                    />
                    <span className="text-[13px] text-stone-600 mt-1 block">
                      Business name customers see in GPay, PhonePe, or Paytm when paying.
                    </span>
                  </div>
                </div>

                <div>
                  <label htmlFor="settings-upi-instructions" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Customer Payment Instructions
                  </label>
                  <textarea
                    id="settings-upi-instructions"
                    rows={2}
                    value={upiInstructions}
                    onChange={(e) => setUpiInstructions(e.target.value)}
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                  <span className="text-[13px] text-stone-600 mt-1 block">
                    Shown on the order payment page below the QR code and UPI ID copy buttons.
                  </span>
                </div>

                <div>
                  <label htmlFor="settings-merchant-qr" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Static QR Backup Image Link (Optional)
                  </label>
                  <input
                    id="settings-merchant-qr"
                    type="text"
                    value={merchantQrUrl}
                    onChange={(e) => setMerchantQrUrl(e.target.value)}
                    placeholder="Leave blank to use automatic order-locked QR codes"
                    className="w-full min-h-[44px] text-base sm:text-[13px] font-mono border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                  <span className="text-[13px] text-stone-600 mt-1 block">
                    Checkout creates a fresh QR code with the exact order total and reference automatically. Only add a static image link if needed as a backup.
                  </span>
                  {merchantQrUrl.trim() && (
                    <div className="mt-2 p-2.5 rounded border border-amber-300 bg-amber-50 text-amber-900 text-[13px]">
                      Note: Static QR images do not pre-fill the order amount or reference. Keep this blank for everyday studio orders.
                    </div>
                  )}
                </div>

                <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 flex items-start gap-3">
                  <input
                    type="checkbox"
                    id="isMerchantConfirmed"
                    checked={isMerchantConfirmed}
                    onChange={(e) => setIsMerchantConfirmed(e.target.checked)}
                    className="mt-0.5 h-5 w-5 rounded border-stone-300 text-brand-maroon focus:ring-brand-maroon cursor-pointer"
                  />
                  <div className="text-[13px]">
                    <label htmlFor="isMerchantConfirmed" className="font-semibold text-stone-900 cursor-pointer block">
                      Studio UPI Account Verified
                    </label>
                    <p className="text-stone-600 mt-0.5 leading-relaxed">
                      Tick this after completing a ₹1 test transfer and confirming the credit appears in the studio bank statement.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-stone-100">
                  <div>
                    <label htmlFor="settings-payment-window" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      UPI Payment Hold Window (Min)
                    </label>
                    <input
                      id="settings-payment-window"
                      type="number"
                      min="5"
                      max="30"
                      data-testid="settings-payment-window-input"
                      value={paymentWindowMinutes}
                      onChange={(e) => setPaymentWindowMinutes(e.target.value)}
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-already-paid-delay" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      Already-Paid Prompt Delay (Sec)
                    </label>
                    <input
                      id="settings-already-paid-delay"
                      type="number"
                      min="0"
                      max="600"
                      data-testid="settings-already-paid-delay-input"
                      value={alreadyPaidDelaySeconds}
                      onChange={(e) => setAlreadyPaidDelaySeconds(e.target.value)}
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-upi-limit" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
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
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-under-review-eta" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      Verification ETA Copy
                    </label>
                    <input
                      id="settings-under-review-eta"
                      type="text"
                      data-testid="settings-under-review-eta-input"
                      value={underReviewEtaText}
                      onChange={(e) => setUnderReviewEtaText(e.target.value)}
                      placeholder="2 to 4 business hours"
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                    />
                  </div>
                </div>

                {/* Collapsible UPI Version History */}
                <div className="border border-stone-200 rounded-lg overflow-hidden">
                  <button
                    type="button"
                    data-testid="settings-payment-history-toggle"
                    aria-expanded={paymentHistoryOpen}
                    onClick={() => setPaymentHistoryOpen((v) => !v)}
                    className="w-full min-h-[44px] px-4 py-2.5 bg-stone-50 hover:bg-stone-100 flex items-center justify-between text-left text-[13px] font-semibold text-stone-900 transition-colors"
                  >
                    <span>
                      UPI Version History ({paymentVersions.length} {paymentVersions.length === 1 ? 'version' : 'versions'})
                    </span>
                    <span className="text-brand-maroon text-xs font-semibold">
                      {paymentHistoryOpen ? 'Hide History' : 'View History'}
                    </span>
                  </button>
                  {paymentHistoryOpen && (
                    <div data-testid="payment-version-history-panel" className="p-4 bg-white border-t border-stone-200 space-y-2.5">
                      <p className="text-[13px] text-stone-600">
                        Previous studio orders keep the exact UPI snapshot created at checkout. Only new orders receive the latest active UPI ID.
                      </p>
                      {paymentVersions.length === 0 ? (
                        <p className="text-[13px] text-stone-500">No historical payment versions recorded yet.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[13px] border-collapse">
                            <thead>
                              <tr className="border-b border-stone-200 text-stone-600">
                                <th className="py-2 pr-3 font-semibold">Version</th>
                                <th className="py-2 pr-3 font-semibold">UPI ID</th>
                                <th className="py-2 pr-3 font-semibold">Account Type</th>
                                <th className="py-2 pr-3 font-semibold">Status</th>
                                <th className="py-2 font-semibold">Updated (IST)</th>
                              </tr>
                            </thead>
                            <tbody>
                              {paymentVersions.map((v) => (
                                <tr key={v.id} className="border-b border-stone-100 last:border-b-0">
                                  <td className="py-2 pr-3 font-semibold text-stone-900">v{v.versionNumber}</td>
                                  <td className="py-2 pr-3 font-mono text-stone-800">{v.upiVpa}</td>
                                  <td className="py-2 pr-3 text-stone-700">
                                    {v.upiMode === 'VERIFIED_MERCHANT' ? 'Verified Merchant' : 'Standard UPI ID'}
                                  </td>
                                  <td className="py-2 pr-3 text-stone-800">{humanizePaymentStatus(v.status)}</td>
                                  <td className="py-2 text-stone-600">
                                    {new Date(v.createdAt).toLocaleString('en-IN', {
                                      timeZone: 'Asia/Kolkata',
                                      dateStyle: 'medium',
                                      timeStyle: 'short',
                                    })}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Enabled Checkout Methods & Direct Bank Transfer */}
            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Enabled Payment Methods &amp; Direct Bank Transfer
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Choose which prepaid options appear at checkout. Manage Cash on Delivery rules in Shipping &amp; COD.
                </p>
              </div>
              <div className="p-4 sm:p-6 space-y-4 text-[13px]">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <label className="flex items-center gap-2.5 min-h-[44px] p-3 rounded-lg border border-stone-200 bg-stone-50 text-[13px] text-stone-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={upiEnabled}
                      onChange={(e) => setUpiEnabled(e.target.checked)}
                      className="h-4 w-4 rounded text-brand-maroon"
                    />
                    <span className="font-medium">Enable UPI QR Payment</span>
                  </label>
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2.5 min-h-[44px] p-3 rounded-lg border border-stone-200 bg-stone-50 text-[13px] text-stone-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bankTransferEnabled}
                        data-testid="bank-transfer-enabled-checkbox"
                        onChange={(e) => setBankTransferEnabled(e.target.checked)}
                        className="h-4 w-4 rounded text-brand-maroon"
                      />
                      <span className="font-medium">Enable Direct Bank Transfer (NEFT / RTGS)</span>
                    </label>
                    {(!bankTransferBankName.trim() ||
                      !bankTransferAccountNumber.trim() ||
                      !/^[A-Z]{4}0[A-Z0-9]{6}$/i.test(bankTransferIfsc.trim())) && (
                      <p
                        data-testid="bank-transfer-incomplete-warning"
                        className="text-[13px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-3 py-1.5"
                      >
                        Add Bank Name, Account Number, and valid IFSC below before enabling Bank Transfer.
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-5 gap-3 p-4 bg-stone-50 rounded-lg border border-stone-200">
                  <div>
                    <label htmlFor="settings-bank-threshold" className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                      Threshold (₹)
                    </label>
                    <input
                      id="settings-bank-threshold"
                      type="number"
                      min="0"
                      step="500"
                      data-testid="settings-bank-threshold-input"
                      value={bankTransferThresholdRupees}
                      onChange={(e) => setBankTransferThresholdRupees(e.target.value)}
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-2.5 py-2 bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-bank-holder" className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                      Bank Account Name
                    </label>
                    <input
                      id="settings-bank-holder"
                      type="text"
                      value={bankTransferAccountName}
                      onChange={(e) => setBankTransferAccountName(e.target.value)}
                      placeholder="NAVA CREATIONS"
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-2.5 py-2 bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-bank-name" className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                      Bank Name
                    </label>
                    <input
                      id="settings-bank-name"
                      type="text"
                      value={bankTransferBankName}
                      onChange={(e) => setBankTransferBankName(e.target.value)}
                      placeholder="Configured bank name"
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-2.5 py-2 bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-bank-acc" className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                      Current Account No.
                    </label>
                    <input
                      id="settings-bank-acc"
                      type="text"
                      value={bankTransferAccountNumber}
                      onChange={(e) => setBankTransferAccountNumber(e.target.value)}
                      placeholder="Set for NEFT quotes"
                      className="w-full min-h-[44px] text-base sm:text-[13px] font-mono border border-stone-300 rounded px-2.5 py-2 bg-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-bank-ifsc" className="block text-xs font-semibold text-stone-700 uppercase mb-1">
                      IFSC Code
                    </label>
                    <input
                      id="settings-bank-ifsc"
                      type="text"
                      value={bankTransferIfsc}
                      onChange={(e) => setBankTransferIfsc(e.target.value.toUpperCase())}
                      placeholder="HDFC000..."
                      className="w-full min-h-[44px] text-base sm:text-[13px] font-mono border border-stone-300 rounded px-2.5 py-2 bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: Store & Contact */}
        {activeTab === 'contact' && (
          <div className="space-y-6" data-testid="settings-panel-contact">
            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Store Status Switch
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Temporarily pause checkout and quote acceptance while keeping catalogue browsing and enquiries open.
                </p>
              </div>
              <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
                <div>
                  <label htmlFor="settings-store-status" className="block font-semibold text-stone-700 mb-1">
                    Store Status
                  </label>
                  <select
                    id="settings-store-status"
                    data-testid="settings-store-status"
                    value={storeStatus}
                    onChange={(e) => {
                      setStoreStatus(e.target.value as 'OPEN' | 'PAUSED');
                      setIsDirty(true);
                    }}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  >
                    <option value="OPEN">Open (Accepting Orders)</option>
                    <option value="PAUSED">Paused (Browsing Only)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="settings-resume-date" className="block font-semibold text-stone-700 mb-1">
                    Resume Date (optional)
                  </label>
                  <input
                    id="settings-resume-date"
                    type="date"
                    value={storeResumeDate}
                    onChange={(e) => setStoreResumeDate(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="settings-paused-message" className="block font-semibold text-stone-700 mb-1">
                    Store Paused Banner Message
                  </label>
                  <input
                    id="settings-paused-message"
                    type="text"
                    value={storePausedMessage}
                    onChange={(e) => setStorePausedMessage(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Atelier Identity &amp; Dispatch Origin
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Legal studio details and GST registration status shown on packing slips and customer documents.
                </p>
              </div>
              <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-4 gap-4">
                <div className="md:col-span-2">
                  <label htmlFor="settings-studio-name" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Studio Brand Name *
                  </label>
                  <input
                    id="settings-studio-name"
                    type="text"
                    required
                    value={studioName}
                    onChange={(e) => setStudioName(e.target.value)}
                    placeholder="NAVA CREATIONS"
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="settings-studio-city" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Origin City
                  </label>
                  <input
                    id="settings-studio-city"
                    type="text"
                    value={studioCity}
                    onChange={(e) => setStudioCity(e.target.value)}
                    placeholder="Bengaluru"
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    State &amp; Code
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      aria-label="Studio state"
                      value={studioState}
                      onChange={(e) => setStudioState(e.target.value)}
                      placeholder="Karnataka"
                      className="w-2/3 min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                    />
                    <input
                      type="text"
                      aria-label="GST state code"
                      value={originStateCode}
                      onChange={(e) => setOriginStateCode(e.target.value)}
                      placeholder="29"
                      title="GST State Code"
                      className="w-1/3 min-h-[44px] text-base sm:text-[13px] font-mono text-center border border-stone-300 rounded px-2 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                    />
                  </div>
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="settings-gst-status" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    GST Registration Status
                  </label>
                  <select
                    id="settings-gst-status"
                    data-testid="settings-gst-status-select"
                    value={gstStatus}
                    onChange={(e) => setGstStatus(e.target.value as 'none' | 'composition' | 'regular')}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  >
                    <option value="none">Unregistered / Non-GST (Order Receipt Only)</option>
                    <option value="composition">Composition Scheme (Bill of Supply)</option>
                    <option value="regular">Regular GST Registered</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Customer Concierge &amp; Social Channels
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Single-source contact numbers used by WhatsApp enquiry links, storefront footers, and order updates.
                </p>
              </div>
              <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="settings-wa-digits" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    WhatsApp Digits (with country code) *
                  </label>
                  <input
                    id="settings-wa-digits"
                    type="text"
                    required
                    value={whatsappNumber}
                    onChange={(e) => setWhatsappNumber(e.target.value)}
                    placeholder="919876543210"
                    className="w-full min-h-[44px] text-base sm:text-[13px] font-mono border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                  <span className="text-[13px] text-stone-600 mt-1 block">
                    Digits only, e.g. 919876543210.
                  </span>
                </div>
                <div>
                  <label htmlFor="settings-wa-display" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    WhatsApp Display Format
                  </label>
                  <input
                    id="settings-wa-display"
                    type="text"
                    value={whatsappDisplay}
                    onChange={(e) => setWhatsappDisplay(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                  <span className="text-[13px] text-stone-600 mt-1 block">
                    Formatted text shown in header and footer.
                  </span>
                </div>
                <div>
                  <label htmlFor="settings-ig-handle" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Instagram Handle
                  </label>
                  <input
                    id="settings-ig-handle"
                    type="text"
                    value={instagramHandle}
                    onChange={(e) => setInstagramHandle(e.target.value)}
                    placeholder="@navacreations"
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                </div>
                <div className="md:col-span-3 pt-2 border-t border-stone-100">
                  <label className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Secondary WhatsApp / Bridal Desk Number &amp; Display
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      aria-label="Secondary WhatsApp digits"
                      value={whatsappSecondaryNumber}
                      onChange={(e) => setWhatsappSecondaryNumber(e.target.value)}
                      placeholder="916361200493"
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-[13px] font-mono border border-stone-300 rounded bg-white"
                    />
                    <input
                      type="text"
                      aria-label="Secondary WhatsApp display"
                      value={whatsappSecondaryDisplay}
                      onChange={(e) => setWhatsappSecondaryDisplay(e.target.value)}
                      placeholder="+91 63612 00493"
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded bg-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Shipping & COD */}
        {activeTab === 'shipping' && (
          <div className="space-y-6" data-testid="settings-panel-shipping">
            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Shipping Rates, Lead Time &amp; Order Caps
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Control courier fees, standard dispatch timelines, return window, and retail line caps.
                </p>
              </div>
              <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
                <div>
                  <label htmlFor="settings-free-shipping" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Free Shipping Threshold (₹) *
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs text-stone-500">₹</span>
                    <input
                      id="settings-free-shipping"
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={freeShippingThresholdRupees}
                      onChange={(e) => setFreeShippingThresholdRupees(e.target.value)}
                      placeholder="1999"
                      className="w-full min-h-[44px] text-base sm:text-[13px] pl-7 pr-3 py-2 border border-stone-300 rounded focus:ring-1 focus:ring-brand-maroon outline-none"
                    />
                  </div>
                  <span className="text-[13px] text-stone-600 mt-1 block">
                    Orders above this subtotal receive free standard delivery.
                  </span>
                </div>

                <div>
                  <label htmlFor="settings-standard-shipping" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Standard Shipping Fee (₹)
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs text-stone-500">₹</span>
                    <input
                      id="settings-standard-shipping"
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={standardShippingFeeRupees}
                      onChange={(e) => setStandardShippingFeeRupees(e.target.value)}
                      placeholder="150"
                      className="w-full min-h-[44px] text-base sm:text-[13px] pl-7 pr-3 py-2 border border-stone-300 rounded focus:ring-1 focus:ring-brand-maroon outline-none"
                    />
                  </div>
                  <span className="text-[13px] text-stone-600 mt-1 block">
                    Flat delivery fee below the free-shipping threshold.
                  </span>
                </div>

                <div>
                  <label htmlFor="settings-lead-time" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Standard Dispatch Lead Time (Days)
                  </label>
                  <input
                    id="settings-lead-time"
                    type="number"
                    min="1"
                    max="30"
                    data-testid="settings-lead-time-input"
                    value={standardLeadTimeDays}
                    onChange={(e) => setStandardLeadTimeDays(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>

                <div>
                  <label htmlFor="settings-return-window" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Size Exchange / Return Window (Days)
                  </label>
                  <input
                    id="settings-return-window"
                    type="number"
                    min="0"
                    max="30"
                    data-testid="settings-return-window-input"
                    value={returnWindowDays}
                    onChange={(e) => setReturnWindowDays(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>

                <div>
                  <label htmlFor="settings-max-qty" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Max Direct Qty Per Line (Retail Cap)
                  </label>
                  <input
                    id="settings-max-qty"
                    type="number"
                    min="1"
                    max="100"
                    data-testid="settings-max-qty-input"
                    value={maxDirectQtyPerLine}
                    onChange={(e) => setMaxDirectQtyPerLine(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Cash on Delivery (COD) Rules
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Control COD eligibility, courier charges, OTP checks, and pincode or category restrictions.
                </p>
              </div>
              <div className="p-4 sm:p-6 space-y-5 text-[13px]">
                <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 flex items-center justify-between gap-4">
                  <div>
                    <span className="font-semibold text-stone-900 block">
                      Enable Cash on Delivery (COD) Checkout Option
                    </span>
                    <span className="text-[13px] text-stone-600 block mt-0.5">
                      When enabled, eligible orders up to the COD limit can choose Cash on Delivery at checkout.
                    </span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer flex-shrink-0">
                    <input
                      type="checkbox"
                      aria-label="Enable Cash on Delivery"
                      checked={codEnabled}
                      onChange={(e) => setCodEnabled(e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-stone-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-stone-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="settings-cod-surcharge" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      COD Courier Surcharge (₹)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs text-stone-500">₹</span>
                      <input
                        id="settings-cod-surcharge"
                        type="number"
                        min="0"
                        step="1"
                        value={codCourierChargeRupees}
                        onChange={(e) => setCodCourierChargeRupees(e.target.value)}
                        placeholder="90"
                        className="w-full min-h-[44px] text-base sm:text-[13px] pl-7 pr-3 py-2 border border-stone-300 rounded focus:ring-1 focus:ring-brand-maroon outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="settings-cod-ceiling" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      COD Maximum Order Ceiling (₹)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs text-stone-500">₹</span>
                      <input
                        id="settings-cod-ceiling"
                        type="number"
                        min="0"
                        step="1"
                        value={codMaxRupees}
                        onChange={(e) => setCodMaxRupees(e.target.value)}
                        placeholder="5000"
                        className="w-full min-h-[44px] text-base sm:text-[13px] pl-7 pr-3 py-2 border border-stone-300 rounded focus:ring-1 focus:ring-brand-maroon outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="settings-cod-otp-threshold" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      COD OTP Safeguard Threshold (₹)
                    </label>
                    <input
                      id="settings-cod-otp-threshold"
                      type="number"
                      min="0"
                      step="100"
                      data-testid="settings-cod-otp-threshold-input"
                      value={codOtpThresholdRupees}
                      onChange={(e) => setCodOtpThresholdRupees(e.target.value)}
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2.5 min-h-[44px] text-[13px] text-stone-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={codBlockCustomised}
                    onChange={(e) => setCodBlockCustomised(e.target.checked)}
                    className="h-4 w-4 rounded text-brand-maroon"
                  />
                  <span>Block COD for Made-to-Order / Customised items</span>
                </label>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      COD Blocked Pincodes (comma-separated 6-digit)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        data-testid="settings-cod-blocked-pincodes"
                        value={codBlockedPincodesText}
                        onChange={(e) => setCodBlockedPincodesText(e.target.value)}
                        placeholder="560099, 110001"
                        className="flex-1 min-h-[44px] px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded bg-white"
                      />
                      <label className="min-h-[44px] px-3 py-2 inline-flex items-center bg-stone-100 border border-stone-300 rounded text-xs font-semibold cursor-pointer">
                        CSV
                        <input
                          type="file"
                          accept=".csv,.txt"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const txt = await f.text();
                            const pins = txt.match(/\b\d{6}\b/g) || [];
                            setCodBlockedPincodesText(Array.from(new Set(pins)).join(', '));
                            setIsDirty(true);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-700 mb-1">
                      COD Allowed Pincodes (optional allowlist, 6-digit)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        data-testid="settings-cod-allowed-pincodes"
                        value={codAllowedPincodesText}
                        onChange={(e) => setCodAllowedPincodesText(e.target.value)}
                        placeholder="Leave empty to allow all non-blocked"
                        className="flex-1 min-h-[44px] px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded bg-white"
                      />
                      <label className="min-h-[44px] px-3 py-2 inline-flex items-center bg-stone-100 border border-stone-300 rounded text-xs font-semibold cursor-pointer">
                        CSV
                        <input
                          type="file"
                          accept=".csv,.txt"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const txt = await f.text();
                            const pins = txt.match(/\b\d{6}\b/g) || [];
                            setCodAllowedPincodesText(Array.from(new Set(pins)).join(', '));
                            setIsDirty(true);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700 mb-1">
                    Block COD by Category
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {availableCategories.map((cat) => {
                      const checked = codBlockedCategoryIds.includes(cat.id);
                      return (
                        <label
                          key={cat.id}
                          className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1.5 bg-stone-50 border border-stone-200 rounded text-[13px] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setIsDirty(true);
                              setCodBlockedCategoryIds((prev) =>
                                e.target.checked ? [...prev, cat.id] : prev.filter((id) => id !== cat.id)
                              );
                            }}
                          />
                          <span>{cat.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label htmlFor="settings-cod-risk-phones" className="block text-xs font-semibold text-stone-700 mb-1">
                    COD Risk Phone Numbers (internal, comma-separated)
                  </label>
                  <input
                    id="settings-cod-risk-phones"
                    type="text"
                    value={codRiskPhonesText}
                    onChange={(e) => setCodRiskPhonesText(e.target.value)}
                    placeholder="9876500001"
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded bg-white"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: WhatsApp & Alerts */}
        {activeTab === 'alerts' && (
          <div className="space-y-6" data-testid="settings-panel-alerts">
            {messagingStatus && (
              <div
                className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden"
                data-testid="messaging-channel-status-card"
              >
                <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                  <h2 className="font-serif text-base font-semibold text-stone-900">
                    Customer Messaging Channels (Environment Status)
                  </h2>
                  <p className="text-[13px] text-stone-600 mt-0.5">
                    Reflects server environment credentials honestly. Unconfigured channels record as skipped and never fabricate delivery.
                  </p>
                </div>
                <div className="p-4 sm:p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-[13px]">
                    <div className="p-3.5 rounded-lg border border-stone-200 bg-stone-50/60 space-y-1.5" data-testid="channel-status-email">
                      <div className="font-semibold text-stone-900">Customer &amp; Owner Email</div>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          messagingStatus.emailConfigured
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {messagingStatus.emailConfigured
                          ? `Configured (${messagingStatus.emailProvider})`
                          : 'Not Configured — Preview Logged Only'}
                      </span>
                      <p className="text-[13px] text-stone-600">
                        Supports Resend, Brevo, or SMTP.
                      </p>
                    </div>

                    <div className="p-3.5 rounded-lg border border-stone-200 bg-stone-50/60 space-y-1.5" data-testid="channel-status-telegram">
                      <div className="font-semibold text-stone-900">Owner Telegram Push</div>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          messagingStatus.telegramConfigured
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {messagingStatus.telegramConfigured
                          ? `Configured (${messagingStatus.telegramChatCount || 1} chat${(messagingStatus.telegramChatCount || 1) === 1 ? '' : 's'})`
                          : 'Not Configured'}
                      </span>
                      <p className="text-[13px] text-stone-600">
                        Instant zero-PII studio alerts. Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in server env.
                      </p>
                    </div>

                    <div className="p-3.5 rounded-lg border border-stone-200 bg-stone-50/60 space-y-1.5" data-testid="channel-status-whatsapp">
                      <div className="font-semibold text-stone-900">WhatsApp Cloud API</div>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          messagingStatus.whatsappCloudConfigured
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {messagingStatus.whatsappCloudConfigured
                          ? 'Configured (Meta Cloud API)'
                          : 'Not Configured — Manual Quick-Send Active'}
                      </span>
                      <p className="text-[13px] text-stone-600">
                        1-tap studio WhatsApp buttons in Orders &amp; Payments remain ready anytime.
                      </p>
                    </div>

                    <div className="p-3.5 rounded-lg border border-stone-200 bg-stone-50/60 space-y-1.5" data-testid="channel-status-sms">
                      <div className="font-semibold text-stone-900">India DLT SMS</div>
                      <span
                        className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                          messagingStatus.dltSmsConfigured
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {messagingStatus.dltSmsConfigured
                          ? `Configured (${messagingStatus.smsProvider})`
                          : 'Not Configured — Skipped Until DLT Set'}
                      </span>
                      <p className="text-[13px] text-stone-600">
                        Requires registered Entity ID, Header &amp; approved DLT templates.
                      </p>
                    </div>
                  </div>

                  {(actorRole === 'SUPER_ADMIN' || actorRole === 'STORE_MANAGER') && (
                    <div className="pt-3 border-t border-stone-200 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={testAlertBusy !== null}
                          data-testid="send-test-email-alert-btn"
                          onClick={async () => {
                            setTestAlertBusy('EMAIL');
                            setTestAlertFeedback(null);
                            try {
                              const res = await fetch('/api/admin/settings/test-alert', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ channel: 'EMAIL' }),
                              });
                              const data = await res.json().catch(() => ({}));
                              setTestAlertFeedback({
                                type: res.ok ? 'ok' : 'err',
                                text: data.message || data.error || 'Could not send test email alert.',
                              });
                            } catch {
                              setTestAlertFeedback({ type: 'err', text: 'Network error sending test email alert.' });
                            } finally {
                              setTestAlertBusy(null);
                            }
                          }}
                          className="px-4 py-2 min-h-[44px] rounded-lg border border-stone-300 bg-white hover:border-brand-maroon text-[13px] font-semibold text-stone-800 disabled:opacity-50 transition-colors"
                        >
                          {testAlertBusy === 'EMAIL' ? 'Sending Test Email...' : 'Send Test Email Alert'}
                        </button>
                        <button
                          type="button"
                          disabled={testAlertBusy !== null}
                          data-testid="send-test-telegram-alert-btn"
                          onClick={async () => {
                            setTestAlertBusy('TELEGRAM');
                            setTestAlertFeedback(null);
                            try {
                              const res = await fetch('/api/admin/settings/test-alert', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ channel: 'TELEGRAM' }),
                              });
                              const data = await res.json().catch(() => ({}));
                              setTestAlertFeedback({
                                type: res.ok ? 'ok' : 'err',
                                text: data.message || data.error || 'Could not send test Telegram alert.',
                              });
                            } catch {
                              setTestAlertFeedback({ type: 'err', text: 'Network error sending test Telegram alert.' });
                            } finally {
                              setTestAlertBusy(null);
                            }
                          }}
                          className="px-4 py-2 min-h-[44px] rounded-lg bg-brand-maroon hover:bg-brand-deepMaroon text-[13px] font-semibold text-white disabled:opacity-50 transition-colors"
                        >
                          {testAlertBusy === 'TELEGRAM' ? 'Sending Test Telegram...' : 'Send Test Telegram Alert'}
                        </button>
                      </div>
                      {testAlertFeedback && (
                        <div
                          role="status"
                          data-testid="test-alert-feedback"
                          className={`px-3.5 py-2.5 rounded-lg border text-[13px] ${
                            testAlertFeedback.type === 'err'
                              ? 'bg-red-50 border-red-200 text-red-900'
                              : 'bg-amber-50 border-amber-200 text-stone-900'
                          }`}
                        >
                          {testAlertFeedback.text}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Owner Alerts &amp; Daily Summary
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Studio Owner only. Used for UPI or bank account change alerts, new-device sign-in alerts, notification retention, and daily 09:00 IST summaries.
                </p>
              </div>
              <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="settings-owner-alert-email" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Owner Alert Email
                  </label>
                  <input
                    id="settings-owner-alert-email"
                    type="email"
                    value={ownerAlertEmail}
                    onChange={(e) => setOwnerAlertEmail(e.target.value)}
                    placeholder="owner@navacreations.com"
                    data-testid="owner-alert-email-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 min-h-[44px]"
                  />
                </div>
                <div>
                  <label htmlFor="settings-owner-alert-wa" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Owner Alert WhatsApp Number
                  </label>
                  <input
                    id="settings-owner-alert-wa"
                    type="tel"
                    value={ownerAlertWhatsapp}
                    onChange={(e) => setOwnerAlertWhatsapp(e.target.value)}
                    placeholder="+919876543210"
                    data-testid="owner-alert-whatsapp-input"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 min-h-[44px]"
                  />
                </div>
                <div>
                  <label htmlFor="settings-alert-retention" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Read Alert Retention (Days, 7–365)
                  </label>
                  <input
                    id="settings-alert-retention"
                    type="number"
                    min={7}
                    max={365}
                    value={alertRetentionDays}
                    onChange={(e) => setAlertRetentionDays(e.target.value)}
                    data-testid="settings-alert-retention-days"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 min-h-[44px]"
                  />
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-4 sm:p-6 space-y-4" data-testid="whatsapp-templates-section">
              <div>
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  WhatsApp Concierge Templates
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Used by one-click WhatsApp links in Orders &amp; Enquiries. Placeholders: {'{customerName}'}, {'{orderNumber}'}, {'{total}'}, {'{tracking}'}, {'{enquiryNumber}'}.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="wa-order-confirm" className="block text-xs font-semibold text-stone-700 mb-1">
                    Order Confirmation Template
                  </label>
                  <textarea
                    id="wa-order-confirm"
                    rows={2}
                    value={whatsappOrderConfirmTemplate}
                    onChange={(e) => setWhatsappOrderConfirmTemplate(e.target.value)}
                    data-testid="wa-template-order-confirm"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="wa-payment-reminder" className="block text-xs font-semibold text-stone-700 mb-1">
                    Payment Reminder Template
                  </label>
                  <textarea
                    id="wa-payment-reminder"
                    rows={2}
                    value={whatsappPaymentReminderTemplate}
                    onChange={(e) => setWhatsappPaymentReminderTemplate(e.target.value)}
                    data-testid="wa-template-payment-reminder"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="wa-shipping-update" className="block text-xs font-semibold text-stone-700 mb-1">
                    Shipping &amp; Tracking Update Template
                  </label>
                  <textarea
                    id="wa-shipping-update"
                    rows={2}
                    value={whatsappShippingUpdateTemplate}
                    onChange={(e) => setWhatsappShippingUpdateTemplate(e.target.value)}
                    data-testid="wa-template-shipping-update"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="wa-enquiry-followup" className="block text-xs font-semibold text-stone-700 mb-1">
                    Enquiry Follow-Up Template
                  </label>
                  <textarea
                    id="wa-enquiry-followup"
                    rows={2}
                    value={whatsappEnquiryFollowUpTemplate}
                    onChange={(e) => setWhatsappEnquiryFollowUpTemplate(e.target.value)}
                    data-testid="wa-template-enquiry-followup"
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 5: Gifting & Policies */}
        {activeTab === 'gifting' && (
          <div className="space-y-6" data-testid="settings-panel-gifting">
            <div
              data-testid="admin-gifting-bulk-card"
              className="p-4 sm:p-6 bg-white rounded-xl border border-brand-sand shadow-sm space-y-4"
            >
              <div className="border-b border-stone-200 pb-3">
                <h2 className="font-serif text-base font-bold text-stone-900">
                  Gifting and Bulk Orders
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Configure corporate and event gifting minimums, volume discount tiers, and quote validity. Changes reflect immediately on /corporate-gifting and product pages.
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
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-[13px] text-stone-600">Bounds: 2 – 100 sets</span>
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
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-[13px] text-stone-600">Bounds: 1% – 40%</span>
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
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-[13px] text-stone-600">Bounds: &gt; Tier 1 – 250 sets</span>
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
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-[13px] text-stone-600">Bounds: &ge; Tier 1 – 50%</span>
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
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-[13px] text-stone-600">Bounds: &gt; Tier 2 – 500 sets</span>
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
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-[13px] text-stone-600">Bounds: &ge; Tier 2 – 60%</span>
                  {avgProductMarginPct !== null &&
                    Math.max(
                      Number(bulkTier1DiscountPct) || 0,
                      Number(bulkTier2DiscountPct) || 0,
                      Number(bulkTier3DiscountPct) || 0
                    ) >= avgProductMarginPct && (
                      <div
                        data-testid="bulk-margin-warning"
                        className="mt-1.5 p-2 rounded bg-amber-50 border border-amber-300 text-amber-950 text-[13px] font-medium"
                      >
                        Warning: Max bulk discount exceeds average product margin ({avgProductMarginPct}%).
                      </div>
                    )}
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
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-[13px] text-stone-600">Bounds: ₹0 – ₹1,00,000</span>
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
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                  <span className="text-[13px] text-stone-600">Bounds: 1 – 60 days</span>
                </div>
              </div>
            </div>

            <div
              data-testid="admin-receipt-tax-settings-card"
              className="p-4 sm:p-6 bg-white rounded-xl border border-brand-sand shadow-sm space-y-4"
            >
              <div className="border-b border-stone-200 pb-3">
                <h2 className="font-serif text-base font-bold text-stone-900">
                  Order Receipts &amp; Tax Invoices
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  All issued PDF receipts are frozen at issue time and labelled Order Receipt by default. Tax Invoice numbering activates only when Regular GST is active, a valid GSTIN is saved, and your Chartered Accountant confirms compliance.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
                <div>
                  <label htmlFor="settings-studio-gstin" className="block font-semibold text-stone-700 mb-1">
                    Studio GSTIN (optional)
                  </label>
                  <input
                    id="settings-studio-gstin"
                    data-testid="settings-studio-gstin-input"
                    type="text"
                    maxLength={15}
                    value={studioGstin}
                    onChange={(e) => setStudioGstin(e.target.value.toUpperCase())}
                    placeholder="29ABCDE1234F1Z5"
                    className="w-full min-h-[44px] text-base sm:text-[13px] font-mono border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                </div>
                <div>
                  <label htmlFor="settings-receipt-title" className="block font-semibold text-stone-700 mb-1">
                    Default Receipt Title
                  </label>
                  <input
                    id="settings-receipt-title"
                    data-testid="settings-receipt-title-input"
                    type="text"
                    maxLength={60}
                    value={receiptLegalTitle}
                    onChange={(e) => setReceiptLegalTitle(e.target.value)}
                    placeholder="Order Receipt"
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="settings-studio-address" className="block font-semibold text-stone-700 mb-1">
                    Studio Registered Address (printed on PDF receipts)
                  </label>
                  <input
                    id="settings-studio-address"
                    data-testid="settings-studio-address-input"
                    type="text"
                    maxLength={240}
                    value={studioAddress}
                    onChange={(e) => setStudioAddress(e.target.value)}
                    placeholder="Bengaluru, Karnataka, India"
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label htmlFor="settings-receipt-footer" className="block font-semibold text-stone-700 mb-1">
                    Receipt Footer Note
                  </label>
                  <textarea
                    id="settings-receipt-footer"
                    data-testid="settings-receipt-footer-input"
                    rows={2}
                    maxLength={280}
                    value={receiptFooterNote}
                    onChange={(e) => setReceiptFooterNote(e.target.value)}
                    className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 bg-white"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="flex items-start gap-3 p-3 rounded-lg border border-stone-200 bg-stone-50 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      data-testid="settings-tax-invoice-ca-confirmed"
                      checked={taxInvoiceCaConfirmed}
                      onChange={(e) => setTaxInvoiceCaConfirmed(e.target.checked)}
                      className="mt-1 h-4 w-4 accent-brand-maroon"
                    />
                    <span className="text-[13px] text-stone-800">
                      <strong className="font-semibold block">Chartered Accountant confirmed Tax Invoice compliance</strong>
                      Enable only after verifying your GST registration ({gstStatus === 'regular' ? 'currently Regular GST' : 'switch GST Status to Regular GST in Store & Contact first'}), HSN codes, and CGST/SGST/IGST rules.
                    </span>
                  </label>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Cashback, Referrals &amp; Analytics Cost Assumptions
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Configure loyalty cashback, referral rewards, and editable packaging/shipping margin estimates.
                </p>
              </div>
              <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-3 gap-4 text-[13px]">
                <div>
                  <label htmlFor="settings-cashback-rate" className="block font-semibold text-stone-700 mb-1">Cashback Rate (%)</label>
                  <input
                    id="settings-cashback-rate"
                    type="number"
                    step="0.5"
                    value={cashbackRatePct}
                    onChange={(e) => setCashbackRatePct(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="settings-cashback-min" className="block font-semibold text-stone-700 mb-1">Milestone Min Order (₹)</label>
                  <input
                    id="settings-cashback-min"
                    type="number"
                    value={cashbackMinOrderRupees}
                    onChange={(e) => setCashbackMinOrderRupees(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="settings-cashback-cap" className="block font-semibold text-stone-700 mb-1">Milestone Bonus / Cap (₹)</label>
                  <input
                    id="settings-cashback-cap"
                    type="number"
                    value={cashbackMaxPerOrderRupees}
                    onChange={(e) => setCashbackMaxPerOrderRupees(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="settings-ref-friend" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Referral Friend Discount (₹)
                  </label>
                  <input
                    id="settings-ref-friend"
                    type="number"
                    min="0"
                    max="5000"
                    data-testid="settings-referral-friend-input"
                    value={referralFriendRewardRupees}
                    onChange={(e) => setReferralFriendRewardRupees(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="settings-ref-advocate" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                    Referral Advocate Reward (₹)
                  </label>
                  <input
                    id="settings-ref-advocate"
                    type="number"
                    min="0"
                    max="5000"
                    data-testid="settings-referral-advocate-input"
                    value={referralAdvocateRewardRupees}
                    onChange={(e) => setReferralAdvocateRewardRupees(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="settings-ad-spend" className="block font-semibold text-stone-700 mb-1">Ad Spend (₹, for marketing returns)</label>
                  <input
                    id="settings-ad-spend"
                    type="number"
                    value={adSpendRupees}
                    onChange={(e) => setAdSpendRupees(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="settings-pkg-cost" className="block font-semibold text-stone-700 mb-1">Assumed Packaging / Order (₹)</label>
                  <input
                    id="settings-pkg-cost"
                    type="number"
                    value={assumptionPackagingRupees}
                    onChange={(e) => setAssumptionPackagingRupees(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
                <div>
                  <label htmlFor="settings-ship-cost" className="block font-semibold text-stone-700 mb-1">Assumed Shipping / Order (₹)</label>
                  <input
                    id="settings-ship-cost"
                    type="number"
                    value={assumptionShippingRupees}
                    onChange={(e) => setAssumptionShippingRupees(e.target.value)}
                    className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                  />
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Privacy, Data Retention &amp; Review Thresholds
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Control customer privacy consent, retention windows, and verified review thresholds.
                </p>
              </div>
              <div className="p-4 sm:p-6 space-y-4">
                <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 flex items-center justify-between gap-4">
                  <div>
                    <span className="text-[13px] font-semibold text-stone-900 block">
                      Require Cookie Consent Before Analytics
                    </span>
                    <span className="text-[13px] text-stone-600 block mt-0.5">
                      Shows consent banner before loading optional storefront tracking.
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    aria-label="Require Cookie Consent Before Analytics"
                    data-testid="settings-consent-toggle"
                    checked={analyticsConsentRequired}
                    onChange={(e) => setAnalyticsConsentRequired(e.target.checked)}
                    className="h-5 w-5 rounded border-stone-300 text-brand-maroon flex-shrink-0"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="settings-retained-orders" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      Order Retention Period (Days)
                    </label>
                    <input
                      id="settings-retained-orders"
                      type="number"
                      min={90}
                      max={3650}
                      data-testid="settings-retained-order-days"
                      value={retainedOrderDays}
                      onChange={(e) => setRetainedOrderDays(e.target.value)}
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-retained-swatches" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      Customer Saree Swatch Photo Retention (Days)
                    </label>
                    <input
                      id="settings-retained-swatches"
                      type="number"
                      min={7}
                      max={365}
                      data-testid="settings-retained-session-days"
                      value={retainedSessionDays}
                      onChange={(e) => setRetainedSessionDays(e.target.value)}
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-min-reviews" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      Min Verified Reviews for Star Rating
                    </label>
                    <input
                      id="settings-min-reviews"
                      type="number"
                      min="1"
                      max="20"
                      data-testid="settings-min-reviews-input"
                      value={minReviewsForBadge}
                      onChange={(e) => setMinReviewsForBadge(e.target.value)}
                      className="w-full min-h-[44px] text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Tab 6: Security */}
        {activeTab === 'security' && (
          <div className="space-y-6" data-testid="settings-panel-security">
            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
              <div className="px-4 sm:px-6 py-4 bg-stone-50 border-b border-stone-200">
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Payment Approval Roles &amp; Staff Session Policy
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Manage who can verify bank transfers and enforce 2FA and session timeout safeguards.
                </p>
              </div>
              <div className="p-4 sm:p-6 space-y-4 text-[13px]">
                <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 space-y-2">
                  <span className="font-semibold text-stone-900 block">
                    Payment Approval Roles
                  </span>
                  <div className="flex flex-wrap gap-3">
                    {(['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR'] as const).map((role) => {
                      const checked = paymentApproverRoles.includes(role);
                      return (
                        <label key={role} className="inline-flex items-center gap-2 min-h-[44px] px-2 cursor-pointer">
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
                            className="h-4 w-4 rounded border-stone-300 text-brand-maroon"
                          />
                          <span>{humanizeRole(role)}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <label className="flex items-center gap-3 min-h-[44px] p-3.5 rounded-lg bg-stone-50 border border-stone-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={require2faForApprovers}
                    onChange={(e) => setRequire2faForApprovers(e.target.checked)}
                    data-testid="require-2fa-approvers-toggle"
                    className="h-4 w-4 rounded border-stone-300 text-brand-maroon"
                  />
                  <span className="font-medium text-stone-900">
                    Require Two-Factor Authentication (2FA) for Studio Owner &amp; Store Manager before approving payments
                  </span>
                </label>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="settings-idle-timeout" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      Admin Idle Timeout (Minutes, 5–240)
                    </label>
                    <input
                      id="settings-idle-timeout"
                      type="number"
                      min={5}
                      max={240}
                      value={adminIdleTimeoutMinutes}
                      onChange={(e) => setAdminIdleTimeoutMinutes(e.target.value)}
                      data-testid="admin-idle-timeout-input"
                      className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label htmlFor="settings-session-max" className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1">
                      Admin Max Session Lifetime (Hours, 1–72)
                    </label>
                    <input
                      id="settings-session-max"
                      type="number"
                      min={1}
                      max={72}
                      value={adminSessionMaxHours}
                      onChange={(e) => setAdminSessionMaxHours(e.target.value)}
                      className="w-full text-base sm:text-[13px] border border-stone-300 rounded px-3 py-2 min-h-[44px]"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-rose-200 shadow-sm p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-serif text-base font-semibold text-stone-900">
                  Danger Zone (Customer Erasure &amp; Irreversible Actions)
                </h2>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Customer personal data anonymization requires Studio Owner role, password re-entry, typed confirmation, and an audit reason.
                </p>
              </div>
              <a
                href="/admin/danger-zone"
                className="px-4 py-2.5 min-h-[44px] inline-flex items-center bg-rose-700 hover:bg-rose-800 text-white text-[13px] font-semibold rounded-lg"
              >
                Open Danger Zone
              </a>
            </div>
          </div>
        )}

        {/* Sticky Submit Action Bar (Single Primary Save Control) */}
        <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 bg-white/95 backdrop-blur border border-stone-300 rounded-xl shadow-lg">
          <div className="text-[13px] font-medium">
            {isDirty ? (
              <span data-testid="settings-unsaved-badge" className="text-amber-800 font-semibold">
                Unsaved changes — save or reset before leaving
              </span>
            ) : (
              <span className="text-stone-600">All settings saved</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              data-testid="settings-reset-btn"
              onClick={fetchSettings}
              className="px-4 py-2 min-h-[44px] text-xs font-medium text-stone-700 bg-white border border-stone-300 rounded-lg hover:bg-stone-50 transition-colors"
            >
              Reset to saved
            </button>
            <button
              type="submit"
              disabled={saving}
              data-testid="settings-save-btn"
              className="px-6 py-2 min-h-[44px] text-xs font-semibold text-white bg-brand-maroon rounded-lg hover:bg-brand-deepMaroon transition-colors disabled:opacity-50 flex items-center gap-2 shadow-sm"
            >
              {saving && <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-white"></div>}
              <span>{saving ? 'Saving Settings...' : 'Save Configuration'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Accessible High-Risk Confirmation Modal */}
      {pendingHighRiskPayload && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="high-risk-modal-title"
          data-testid="high-risk-reauth-panel"
          className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-stone-300 shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-stone-200 pb-3">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-maroon block">
                  Security Confirmation
                </span>
                <h3 id="high-risk-modal-title" className="font-serif text-lg font-bold text-stone-900 mt-0.5">
                  Confirm Payment &amp; Security Changes
                </h3>
                <p className="text-[13px] text-stone-600 mt-0.5">
                  Review the summary below and confirm your Studio Owner credentials to apply immediately.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close confirmation modal"
                disabled={saving}
                onClick={() => {
                  setPendingHighRiskPayload(null);
                  setHighRiskDiffs([]);
                  setModalError(null);
                  setIsConflictError(false);
                }}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100"
              >
                &times;
              </button>
            </div>

            <div className="space-y-2 text-[13px] max-h-48 overflow-y-auto pr-1">
              {highRiskDiffs.map((d) => (
                <div key={d.key} className="bg-stone-50 p-3 rounded-lg border border-stone-200 space-y-1">
                  <span className="font-semibold text-stone-900 block">{d.label}</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    <span className="text-stone-600 break-all">Current: {d.oldVal}</span>
                    <span className="text-brand-maroon font-semibold break-all">New: {d.newVal}</span>
                  </div>
                </div>
              ))}
            </div>

            {modalError && (
              <div
                role="alert"
                data-testid="high-risk-modal-error"
                className="p-3 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-[13px] space-y-2"
              >
                <p>{modalError}</p>
                {isConflictError && (
                  <button
                    type="button"
                    data-testid="high-risk-reload-btn"
                    onClick={async () => {
                      setPendingHighRiskPayload(null);
                      setHighRiskDiffs([]);
                      setModalError(null);
                      setIsConflictError(false);
                      await fetchSettings();
                    }}
                    className="px-3 py-1.5 min-h-[40px] rounded bg-rose-700 text-white text-xs font-semibold hover:bg-rose-800"
                  >
                    Reload Latest Settings
                  </button>
                )}
              </div>
            )}

            <div className="space-y-3 text-[13px]">
              <div>
                <label htmlFor="high-risk-reauth-password" className="block text-xs font-semibold text-stone-800 mb-1">
                  Admin Password *
                </label>
                <input
                  ref={modalPasswordRef}
                  id="high-risk-reauth-password"
                  type="password"
                  value={reauthPassword}
                  onChange={(e) => {
                    setModalError(null);
                    setReauthPassword(e.target.value);
                  }}
                  placeholder="Enter your studio owner password"
                  data-testid="high-risk-reauth-password"
                  className="w-full px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px] bg-white focus:ring-1 focus:ring-brand-maroon outline-none"
                />
              </div>

              {highRiskDiffs.some((d) => d.key === 'upiVpa' || d.key.startsWith('bankTransfer')) && (
                <div>
                  <label htmlFor="high-risk-typed-confirm" className="block text-xs font-semibold text-stone-800 mb-1">
                    {highRiskDiffs.some((d) => d.key === 'upiVpa')
                      ? 'Confirm Exact New UPI ID *'
                      : 'Confirm Bank Account Number *'}
                  </label>
                  <input
                    id="high-risk-typed-confirm"
                    type="text"
                    value={confirmVpaOrBank}
                    onChange={(e) => {
                      setModalError(null);
                      setConfirmVpaOrBank(e.target.value);
                    }}
                    placeholder={
                      highRiskDiffs.some((d) => d.key === 'upiVpa')
                        ? 'Re-type the exact new UPI ID'
                        : 'Re-type the bank account number'
                    }
                    data-testid="high-risk-typed-confirm"
                    className="w-full px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px] bg-white font-mono focus:ring-1 focus:ring-brand-maroon outline-none"
                  />
                </div>
              )}

              <div>
                <label htmlFor="high-risk-reason-input" className="block text-xs font-semibold text-stone-800 mb-1">
                  Reason for Change{highRiskDiffs.some((d) => d.key === 'upiVpa' || d.key.startsWith('bankTransfer')) ? ' *' : ' (Optional)'}
                </label>
                <input
                  id="high-risk-reason-input"
                  type="text"
                  value={changeReason}
                  onChange={(e) => {
                    setModalError(null);
                    setChangeReason(e.target.value);
                  }}
                  placeholder="e.g. Updated primary studio current account UPI handle"
                  data-testid="high-risk-reason-input"
                  className="w-full px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px] bg-white focus:ring-1 focus:ring-brand-maroon outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-3 pt-2 border-t border-stone-200">
              <button
                type="button"
                disabled={saving}
                data-testid="high-risk-cancel-btn"
                onClick={() => {
                  setPendingHighRiskPayload(null);
                  setHighRiskDiffs([]);
                  setModalError(null);
                  setIsConflictError(false);
                }}
                className="px-4 py-2 min-h-[44px] border border-stone-300 rounded-lg text-xs font-semibold text-stone-700 bg-white hover:bg-stone-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmHighRiskModal}
                data-testid="high-risk-confirm-save-btn"
                className="px-5 py-2 min-h-[44px] bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg text-xs font-semibold disabled:opacity-50"
              >
                {saving ? 'Applying Changes...' : 'Confirm & Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
