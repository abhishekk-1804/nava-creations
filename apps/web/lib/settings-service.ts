import { CONFIG } from './config';
import { ConflictError, ValidationError } from '@nava/shared';
import { prisma, type Prisma } from '@nava/db';
import { isIsolatedTestGate } from './env-validator';
import { isPlaceholderContactEmail, isPlaceholderContactPhone } from './format-utils';
import { DEFAULT_WHATSAPP_TEMPLATES, sanitizeTemplateText } from './whatsapp-concierge';
import {
  DEFAULT_STOREFRONT_CONTENT,
  CONTENT_FIELD_LIMITS,
  validatePlainTextContent,
  validateContentLinkPath,
  validateOptionalIsoDate,
  type StorefrontContentSettings,
} from './content-settings';

export interface StudioSettingsDto extends StorefrontContentSettings {
  whatsappNumber: string;
  whatsappDisplay: string;
  whatsappSecondaryNumber: string;
  whatsappSecondaryDisplay: string;
  whatsappOrderConfirmTemplate: string;
  whatsappPaymentReminderTemplate: string;
  whatsappShippingUpdateTemplate: string;
  whatsappEnquiryFollowUpTemplate: string;
  supportPhone?: string;
  instagramHandle: string;
  upiVpa: string;
  upiMode: 'STANDARD_VPA' | 'VERIFIED_MERCHANT';
  merchantCategoryCode: string;
  upiInstructions: string;
  merchantName: string;
  merchantQrUrl: string;
  isMerchantConfirmed: boolean;
  upiEnabled: boolean;
  bankTransferEnabled: boolean;
  codEnabled: boolean;
  codBlockedPincodes: string[];
  codAllowedPincodes: string[];
  codBlockedCategoryIds: string[];
  codRiskPhones: string[];
  codBlockCustomised: boolean;
  codMaxPaise: number;
  codCourierChargePaise: number;
  codOtpThresholdPaise: number;
  freeShippingThresholdPaise: number;
  standardShippingFeePaise: number;
  standardLeadTimeDays: number;
  returnWindowDays: number;
  minReviewsForBadge: number;
  paymentWindowMinutes: number;
  alreadyPaidDelaySeconds: number;
  referralFriendRewardPaise: number;
  referralAdvocateRewardPaise: number;
  underReviewEtaText: string;
  paymentApproverRoles: string[];
  gstStatus: 'none' | 'composition' | 'regular';
  taxInvoiceCaConfirmed: boolean;
  receiptLegalTitle: string;
  receiptFooterNote: string;
  studioGstin: string;
  studioAddress: string;
  analyticsConsentRequired: boolean;
  maxDirectQtyPerLine: number;
  bankTransferThresholdPaise: number;
  bankTransferAccountName: string;
  bankTransferAccountNumber: string;
  bankTransferIfsc: string;
  bankTransferBankName: string;
  studioName: string;
  studioCity: string;
  studioState: string;
  originStateCode: string;
  retainedOrderDays: number;
  retainedSessionDays: number;
  bulkMinQty: number;
  bulkTier1DiscountPct: number;
  bulkTier2MinQty: number;
  bulkTier2DiscountPct: number;
  bulkTier3MinQty: number;
  bulkTier3DiscountPct: number;
  giftingMinOrderPaise: number;
  quoteValidityDays: number;
  upiLimitThresholdPaise: number;
  ownerAlertEmail: string;
  ownerAlertWhatsapp: string;
  alertQuietStartIst: string;
  alertQuietEndIst: string;
  dailySummaryHourIst: string;
  alertRetentionDays: number;
  alertEvents: {
    utrSubmitted: boolean;
    paymentWaitingHours: number;
    newEnquiry: boolean;
    quoteAccepted: boolean;
    lowStock: boolean;
    failedNotification: boolean;
    newReview: boolean;
    highValueOrder: boolean;
    newAdminDevice: boolean;
  };
  bankMatcherEnabled: boolean;
  adminIdleTimeoutMinutes: number;
  adminSessionMaxHours: number;
  require2faForApprovers: boolean;
  vpaChangedAt: string | null;
  vpaChangedBy: string | null;
  cashbackRatePct: number;
  cashbackMinOrderPaise: number;
  cashbackMaxPerOrderPaise: number;
  adSpendPaise: number;
  assumptionPackagingPaise: number;
  assumptionShippingPaise: number;
  assumptionReturnReservePct: number;
  storeStatus: 'OPEN' | 'PAUSED';
  storePausedMessage: string;
  storeResumeDate: string | null;
  activePaymentVersionNumber?: number | null;
  updatedAt: string;
}

export function maskBankAccountNumber(acct?: string | null): string {
  const clean = String(acct || '').replace(/\s+/g, '');
  if (!clean) return '';
  if (clean.length <= 4) return '••••';
  return `••••${clean.slice(-4)}`;
}

function isDatabaseAvailable(): boolean {
  const url = process.env.DATABASE_URL;
  return Boolean(url && url.trim() !== '' && !url.includes('placeholder') && !url.includes('ep-sample'));
}

// Global singleton for in-memory settings persistence across route reloads / offline fallback
const globalForSettings = globalThis as unknown as {
  __nava_studio_settings__?: StudioSettingsDto;
};

export function isBankTransferConfigured(
  settings: Pick<
    StudioSettingsDto,
    'bankTransferAccountName' | 'bankTransferBankName' | 'bankTransferAccountNumber' | 'bankTransferIfsc'
  >
): boolean {
  const holder = String(settings.bankTransferAccountName || '').trim();
  const bank = String(settings.bankTransferBankName || '').trim();
  const acct = String(settings.bankTransferAccountNumber || '').replace(/\s+/g, '');
  const ifsc = String(settings.bankTransferIfsc || '').trim().toUpperCase();
  return Boolean(
    holder.length >= 2 &&
      bank.length >= 2 &&
      /^[A-Za-z0-9]{6,24}$/.test(acct) &&
      /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)
  );
}

const BASELINE_BANK_CONFIGURED = isBankTransferConfigured({
  bankTransferAccountName: CONFIG.payment.merchantName || 'NAVA CREATIONS',
  bankTransferBankName: process.env.STUDIO_BANK_NAME || '',
  bankTransferAccountNumber: process.env.STUDIO_BANK_ACCOUNT_NUMBER || '',
  bankTransferIfsc: process.env.STUDIO_BANK_IFSC || '',
});

const BASELINE_SETTINGS: StudioSettingsDto = {
  whatsappNumber: CONFIG.whatsapp.number,
  whatsappDisplay: CONFIG.whatsapp.displayNumber,
  whatsappSecondaryNumber: CONFIG.studioDesk.number,
  whatsappSecondaryDisplay: CONFIG.studioDesk.displayNumber,
  whatsappOrderConfirmTemplate: DEFAULT_WHATSAPP_TEMPLATES.whatsappOrderConfirmTemplate,
  whatsappPaymentReminderTemplate: DEFAULT_WHATSAPP_TEMPLATES.whatsappPaymentReminderTemplate,
  whatsappShippingUpdateTemplate: DEFAULT_WHATSAPP_TEMPLATES.whatsappShippingUpdateTemplate,
  whatsappEnquiryFollowUpTemplate: DEFAULT_WHATSAPP_TEMPLATES.whatsappEnquiryFollowUpTemplate,
  instagramHandle: CONFIG.social.instagramHandle,
  upiVpa: CONFIG.payment.upiVpa || '',
  upiMode: 'STANDARD_VPA',
  merchantCategoryCode: '',
  upiInstructions:
    'Pay using the UPI QR code or UPI ID below. After completing your payment, enter your 12-digit UPI reference number (RRN). Our Bengaluru studio verifies payments against its bank records before packing.',
  merchantName: CONFIG.payment.merchantName,
  merchantQrUrl: CONFIG.payment.merchantQrUrl || '',
  isMerchantConfirmed: CONFIG.payment.isMerchantConfirmed,
  upiEnabled: true,
  bankTransferEnabled: BASELINE_BANK_CONFIGURED,
  codEnabled: CONFIG.payment.codEnabled,
  codBlockedPincodes: [],
  codAllowedPincodes: [],
  codBlockedCategoryIds: [],
  codRiskPhones: [],
  codBlockCustomised: true,
  codMaxPaise: CONFIG.payment.codMaxPaise,
  codCourierChargePaise: CONFIG.payment.codCourierChargePaise,
  codOtpThresholdPaise: 250000, // ₹2,500
  freeShippingThresholdPaise: 199900, // ₹1,999
  standardShippingFeePaise: 15000, // ₹150
  standardLeadTimeDays: 4,
  returnWindowDays: 7,
  minReviewsForBadge: 3,
  paymentWindowMinutes: 10,
  alreadyPaidDelaySeconds: 120,
  referralFriendRewardPaise: 20000,
  referralAdvocateRewardPaise: 20000,
  underReviewEtaText: '2 to 4 business hours',
  paymentApproverRoles: ['SUPER_ADMIN', 'STORE_MANAGER'],
  gstStatus: 'none',
  taxInvoiceCaConfirmed: false,
  receiptLegalTitle: 'Order Receipt',
  receiptFooterNote: 'Thank you for choosing handcrafted artistry from NAVA Creations Bengaluru.',
  studioGstin: '',
  studioAddress: 'Bengaluru, Karnataka, India',
  analyticsConsentRequired: false,
  maxDirectQtyPerLine: 20,
  bankTransferThresholdPaise: 2500000, // ₹25,000
  bankTransferAccountName: CONFIG.payment.merchantName || 'NAVA CREATIONS',
  bankTransferAccountNumber: process.env.STUDIO_BANK_ACCOUNT_NUMBER || '',
  bankTransferIfsc: process.env.STUDIO_BANK_IFSC || '',
  bankTransferBankName: process.env.STUDIO_BANK_NAME || '',
  studioName: CONFIG.studio.name,
  studioCity: CONFIG.studio.city,
  studioState: CONFIG.studio.state,
  originStateCode: CONFIG.studio.originStateCode,
  retainedOrderDays: 365,
  retainedSessionDays: 90,
  bulkMinQty: 10,
  bulkTier1DiscountPct: 10,
  bulkTier2MinQty: 25,
  bulkTier2DiscountPct: 15,
  bulkTier3MinQty: 50,
  bulkTier3DiscountPct: 20,
  giftingMinOrderPaise: 500000, // ₹5,000
  quoteValidityDays: 14,
  upiLimitThresholdPaise: 10000000, // ₹1,00,000
  ownerAlertEmail: '',
  ownerAlertWhatsapp: '',
  alertQuietStartIst: '22:00',
  alertQuietEndIst: '07:00',
  dailySummaryHourIst: '09:00',
  alertRetentionDays: 30,
  alertEvents: {
    utrSubmitted: true,
    paymentWaitingHours: 4,
    newEnquiry: true,
    quoteAccepted: true,
    lowStock: true,
    failedNotification: true,
    newReview: true,
    highValueOrder: true,
    newAdminDevice: true,
  },
  bankMatcherEnabled: false,
  adminIdleTimeoutMinutes: 30,
  adminSessionMaxHours: 12,
  require2faForApprovers: false,
  vpaChangedAt: null,
  vpaChangedBy: null,
  cashbackRatePct: 5,
  cashbackMinOrderPaise: 349900,
  cashbackMaxPerOrderPaise: 25000,
  adSpendPaise: 0,
  assumptionPackagingPaise: 6500,
  assumptionShippingPaise: 12000,
  assumptionReturnReservePct: 2,
  storeStatus: 'OPEN',
  storePausedMessage:
    'Our atelier is temporarily paused for bespoke crafting. Browsing remains open and orders will resume shortly.',
  storeResumeDate: null,
  activePaymentVersionNumber: null,
  ...DEFAULT_STOREFRONT_CONTENT,
  updatedAt: new Date().toISOString(),
};

if (!globalForSettings.__nava_studio_settings__) {
  globalForSettings.__nava_studio_settings__ = { ...BASELINE_SETTINGS };
}

const currentSettings = globalForSettings.__nava_studio_settings__;

export class SettingsService {
  /**
   * Retrieves current studio settings.
   * Unifies StoreConfiguration, studio_settings JSON, and the single ACTIVE PaymentConfigVersion
   * so /admin/settings, /admin/payments, /checkout, and OrderService never drift.
   */
  static async getSettings(tx?: Prisma.TransactionClient): Promise<StudioSettingsDto> {
    if (isDatabaseAvailable()) {
      const db = tx ?? prisma;
      try {
        let dynamicConfig = null;
        try {
          dynamicConfig = await db.storeSettings.findUnique({
            where: { id: 'default-store-settings' },
          });
          if (!dynamicConfig) {
            dynamicConfig = await db.storeSettings.findFirst({
              orderBy: { updatedAt: 'desc' },
            });
          }
        } catch {
          // Table might not exist yet or offline
        }

        const record = await db.storeSetting.findUnique({
          where: { key: 'studio_settings' },
        });

        let activePaymentVersion = null;
        try {
          activePaymentVersion = await db.paymentConfigVersion.findFirst({
            where: { verificationStatus: 'ACTIVE' },
            orderBy: [{ activatedAt: 'desc' }, { versionNumber: 'desc' }],
          });
        } catch {
          // Table might not exist before migrations
        }

        let parsed: Partial<StudioSettingsDto> = {};
        if (record && record.value) {
          try {
            parsed = JSON.parse(record.value) as Partial<StudioSettingsDto>;
          } catch {
            // If JSON corrupted, return baseline
          }
        }

        const envUpiApproved = process.env.MERCHANT_ONBOARDING_APPROVED === 'true';
        const envCodDisabled = process.env.COD_ENABLED === 'false';

        const upiVpa = (
          activePaymentVersion?.upiVpa ||
          dynamicConfig?.upiVpa ||
          parsed.upiVpa ||
          CONFIG.payment.upiVpa ||
          ''
        ).trim();
        const upiMode: 'STANDARD_VPA' | 'VERIFIED_MERCHANT' =
          (activePaymentVersion?.upiMode || parsed.upiMode) === 'VERIFIED_MERCHANT'
            ? 'VERIFIED_MERCHANT'
            : 'STANDARD_VPA';
        const merchantCategoryCode =
          upiMode === 'VERIFIED_MERCHANT'
            ? String(
                activePaymentVersion?.merchantCategoryCode ?? parsed.merchantCategoryCode ?? ''
              ).trim()
            : '';
        const upiInstructions =
          (activePaymentVersion?.upiInstructions ?? parsed.upiInstructions ?? BASELINE_SETTINGS.upiInstructions).trim();
        const merchantName =
          activePaymentVersion?.merchantName ||
          dynamicConfig?.merchantName ||
          parsed.merchantName ||
          CONFIG.payment.merchantName;
        const merchantQrUrl =
          activePaymentVersion?.merchantQrUrl ?? parsed.merchantQrUrl ?? CONFIG.payment.merchantQrUrl ?? '';
        const supportPhone =
          dynamicConfig?.supportPhone || parsed.whatsappDisplay || CONFIG.whatsapp.displayNumber;
        const codEnabled =
          activePaymentVersion !== null && activePaymentVersion !== undefined
            ? Boolean(activePaymentVersion.codEnabled && !activePaymentVersion.codMaintenance)
            : dynamicConfig !== null && dynamicConfig !== undefined
            ? dynamicConfig.codEnabled
            : envCodDisabled
            ? false
            : parsed.codEnabled ?? CONFIG.payment.codEnabled;
        const isMerchantConfirmed =
          activePaymentVersion !== null && activePaymentVersion !== undefined
            ? true
            : parsed.isMerchantConfirmed === false
            ? false
            : dynamicConfig !== null && dynamicConfig !== undefined
            ? Boolean(dynamicConfig.upiVpa && dynamicConfig.upiVpa !== 'UNCONFIGURED_MERCHANT_VPA')
            : envUpiApproved
            ? true
            : parsed.isMerchantConfirmed ?? CONFIG.payment.isMerchantConfirmed;

        const mergedBase: StudioSettingsDto = {
          ...BASELINE_SETTINGS,
          ...parsed,
          upiVpa,
          upiMode,
          merchantCategoryCode,
          upiInstructions,
          merchantName,
          merchantQrUrl,
          upiEnabled: activePaymentVersion
            ? Boolean(activePaymentVersion.upiEnabled && !activePaymentVersion.upiMaintenance)
            : parsed.upiEnabled ?? BASELINE_SETTINGS.upiEnabled,
          upiLimitThresholdPaise:
            activePaymentVersion?.upiMaxPaise ??
            parsed.upiLimitThresholdPaise ??
            BASELINE_SETTINGS.upiLimitThresholdPaise,
          bankTransferBankName:
            activePaymentVersion?.bankName ??
            parsed.bankTransferBankName ??
            BASELINE_SETTINGS.bankTransferBankName,
          bankTransferAccountName:
            activePaymentVersion?.bankAccountName ??
            parsed.bankTransferAccountName ??
            BASELINE_SETTINGS.bankTransferAccountName,
          bankTransferAccountNumber:
            activePaymentVersion?.bankAccountNumber ??
            parsed.bankTransferAccountNumber ??
            BASELINE_SETTINGS.bankTransferAccountNumber,
          bankTransferIfsc:
            activePaymentVersion?.bankIfsc ??
            parsed.bankTransferIfsc ??
            BASELINE_SETTINGS.bankTransferIfsc,
          bankTransferThresholdPaise:
            activePaymentVersion?.bankMinPaise ??
            parsed.bankTransferThresholdPaise ??
            BASELINE_SETTINGS.bankTransferThresholdPaise,
          codMaxPaise:
            activePaymentVersion?.codMaxPaise ?? parsed.codMaxPaise ?? BASELINE_SETTINGS.codMaxPaise,
          codCourierChargePaise:
            activePaymentVersion?.codSurchargePaise ??
            parsed.codCourierChargePaise ??
            BASELINE_SETTINGS.codCourierChargePaise,
          whatsappDisplay: supportPhone,
          whatsappNumber: supportPhone.replace(/[^\d]/g, ''),
          supportPhone,
          codEnabled,
          isMerchantConfirmed,
          activePaymentVersionNumber: activePaymentVersion?.versionNumber ?? null,
          updatedAt: dynamicConfig?.updatedAt
            ? dynamicConfig.updatedAt.toISOString()
            : record?.updatedAt
            ? record.updatedAt.toISOString()
            : parsed.updatedAt || new Date().toISOString(),
        };
        const rawBankEnabled = activePaymentVersion
          ? Boolean(activePaymentVersion.bankTransferEnabled && !activePaymentVersion.bankMaintenance)
          : Boolean(mergedBase.bankTransferEnabled);
        const merged: StudioSettingsDto = {
          ...mergedBase,
          bankTransferEnabled: Boolean(rawBankEnabled && isBankTransferConfigured(mergedBase)),
        };

        if (!tx) {
          Object.assign(currentSettings, merged);
        }
        return merged;
      } catch (_dbError) {
        if (tx) throw _dbError;
      }
    }

    return { ...currentSettings };
  }

  /**
   * Updates studio settings with optional transaction participation and optimistic concurrency check.
   */
  static async updateSettings(
    updates: Partial<StudioSettingsDto>,
    options?: {
      tx?: Prisma.TransactionClient;
      expectedUpdatedAt?: string | null;
    }
  ): Promise<StudioSettingsDto> {
    const base = await this.getSettings(options?.tx);
    if (options?.expectedUpdatedAt) {
      const expectedMs = new Date(options.expectedUpdatedAt).getTime();
      const actualMs = new Date(base.updatedAt).getTime();
      if (Number.isFinite(expectedMs) && Number.isFinite(actualMs) && Math.abs(actualMs - expectedMs) > 0) {
        throw new ConflictError(
          'Studio settings were updated by another administrator while your session was open. Reload to review the latest values.'
        );
      }
    }
    const draft: StudioSettingsDto = { ...base };

    const isRealProd = process.env.NODE_ENV === 'production' && !isIsolatedTestGate();

    if (updates.whatsappNumber !== undefined) {
      const cleanNum = updates.whatsappNumber.replace(/[^\d]/g, '');
      if (cleanNum.length < 10) {
        throw new ValidationError('WhatsApp phone number must be at least 10 digits.');
      }
      if (isPlaceholderContactPhone(cleanNum, { strictProduction: isRealProd })) {
        throw new ValidationError('Primary WhatsApp number cannot use a placeholder digit pattern.');
      }
      draft.whatsappNumber = cleanNum;
    }

    if (updates.whatsappDisplay !== undefined) {
      draft.whatsappDisplay = updates.whatsappDisplay.trim();
      draft.supportPhone = updates.whatsappDisplay.trim();
      if (isPlaceholderContactPhone(draft.whatsappDisplay, { strictProduction: isRealProd })) {
        throw new ValidationError('Support phone cannot use a placeholder digit pattern.');
      }
    }

    if (updates.supportPhone !== undefined) {
      draft.whatsappDisplay = updates.supportPhone.trim();
      draft.supportPhone = updates.supportPhone.trim();
      const cleanNum = updates.supportPhone.replace(/[^\d]/g, '');
      if (isPlaceholderContactPhone(cleanNum, { strictProduction: isRealProd })) {
        throw new ValidationError('Support phone cannot use a placeholder digit pattern.');
      }
      if (cleanNum.length >= 10) {
        draft.whatsappNumber = cleanNum;
      }
    }

    if (updates.upiVpa !== undefined) {
      const cleanVpa = updates.upiVpa.trim();
      if (cleanVpa && !/^[\w.\-]+@[\w.\-]+$/.test(cleanVpa)) {
        throw new ValidationError('Please enter a valid UPI VPA format (e.g. business@bank).');
      }
      if (
        isRealProd &&
        cleanVpa &&
        ((cleanVpa.toLowerCase().startsWith('nava.creations@') &&
          cleanVpa.toLowerCase().endsWith('bharatpe')) ||
          /(test|demo|example)/i.test(cleanVpa))
      ) {
        throw new ValidationError('Test or placeholder UPI handles are not permitted in production.');
      }
      draft.upiVpa = cleanVpa;
    }

    if (updates.upiMode !== undefined) {
      if (updates.upiMode !== 'STANDARD_VPA' && updates.upiMode !== 'VERIFIED_MERCHANT') {
        throw new ValidationError('UPI account mode must be STANDARD_VPA or VERIFIED_MERCHANT.');
      }
      draft.upiMode = updates.upiMode;
    }

    if (updates.merchantCategoryCode !== undefined) {
      const cleanMcc = String(updates.merchantCategoryCode || '').trim();
      if (cleanMcc && !/^\d{4}$/.test(cleanMcc)) {
        throw new ValidationError('Merchant Category Code (MCC) must be a 4-digit numeric code when configured.');
      }
      draft.merchantCategoryCode = cleanMcc;
    }

    if (updates.upiInstructions !== undefined) {
      draft.upiInstructions = String(updates.upiInstructions || '').trim().slice(0, 600);
    }

    if (updates.merchantName !== undefined) {
      draft.merchantName = updates.merchantName.trim() || 'NAVA CREATIONS';
    }

    if (updates.merchantQrUrl !== undefined) {
      draft.merchantQrUrl = updates.merchantQrUrl.trim();
    }

    if (updates.ownerAlertEmail !== undefined) {
      const cleanEmail = updates.ownerAlertEmail.trim().toLowerCase();
      if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new ValidationError('Owner alert email must be a valid email address.');
      }
      if (cleanEmail && isPlaceholderContactEmail(cleanEmail)) {
        throw new ValidationError('Owner alert email cannot use an example or placeholder domain.');
      }
      draft.ownerAlertEmail = cleanEmail;
    }

    if (updates.ownerAlertWhatsapp !== undefined) {
      const rawWa = updates.ownerAlertWhatsapp.trim();
      const digits = rawWa.replace(/[^\d]/g, '');
      if (rawWa && (digits.length < 10 || digits.length > 15)) {
        throw new ValidationError('Owner alert WhatsApp number must contain 10 to 15 digits.');
      }
      if (rawWa && isPlaceholderContactPhone(digits, { strictProduction: isRealProd })) {
        throw new ValidationError('Owner alert WhatsApp number cannot use a placeholder digit pattern.');
      }
      draft.ownerAlertWhatsapp = rawWa ? `+${digits.startsWith('91') || digits.length > 10 ? digits : '91' + digits}` : '';
    }

    if (updates.adminIdleTimeoutMinutes !== undefined) {
      const mins = Math.round(Number(updates.adminIdleTimeoutMinutes));
      if (!Number.isFinite(mins) || mins < 5 || mins > 240) {
        throw new ValidationError('Admin idle timeout must be between 5 and 240 minutes.');
      }
      draft.adminIdleTimeoutMinutes = mins;
    }

    if (updates.adminSessionMaxHours !== undefined) {
      const hrs = Math.round(Number(updates.adminSessionMaxHours));
      if (!Number.isFinite(hrs) || hrs < 1 || hrs > 72) {
        throw new ValidationError('Admin session lifetime must be between 1 and 72 hours.');
      }
      draft.adminSessionMaxHours = hrs;
    }

    if (updates.require2faForApprovers !== undefined) {
      draft.require2faForApprovers = Boolean(updates.require2faForApprovers);
    }

    if (updates.vpaChangedAt !== undefined) {
      draft.vpaChangedAt = updates.vpaChangedAt;
    }

    if (updates.vpaChangedBy !== undefined) {
      draft.vpaChangedBy = updates.vpaChangedBy;
    }

    if (updates.isMerchantConfirmed !== undefined) {
      draft.isMerchantConfirmed = Boolean(updates.isMerchantConfirmed);
    }

    if (updates.upiEnabled !== undefined) {
      draft.upiEnabled = Boolean(updates.upiEnabled);
    }

    if (updates.bankTransferEnabled !== undefined) {
      draft.bankTransferEnabled = Boolean(updates.bankTransferEnabled);
    }

    if (updates.codEnabled !== undefined) {
      draft.codEnabled = Boolean(updates.codEnabled);
    }

    if (!draft.upiEnabled && !draft.codEnabled && !draft.bankTransferEnabled) {
      throw new ValidationError('At least one payment method (UPI, COD, or Bank Transfer) must remain enabled.');
    }

    if (updates.codBlockedPincodes !== undefined) {
      draft.codBlockedPincodes = Array.isArray(updates.codBlockedPincodes)
        ? updates.codBlockedPincodes.map((p) => String(p).replace(/\D/g, '').slice(0, 6)).filter((p) => p.length === 6)
        : [];
    }

    if (updates.codAllowedPincodes !== undefined) {
      draft.codAllowedPincodes = Array.isArray(updates.codAllowedPincodes)
        ? updates.codAllowedPincodes.map((p) => String(p).replace(/\D/g, '').slice(0, 6)).filter((p) => p.length === 6)
        : [];
    }

    if (updates.codBlockedCategoryIds !== undefined) {
      draft.codBlockedCategoryIds = Array.isArray(updates.codBlockedCategoryIds)
        ? updates.codBlockedCategoryIds.map((c) => String(c).trim()).filter(Boolean)
        : [];
    }

    if (updates.whatsappSecondaryNumber !== undefined) {
      const cleanSec = String(updates.whatsappSecondaryNumber || '').replace(/\D/g, '').slice(0, 15);
      if (cleanSec && isPlaceholderContactPhone(cleanSec, { strictProduction: isRealProd })) {
        throw new ValidationError('Secondary WhatsApp number cannot use a placeholder digit pattern.');
      }
      draft.whatsappSecondaryNumber = cleanSec;
    }

    if (updates.whatsappSecondaryDisplay !== undefined) {
      draft.whatsappSecondaryDisplay = String(updates.whatsappSecondaryDisplay || '').trim();
    }
    if (updates.whatsappOrderConfirmTemplate !== undefined) {
      draft.whatsappOrderConfirmTemplate = sanitizeTemplateText(
        updates.whatsappOrderConfirmTemplate,
        DEFAULT_WHATSAPP_TEMPLATES.whatsappOrderConfirmTemplate
      );
    }
    if (updates.whatsappPaymentReminderTemplate !== undefined) {
      draft.whatsappPaymentReminderTemplate = sanitizeTemplateText(
        updates.whatsappPaymentReminderTemplate,
        DEFAULT_WHATSAPP_TEMPLATES.whatsappPaymentReminderTemplate
      );
    }
    if (updates.whatsappShippingUpdateTemplate !== undefined) {
      draft.whatsappShippingUpdateTemplate = sanitizeTemplateText(
        updates.whatsappShippingUpdateTemplate,
        DEFAULT_WHATSAPP_TEMPLATES.whatsappShippingUpdateTemplate
      );
    }
    if (updates.whatsappEnquiryFollowUpTemplate !== undefined) {
      draft.whatsappEnquiryFollowUpTemplate = sanitizeTemplateText(
        updates.whatsappEnquiryFollowUpTemplate,
        DEFAULT_WHATSAPP_TEMPLATES.whatsappEnquiryFollowUpTemplate
      );
    }

    if (updates.codRiskPhones !== undefined) {
      draft.codRiskPhones = Array.isArray(updates.codRiskPhones)
        ? updates.codRiskPhones.map((p) => String(p).replace(/\D/g, '').slice(-10)).filter((p) => p.length === 10)
        : [];
    }

    if (updates.codBlockCustomised !== undefined) {
      draft.codBlockCustomised = Boolean(updates.codBlockCustomised);
    }

    if (updates.alertQuietStartIst !== undefined) {
      draft.alertQuietStartIst = String(updates.alertQuietStartIst || '').trim();
    }
    if (updates.alertQuietEndIst !== undefined) {
      draft.alertQuietEndIst = String(updates.alertQuietEndIst || '').trim();
    }
    if (updates.dailySummaryHourIst !== undefined) {
      draft.dailySummaryHourIst = String(updates.dailySummaryHourIst || '09:00').trim();
    }
    if (updates.alertRetentionDays !== undefined) {
      const days = Math.round(Number(updates.alertRetentionDays));
      if (!Number.isFinite(days) || days < 7 || days > 365) {
        throw new ValidationError('Alert retention period must be between 7 and 365 days.');
      }
      draft.alertRetentionDays = days;
    }
    if (updates.alertEvents !== undefined && typeof updates.alertEvents === 'object') {
      draft.alertEvents = {
        ...draft.alertEvents,
        ...updates.alertEvents,
      };
    }
    if (updates.bankMatcherEnabled !== undefined) {
      draft.bankMatcherEnabled = Boolean(updates.bankMatcherEnabled);
    }

    if (updates.cashbackRatePct !== undefined) {
      const rate = Number(updates.cashbackRatePct);
      if (!Number.isFinite(rate) || rate < 0 || rate > 50) {
        throw new ValidationError('Cashback rate must be between 0% and 50%.');
      }
      draft.cashbackRatePct = rate;
    }

    if (updates.cashbackMinOrderPaise !== undefined) {
      const minP = Math.round(Number(updates.cashbackMinOrderPaise));
      if (!Number.isFinite(minP) || minP < 0) {
        throw new ValidationError('Cashback minimum order must be non-negative.');
      }
      draft.cashbackMinOrderPaise = minP;
    }

    if (updates.cashbackMaxPerOrderPaise !== undefined) {
      const maxP = Math.round(Number(updates.cashbackMaxPerOrderPaise));
      if (!Number.isFinite(maxP) || maxP < 0) {
        throw new ValidationError('Cashback bonus/cap must be non-negative.');
      }
      draft.cashbackMaxPerOrderPaise = maxP;
    }

    if (updates.adSpendPaise !== undefined) {
      const adP = Math.round(Number(updates.adSpendPaise));
      if (!Number.isFinite(adP) || adP < 0) {
        throw new ValidationError('Ad spend must be non-negative.');
      }
      draft.adSpendPaise = adP;
    }

    if (updates.assumptionPackagingPaise !== undefined) {
      const pkgP = Math.round(Number(updates.assumptionPackagingPaise));
      if (!Number.isFinite(pkgP) || pkgP < 0) {
        throw new ValidationError('Packaging assumption must be non-negative.');
      }
      draft.assumptionPackagingPaise = pkgP;
    }

    if (updates.assumptionShippingPaise !== undefined) {
      const shipP = Math.round(Number(updates.assumptionShippingPaise));
      if (!Number.isFinite(shipP) || shipP < 0) {
        throw new ValidationError('Shipping assumption must be non-negative.');
      }
      draft.assumptionShippingPaise = shipP;
    }

    if (updates.assumptionReturnReservePct !== undefined) {
      const resPct = Number(updates.assumptionReturnReservePct);
      if (!Number.isFinite(resPct) || resPct < 0 || resPct > 50) {
        throw new ValidationError('Return reserve percentage must be between 0% and 50%.');
      }
      draft.assumptionReturnReservePct = resPct;
    }

    if (updates.storeStatus !== undefined) {
      if (updates.storeStatus !== 'OPEN' && updates.storeStatus !== 'PAUSED') {
        throw new ValidationError('Store status must be OPEN or PAUSED.');
      }
      draft.storeStatus = updates.storeStatus;
    }

    if (updates.storePausedMessage !== undefined) {
      draft.storePausedMessage = String(updates.storePausedMessage || '').trim() ||
        'Our atelier is temporarily paused for bespoke crafting. Browsing remains open and orders will resume shortly.';
    }

    if (updates.storeResumeDate !== undefined) {
      draft.storeResumeDate = updates.storeResumeDate ? String(updates.storeResumeDate).trim() : null;
    }

    if (updates.codMaxPaise !== undefined) {
      if (updates.codMaxPaise < 0) {
        throw new ValidationError('COD maximum order value must be non-negative.');
      }
      draft.codMaxPaise = updates.codMaxPaise;
    }

    if (updates.codCourierChargePaise !== undefined) {
      if (updates.codCourierChargePaise < 0) {
        throw new ValidationError('COD courier charge must be non-negative.');
      }
      draft.codCourierChargePaise = updates.codCourierChargePaise;
    }

    if (updates.freeShippingThresholdPaise !== undefined) {
      if (updates.freeShippingThresholdPaise < 0) {
        throw new ValidationError('Free shipping threshold must be non-negative.');
      }
      draft.freeShippingThresholdPaise = updates.freeShippingThresholdPaise;
    }

    if (updates.standardShippingFeePaise !== undefined) {
      if (updates.standardShippingFeePaise < 0) {
        throw new ValidationError('Standard shipping fee must be non-negative.');
      }
      draft.standardShippingFeePaise = updates.standardShippingFeePaise;
    }

    if (updates.codOtpThresholdPaise !== undefined) {
      if (updates.codOtpThresholdPaise < 0) {
        throw new ValidationError('COD OTP threshold must be non-negative.');
      }
      draft.codOtpThresholdPaise = updates.codOtpThresholdPaise;
    }

    if (updates.standardLeadTimeDays !== undefined) {
      if (updates.standardLeadTimeDays < 1 || updates.standardLeadTimeDays > 30) {
        throw new ValidationError('Standard lead time must be between 1 and 30 days.');
      }
      draft.standardLeadTimeDays = Math.round(updates.standardLeadTimeDays);
    }

    if (updates.returnWindowDays !== undefined) {
      if (updates.returnWindowDays < 0 || updates.returnWindowDays > 30) {
        throw new ValidationError('Return window days must be between 0 and 30.');
      }
      draft.returnWindowDays = Math.round(updates.returnWindowDays);
    }

    if (updates.minReviewsForBadge !== undefined) {
      if (updates.minReviewsForBadge < 1 || updates.minReviewsForBadge > 20) {
        throw new ValidationError('Minimum verified reviews for star badge must be between 1 and 20.');
      }
      draft.minReviewsForBadge = Math.round(updates.minReviewsForBadge);
    }

    if (updates.paymentWindowMinutes !== undefined) {
      if (updates.paymentWindowMinutes < 5 || updates.paymentWindowMinutes > 30) {
        throw new ValidationError('UPI payment stock-hold window must be between 5 and 30 minutes.');
      }
      draft.paymentWindowMinutes = Math.round(updates.paymentWindowMinutes);
    }

    if (updates.alreadyPaidDelaySeconds !== undefined) {
      if (updates.alreadyPaidDelaySeconds < 0 || updates.alreadyPaidDelaySeconds > 600) {
        throw new ValidationError('Manual UTR prompt delay must be between 0 and 600 seconds.');
      }
      draft.alreadyPaidDelaySeconds = Math.round(updates.alreadyPaidDelaySeconds);
    }

    if (updates.referralFriendRewardPaise !== undefined) {
      if (updates.referralFriendRewardPaise < 0 || updates.referralFriendRewardPaise > 500000) {
        throw new ValidationError('Referral friend reward must be between ₹0 and ₹5,000.');
      }
      draft.referralFriendRewardPaise = Math.round(updates.referralFriendRewardPaise);
    }

    if (updates.referralAdvocateRewardPaise !== undefined) {
      if (updates.referralAdvocateRewardPaise < 0 || updates.referralAdvocateRewardPaise > 500000) {
        throw new ValidationError('Referral advocate reward must be between ₹0 and ₹5,000.');
      }
      draft.referralAdvocateRewardPaise = Math.round(updates.referralAdvocateRewardPaise);
    }

    if (updates.underReviewEtaText !== undefined) {
      draft.underReviewEtaText = String(updates.underReviewEtaText ?? '').trim().slice(0, 120);
    }

    if (updates.paymentApproverRoles !== undefined) {
      const allowedCandidates = ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR'];
      const cleaned = Array.isArray(updates.paymentApproverRoles)
        ? updates.paymentApproverRoles.filter((r) => allowedCandidates.includes(r))
        : [];
      if (cleaned.length === 0) {
        throw new ValidationError('At least one valid payment approver role is required.');
      }
      draft.paymentApproverRoles = Array.from(new Set(cleaned));
    }

    if (updates.gstStatus !== undefined) {
      if (!['none', 'composition', 'regular'].includes(updates.gstStatus)) {
        throw new ValidationError('Invalid gstStatus setting.');
      }
      draft.gstStatus = updates.gstStatus;
    }

    if (updates.taxInvoiceCaConfirmed !== undefined) {
      draft.taxInvoiceCaConfirmed = Boolean(updates.taxInvoiceCaConfirmed);
    }

    if (updates.studioGstin !== undefined) {
      const cleanGstin = String(updates.studioGstin ?? '').trim().toUpperCase();
      if (cleanGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)) {
        throw new ValidationError('Studio GSTIN must be a valid 15-character Indian GSTIN (e.g. 29ABCDE1234F1Z5).');
      }
      draft.studioGstin = cleanGstin;
    }

    if (updates.studioAddress !== undefined) {
      draft.studioAddress = String(updates.studioAddress ?? '').trim().slice(0, 240) || 'Bengaluru, Karnataka, India';
    }

    if (updates.receiptFooterNote !== undefined) {
      draft.receiptFooterNote =
        String(updates.receiptFooterNote ?? '').trim().slice(0, 280) ||
        'Thank you for choosing handcrafted artistry from NAVA Creations Bengaluru.';
    }

    if (updates.receiptLegalTitle !== undefined) {
      const cleanTitle = String(updates.receiptLegalTitle ?? '').trim().slice(0, 60) || 'Order Receipt';
      const wantsTaxInvoice = /\btax\s*invoice\b/i.test(cleanTitle);
      if (wantsTaxInvoice && !(draft.gstStatus === 'regular' && draft.taxInvoiceCaConfirmed)) {
        throw new ValidationError(
          'Document title cannot be set to "Tax Invoice" until GST status is Regular and CA confirmation is checked.'
        );
      }
      draft.receiptLegalTitle = cleanTitle;
    }

    if (draft.gstStatus === 'regular' && draft.taxInvoiceCaConfirmed && !draft.studioGstin) {
      throw new ValidationError(
        'Please save a valid 15-character Studio GSTIN before confirming CA-approved Tax Invoices.'
      );
    }
    if (draft.gstStatus !== 'regular' && updates.gstStatus !== undefined && updates.taxInvoiceCaConfirmed === undefined) {
      draft.taxInvoiceCaConfirmed = false;
    }

    if (updates.analyticsConsentRequired !== undefined) {
      draft.analyticsConsentRequired = Boolean(updates.analyticsConsentRequired);
    }

    if (updates.maxDirectQtyPerLine !== undefined) {
      const qtyCap = Math.round(Number(updates.maxDirectQtyPerLine));
      if (!Number.isFinite(qtyCap) || qtyCap < 1 || qtyCap > 100) {
        throw new ValidationError('Maximum direct quantity per line must be between 1 and 100.');
      }
      draft.maxDirectQtyPerLine = qtyCap;
    }

    if (updates.bankTransferThresholdPaise !== undefined) {
      const thresh = Math.round(Number(updates.bankTransferThresholdPaise));
      if (!Number.isFinite(thresh) || thresh < 0 || thresh > 50000000) {
        throw new ValidationError('Bank transfer threshold must be between ₹0 and ₹5,00,000.');
      }
      draft.bankTransferThresholdPaise = thresh;
    }

    if (updates.bankTransferAccountName !== undefined) {
      draft.bankTransferAccountName = updates.bankTransferAccountName.trim() || 'NAVA CREATIONS';
    }
    if (updates.bankTransferAccountNumber !== undefined) {
      draft.bankTransferAccountNumber = updates.bankTransferAccountNumber.trim();
    }
    if (updates.bankTransferIfsc !== undefined) {
      const cleanIfsc = updates.bankTransferIfsc.trim().toUpperCase();
      if (cleanIfsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
        throw new ValidationError('Bank transfer IFSC code must be 11 characters (e.g. HDFC0001234).');
      }
      draft.bankTransferIfsc = cleanIfsc;
    }
    if (updates.bankTransferBankName !== undefined) {
      draft.bankTransferBankName = updates.bankTransferBankName.trim();
    }

    if (updates.bankTransferEnabled === true && !isBankTransferConfigured(draft)) {
      throw new ValidationError(
        'Direct Bank Transfer cannot be enabled until valid bank account holder name, bank name, account number, and IFSC code are saved.'
      );
    }
    if (!isBankTransferConfigured(draft)) {
      draft.bankTransferEnabled = false;
    }
    if (updates.retainedOrderDays !== undefined) {
      const days = Math.round(Number(updates.retainedOrderDays));
      if (!Number.isFinite(days) || days < 90 || days > 3650) {
        throw new ValidationError('Order retention period must be between 90 and 3650 days.');
      }
      draft.retainedOrderDays = days;
    }
    if (updates.retainedSessionDays !== undefined) {
      const days = Math.round(Number(updates.retainedSessionDays));
      if (!Number.isFinite(days) || days < 7 || days > 365) {
        throw new ValidationError('Session and temporary upload retention must be between 7 and 365 days.');
      }
      draft.retainedSessionDays = days;
    }

    // Gifting & Bulk Programme Controls (Section 5)
    if (updates.bulkMinQty !== undefined) {
      const val = Math.round(Number(updates.bulkMinQty));
      if (!Number.isFinite(val) || val < 2 || val > 100) {
        throw new ValidationError('Minimum bulk programme quantity must be between 2 and 100 sets.');
      }
      draft.bulkMinQty = val;
    }
    if (updates.bulkTier1DiscountPct !== undefined) {
      const val = Math.round(Number(updates.bulkTier1DiscountPct));
      if (!Number.isFinite(val) || val < 1 || val > 40) {
        throw new ValidationError('Tier 1 bulk discount must be between 1% and 40%.');
      }
      draft.bulkTier1DiscountPct = val;
    }
    if (updates.bulkTier2MinQty !== undefined) {
      const val = Math.round(Number(updates.bulkTier2MinQty));
      if (!Number.isFinite(val) || val <= draft.bulkMinQty || val > 250) {
        throw new ValidationError('Tier 2 quantity must be greater than Tier 1 minimum and at most 250 sets.');
      }
      draft.bulkTier2MinQty = val;
    }
    if (updates.bulkTier2DiscountPct !== undefined) {
      const val = Math.round(Number(updates.bulkTier2DiscountPct));
      if (!Number.isFinite(val) || val < draft.bulkTier1DiscountPct || val > 50) {
        throw new ValidationError('Tier 2 discount must be at least Tier 1 discount and at most 50%.');
      }
      draft.bulkTier2DiscountPct = val;
    }
    if (updates.bulkTier3MinQty !== undefined) {
      const val = Math.round(Number(updates.bulkTier3MinQty));
      if (!Number.isFinite(val) || val <= draft.bulkTier2MinQty || val > 500) {
        throw new ValidationError('Tier 3 quantity must be greater than Tier 2 minimum and at most 500 sets.');
      }
      draft.bulkTier3MinQty = val;
    }
    if (updates.bulkTier3DiscountPct !== undefined) {
      const val = Math.round(Number(updates.bulkTier3DiscountPct));
      if (!Number.isFinite(val) || val < draft.bulkTier2DiscountPct || val > 60) {
        throw new ValidationError('Tier 3 discount must be at least Tier 2 discount and at most 60%.');
      }
      draft.bulkTier3DiscountPct = val;
    }
    if (updates.giftingMinOrderPaise !== undefined) {
      const val = Math.round(Number(updates.giftingMinOrderPaise));
      if (!Number.isFinite(val) || val < 0 || val > 10000000) {
        throw new ValidationError('Minimum gifting order value must be between ₹0 and ₹1,00,000.');
      }
      draft.giftingMinOrderPaise = val;
    }
    if (updates.quoteValidityDays !== undefined) {
      const val = Math.round(Number(updates.quoteValidityDays));
      if (!Number.isFinite(val) || val < 1 || val > 60) {
        throw new ValidationError('Quote validity must be between 1 and 60 days.');
      }
      draft.quoteValidityDays = val;
    }
    if (updates.upiLimitThresholdPaise !== undefined) {
      const val = Math.round(Number(updates.upiLimitThresholdPaise));
      if (!Number.isFinite(val) || val < 100000 || val > 20000000) {
        throw new ValidationError('UPI transaction limit must be between ₹1,000 and ₹2,00,000.');
      }
      draft.upiLimitThresholdPaise = val;
    }

    // Storefront Content & Appearance fields (Section 2)
    if (updates.announcementEnabled !== undefined) {
      draft.announcementEnabled = Boolean(updates.announcementEnabled);
    }
    if (updates.announcementText !== undefined) {
      draft.announcementText = validatePlainTextContent(
        updates.announcementText,
        'Announcement text',
        CONTENT_FIELD_LIMITS.announcementText,
        DEFAULT_STOREFRONT_CONTENT.announcementText
      );
    }
    if (updates.announcementLinkPath !== undefined) {
      draft.announcementLinkPath = validateContentLinkPath(
        updates.announcementLinkPath,
        'Announcement link',
        { allowHttps: true, allowEmpty: true, fallbackValue: '' }
      );
    }
    if (updates.announcementStartsAt !== undefined) {
      draft.announcementStartsAt = validateOptionalIsoDate(
        updates.announcementStartsAt,
        'Announcement start time'
      );
    }
    if (updates.announcementEndsAt !== undefined) {
      draft.announcementEndsAt = validateOptionalIsoDate(
        updates.announcementEndsAt,
        'Announcement end time'
      );
    }
    if (draft.announcementStartsAt && draft.announcementEndsAt) {
      if (new Date(draft.announcementEndsAt).getTime() <= new Date(draft.announcementStartsAt).getTime()) {
        throw new ValidationError('Announcement end date/time must be after start date/time.');
      }
    }
    if (updates.heroHeading !== undefined) {
      draft.heroHeading = validatePlainTextContent(
        updates.heroHeading,
        'Hero heading',
        CONTENT_FIELD_LIMITS.heroHeading,
        DEFAULT_STOREFRONT_CONTENT.heroHeading
      );
    }
    if (updates.heroSubheading !== undefined) {
      draft.heroSubheading = validatePlainTextContent(
        updates.heroSubheading,
        'Hero subheading',
        CONTENT_FIELD_LIMITS.heroSubheading,
        DEFAULT_STOREFRONT_CONTENT.heroSubheading
      );
    }
    if (updates.heroPrimaryCtaLabel !== undefined) {
      draft.heroPrimaryCtaLabel = validatePlainTextContent(
        updates.heroPrimaryCtaLabel,
        'Hero primary button label',
        CONTENT_FIELD_LIMITS.heroPrimaryCtaLabel,
        DEFAULT_STOREFRONT_CONTENT.heroPrimaryCtaLabel
      );
    }
    if (updates.heroPrimaryCtaPath !== undefined) {
      draft.heroPrimaryCtaPath = validateContentLinkPath(
        updates.heroPrimaryCtaPath,
        'Hero primary button path',
        {
          allowHttps: false,
          allowEmpty: false,
          fallbackValue: DEFAULT_STOREFRONT_CONTENT.heroPrimaryCtaPath,
        }
      );
    }
    if (updates.heroSecondaryCtaLabel !== undefined) {
      draft.heroSecondaryCtaLabel = validatePlainTextContent(
        updates.heroSecondaryCtaLabel,
        'Hero secondary button label',
        CONTENT_FIELD_LIMITS.heroSecondaryCtaLabel,
        DEFAULT_STOREFRONT_CONTENT.heroSecondaryCtaLabel
      );
    }
    if (updates.heroSecondaryCtaPath !== undefined) {
      draft.heroSecondaryCtaPath = validateContentLinkPath(
        updates.heroSecondaryCtaPath,
        'Hero secondary button path',
        {
          allowHttps: false,
          allowEmpty: false,
          fallbackValue: DEFAULT_STOREFRONT_CONTENT.heroSecondaryCtaPath,
        }
      );
    }
    if (updates.promoBannerEnabled !== undefined) {
      draft.promoBannerEnabled = Boolean(updates.promoBannerEnabled);
    }
    if (updates.promoBannerEyebrow !== undefined) {
      draft.promoBannerEyebrow = validatePlainTextContent(
        updates.promoBannerEyebrow,
        'Promotional banner eyebrow',
        CONTENT_FIELD_LIMITS.promoBannerEyebrow,
        ''
      );
    }
    if (updates.promoBannerTitle !== undefined) {
      draft.promoBannerTitle = validatePlainTextContent(
        updates.promoBannerTitle,
        'Promotional banner headline',
        CONTENT_FIELD_LIMITS.promoBannerTitle,
        DEFAULT_STOREFRONT_CONTENT.promoBannerTitle
      );
    }
    if (updates.promoBannerSubtitle !== undefined) {
      draft.promoBannerSubtitle = validatePlainTextContent(
        updates.promoBannerSubtitle,
        'Promotional banner subtitle',
        CONTENT_FIELD_LIMITS.promoBannerSubtitle,
        ''
      );
    }
    if (updates.promoBannerDesktopImageUrl !== undefined) {
      draft.promoBannerDesktopImageUrl = validateContentLinkPath(
        updates.promoBannerDesktopImageUrl,
        'Promotional banner desktop image URL',
        { allowHttps: true, allowEmpty: true, fallbackValue: '' }
      );
    }
    if (updates.promoBannerMobileImageUrl !== undefined) {
      draft.promoBannerMobileImageUrl = validateContentLinkPath(
        updates.promoBannerMobileImageUrl,
        'Promotional banner mobile image URL',
        { allowHttps: true, allowEmpty: true, fallbackValue: '' }
      );
    }
    if (updates.promoBannerCtaLabel !== undefined) {
      draft.promoBannerCtaLabel = validatePlainTextContent(
        updates.promoBannerCtaLabel,
        'Promotional banner CTA label',
        CONTENT_FIELD_LIMITS.promoBannerCtaLabel,
        DEFAULT_STOREFRONT_CONTENT.promoBannerCtaLabel
      );
    }
    if (updates.promoBannerCtaPath !== undefined) {
      draft.promoBannerCtaPath = validateContentLinkPath(
        updates.promoBannerCtaPath,
        'Promotional banner CTA link',
        {
          allowHttps: false,
          allowEmpty: true,
          fallbackValue: DEFAULT_STOREFRONT_CONTENT.promoBannerCtaPath,
        }
      );
    }
    if (updates.promoBannerStartsAt !== undefined) {
      draft.promoBannerStartsAt = validateOptionalIsoDate(
        updates.promoBannerStartsAt,
        'Promotional banner start time'
      );
    }
    if (updates.promoBannerEndsAt !== undefined) {
      draft.promoBannerEndsAt = validateOptionalIsoDate(
        updates.promoBannerEndsAt,
        'Promotional banner end time'
      );
    }
    if (draft.promoBannerStartsAt && draft.promoBannerEndsAt) {
      if (new Date(draft.promoBannerEndsAt).getTime() <= new Date(draft.promoBannerStartsAt).getTime()) {
        throw new ValidationError('Promotional banner end date/time must be after start date/time.');
      }
    }
    if (updates.contentEditorRoles !== undefined) {
      const allowedCandidates = ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR', 'CATALOG_EDITOR'];
      const cleaned = Array.isArray(updates.contentEditorRoles)
        ? updates.contentEditorRoles.filter((r) => allowedCandidates.includes(r))
        : [];
      if (cleaned.length === 0) {
        throw new ValidationError('At least one valid content editor role is required.');
      }
      draft.contentEditorRoles = Array.from(new Set(cleaned));
    }

    draft.updatedAt = new Date().toISOString();

    if (isDatabaseAvailable()) {
      const db = options?.tx ?? prisma;
      try {
        // 1. Persist directly to dynamic StoreSettings model (store_configurations table)
        try {
          const upsertedDynamic = await db.storeSettings.upsert({
            where: { id: 'default-store-settings' },
            create: {
              id: 'default-store-settings',
              supportPhone: draft.whatsappDisplay,
              upiVpa: draft.upiVpa,
              merchantName: draft.merchantName,
              codEnabled: draft.codEnabled,
            },
            update: {
              supportPhone: draft.whatsappDisplay,
              upiVpa: draft.upiVpa,
              merchantName: draft.merchantName,
              codEnabled: draft.codEnabled,
            },
          });
          if (upsertedDynamic?.updatedAt) {
            draft.updatedAt = upsertedDynamic.updatedAt.toISOString();
          }
        } catch (_configErr) {
          // Ignore if table not provisioned
        }

        // 2. Persist legacy JSON blob cleanly with matched timestamp
        const upsertedSetting = await db.storeSetting.upsert({
          where: { key: 'studio_settings' },
          create: {
            key: 'studio_settings',
            value: JSON.stringify(draft),
          },
          update: {
            value: JSON.stringify(draft),
          },
        });
        if (!draft.updatedAt && upsertedSetting?.updatedAt) {
          draft.updatedAt = upsertedSetting.updatedAt.toISOString();
        }
      } catch (dbErr) {
        if (options?.tx || process.env.NODE_ENV === 'production') {
          throw dbErr instanceof Error
            ? dbErr
            : new Error('Failed to persist studio settings to database in production');
        }
      }
    }

    Object.assign(currentSettings, draft);
    return { ...draft };
  }

  /**
   * Resets settings back to baseline defaults for automated testing.
   */
  static resetForTesting(): void {
    Object.assign(currentSettings, BASELINE_SETTINGS);
  }

  /**
   * Authoritative dynamic calculation of shipping fee based on net payable and settings.
   */
  static calculateShipping(subtotalPaise: number, settings?: StudioSettingsDto): number {
    const active = settings || currentSettings;
    if (subtotalPaise >= active.freeShippingThresholdPaise) {
      return 0;
    }
    return active.standardShippingFeePaise;
  }

  /**
   * Updates storefront content settings with role enforcement and per-field audit logging.
   */
  static async updateContentSettings(
    updates: Partial<StorefrontContentSettings>,
    actor: { userId: string; role: string; action?: 'CONTENT_UPDATED' | 'CONTENT_RESTORED' }
  ): Promise<{ settings: StudioSettingsDto; changedFields: string[] }> {
    const before = await this.getSettings();
    const allowedRoles = before.contentEditorRoles || DEFAULT_STOREFRONT_CONTENT.contentEditorRoles;
    if (!allowedRoles.includes(actor.role)) {
      const err = new Error(`Role "${actor.role}" is not permitted to edit storefront content.`);
      (err as Error & { status?: number }).status = 403;
      throw err;
    }

    const updated = await this.updateSettings(updates);
    const trackedFields: Array<keyof StorefrontContentSettings> = [
      'announcementEnabled',
      'announcementText',
      'announcementLinkPath',
      'announcementStartsAt',
      'announcementEndsAt',
      'heroHeading',
      'heroSubheading',
      'heroPrimaryCtaLabel',
      'heroPrimaryCtaPath',
      'heroSecondaryCtaLabel',
      'heroSecondaryCtaPath',
      'promoBannerEnabled',
      'promoBannerEyebrow',
      'promoBannerTitle',
      'promoBannerSubtitle',
      'promoBannerDesktopImageUrl',
      'promoBannerMobileImageUrl',
      'promoBannerCtaLabel',
      'promoBannerCtaPath',
      'promoBannerStartsAt',
      'promoBannerEndsAt',
      'contentEditorRoles',
    ];

    const changedFields: string[] = [];
    for (const field of trackedFields) {
      if (updates[field] === undefined) continue;
      const oldVal = before[field];
      const newVal = updated[field];
      if (JSON.stringify(oldVal) === JSON.stringify(newVal)) continue;
      changedFields.push(field);

      if (isDatabaseAvailable()) {
        try {
          await prisma.auditLog.create({
            data: {
              userId: actor.userId && actor.userId !== 'dev-store-manager' ? actor.userId : null,
              action: actor.action || 'CONTENT_UPDATED',
              entity: 'STOREFRONT_CONTENT',
              entityId: 'studio_settings',
              oldValues: { field, value: oldVal as never },
              newValues: { field, value: newVal as never, actorRole: actor.role },
            },
          });
        } catch {
          // Non-fatal if audit log write fails in degraded mode
        }
      }
    }

    return { settings: updated, changedFields };
  }

  /**
   * Returns recent storefront content audit log entries for one-click restore.
   */
  static async getRecentContentChanges(limit = 20): Promise<
    Array<{
      id: string;
      action: string;
      field: string;
      oldValue: unknown;
      newValue: unknown;
      actorRole: string;
      actorName: string;
      createdAt: string;
    }>
  > {
    if (!isDatabaseAvailable()) return [];
    try {
      const logs = await prisma.auditLog.findMany({
        where: { entity: 'STOREFRONT_CONTENT' },
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: {
          user: { select: { name: true, email: true, role: true } },
        },
      });

      return logs.map((l) => {
        const oldObj = (l.oldValues && typeof l.oldValues === 'object' ? l.oldValues : {}) as Record<string, unknown>;
        const newObj = (l.newValues && typeof l.newValues === 'object' ? l.newValues : {}) as Record<string, unknown>;
        return {
          id: l.id,
          action: l.action,
          field: String(newObj.field || oldObj.field || ''),
          oldValue: oldObj.value,
          newValue: newObj.value,
          actorRole: String(newObj.actorRole || l.user?.role || 'ADMIN'),
          actorName: l.user?.name || l.user?.email || String(newObj.actorRole || 'Studio Admin'),
          createdAt: l.createdAt.toISOString(),
        };
      });
    } catch {
      return [];
    }
  }
}
