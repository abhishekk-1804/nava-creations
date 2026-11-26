import { CONFIG } from './config';
import { ValidationError } from '@nava/shared';
import { prisma } from '@nava/db';

export interface StudioSettingsDto {
  whatsappNumber: string;
  whatsappDisplay: string;
  supportPhone?: string;
  instagramHandle: string;
  upiVpa: string;
  merchantName: string;
  merchantQrUrl: string;
  isMerchantConfirmed: boolean;
  codEnabled: boolean;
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
  updatedAt: string;
}

function isDatabaseAvailable(): boolean {
  const url = process.env.DATABASE_URL;
  return Boolean(url && url.trim() !== '' && !url.includes('placeholder') && !url.includes('ep-sample'));
}

// Global singleton for in-memory settings persistence across route reloads / offline fallback
const globalForSettings = globalThis as unknown as {
  __nava_studio_settings__?: StudioSettingsDto;
};

const BASELINE_SETTINGS: StudioSettingsDto = {
  whatsappNumber: CONFIG.whatsapp.number,
  whatsappDisplay: CONFIG.whatsapp.displayNumber,
  instagramHandle: CONFIG.social.instagramHandle,
  upiVpa: CONFIG.payment.upiVpa || '',
  merchantName: CONFIG.payment.merchantName,
  merchantQrUrl: CONFIG.payment.merchantQrUrl || '',
  isMerchantConfirmed: CONFIG.payment.isMerchantConfirmed,
  codEnabled: CONFIG.payment.codEnabled,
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
  updatedAt: new Date().toISOString(),
};

if (!globalForSettings.__nava_studio_settings__) {
  globalForSettings.__nava_studio_settings__ = { ...BASELINE_SETTINGS };
}

const currentSettings = globalForSettings.__nava_studio_settings__;

export class SettingsService {
  /**
   * Retrieves current studio settings.
   * If database is available, queries PostgreSQL store_settings table.
   * Otherwise falls back to in-memory configuration.
   */
  static async getSettings(): Promise<StudioSettingsDto> {
    if (isDatabaseAvailable()) {
      try {
        // Query dynamic StoreSettings model (store_configurations table) first
        let dynamicConfig = null;
        try {
          dynamicConfig = await prisma.storeSettings.findFirst({
            orderBy: { updatedAt: 'desc' },
          });
        } catch {
          // Table might not exist yet or offline
        }

        const record = await prisma.storeSetting.findUnique({
          where: { key: 'studio_settings' },
        });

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
          dynamicConfig?.upiVpa ||
          parsed.upiVpa ||
          CONFIG.payment.upiVpa ||
          ''
        ).trim();
        const merchantName = dynamicConfig?.merchantName || parsed.merchantName || CONFIG.payment.merchantName;
        const supportPhone = dynamicConfig?.supportPhone || parsed.whatsappDisplay || CONFIG.whatsapp.displayNumber;
        const codEnabled = dynamicConfig !== null && dynamicConfig !== undefined
          ? dynamicConfig.codEnabled
          : (envCodDisabled ? false : (parsed.codEnabled ?? CONFIG.payment.codEnabled));
        const isMerchantConfirmed = dynamicConfig !== null && dynamicConfig !== undefined
          ? Boolean(dynamicConfig.upiVpa && dynamicConfig.upiVpa !== 'UNCONFIGURED_MERCHANT_VPA')
          : (envUpiApproved ? true : (parsed.isMerchantConfirmed ?? CONFIG.payment.isMerchantConfirmed));

        const merged: StudioSettingsDto = {
          ...BASELINE_SETTINGS,
          ...parsed,
          upiVpa,
          merchantName,
          whatsappDisplay: supportPhone,
          whatsappNumber: supportPhone.replace(/[^\d]/g, ''),
          supportPhone,
          codEnabled,
          isMerchantConfirmed,
          updatedAt: dynamicConfig?.updatedAt
            ? dynamicConfig.updatedAt.toISOString()
            : (record?.updatedAt ? record.updatedAt.toISOString() : new Date().toISOString()),
        };

        // Keep memory cache updated
        Object.assign(currentSettings, merged);
        return merged;
      } catch (_dbError) {
        // Fall back to memory on error
      }
    }

    return { ...currentSettings };
  }

  /**
   * Updates studio settings.
   * Persists changes to PostgreSQL store_settings table and local memory cache.
   */
  static async updateSettings(updates: Partial<StudioSettingsDto>): Promise<StudioSettingsDto> {
    const base = await this.getSettings();
    const draft: StudioSettingsDto = { ...base };

    if (updates.whatsappNumber !== undefined) {
      const cleanNum = updates.whatsappNumber.replace(/[^\d]/g, '');
      if (cleanNum.length < 10) {
        throw new ValidationError('WhatsApp phone number must be at least 10 digits.');
      }
      draft.whatsappNumber = cleanNum;
    }

    if (updates.whatsappDisplay !== undefined) {
      draft.whatsappDisplay = updates.whatsappDisplay.trim();
      draft.supportPhone = updates.whatsappDisplay.trim();
    }

    if (updates.supportPhone !== undefined) {
      draft.whatsappDisplay = updates.supportPhone.trim();
      draft.supportPhone = updates.supportPhone.trim();
      const cleanNum = updates.supportPhone.replace(/[^\d]/g, '');
      if (cleanNum.length >= 10) {
        draft.whatsappNumber = cleanNum;
      }
    }

    if (updates.upiVpa !== undefined) {
      const cleanVpa = updates.upiVpa.trim();
      if (cleanVpa && !/^[\w.\-]+@[\w.\-]+$/.test(cleanVpa)) {
        throw new ValidationError('Please enter a valid UPI VPA format (e.g. business@bank).');
      }
      draft.upiVpa = cleanVpa;
    }

    if (updates.merchantName !== undefined) {
      draft.merchantName = updates.merchantName.trim() || 'NAVA CREATIONS';
    }

    if (updates.merchantQrUrl !== undefined) {
      draft.merchantQrUrl = updates.merchantQrUrl.trim();
    }

    if (updates.isMerchantConfirmed !== undefined) {
      draft.isMerchantConfirmed = Boolean(updates.isMerchantConfirmed);
    }

    if (updates.codEnabled !== undefined) {
      draft.codEnabled = Boolean(updates.codEnabled);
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
      const cleanEta = String(updates.underReviewEtaText).trim();
      if (cleanEta) {
        draft.underReviewEtaText = cleanEta;
      }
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
      draft.bankTransferIfsc = updates.bankTransferIfsc.trim().toUpperCase();
    }
    if (updates.bankTransferBankName !== undefined) {
      draft.bankTransferBankName = updates.bankTransferBankName.trim();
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

    draft.updatedAt = new Date().toISOString();

    if (isDatabaseAvailable()) {
      try {
        // 1. Persist directly to dynamic StoreSettings model (store_configurations table)
        try {
          await prisma.storeSettings.upsert({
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
        } catch (_configErr) {
          // Ignore if table not provisioned
        }

        // 2. Persist legacy JSON blob
        await prisma.storeSetting.upsert({
          where: { key: 'studio_settings' },
          create: {
            key: 'studio_settings',
            value: JSON.stringify(draft),
          },
          update: {
            value: JSON.stringify(draft),
          },
        });
      } catch (dbErr) {
        if (process.env.NODE_ENV === 'production') {
          throw new Error('Failed to persist studio settings to database in production');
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
}
