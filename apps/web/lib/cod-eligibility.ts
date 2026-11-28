import type { StudioSettingsDto } from './settings-service';
import { CONFIG } from './config';

export interface CodProductRuleInput {
  id?: string;
  name?: string;
  categoryId?: string | null;
  codEligibility?: string | null;
  isMadeToOrder?: boolean;
  isCustomisable?: boolean;
}

export interface CodEligibilityInput {
  settings: Pick<
    StudioSettingsDto,
    | 'codEnabled'
    | 'codMaxPaise'
    | 'codBlockedPincodes'
    | 'codRiskPhones'
    | 'codBlockCustomised'
  > & {
    codAllowedPincodes?: string[];
    codBlockedCategoryIds?: string[];
  };
  payablePaise: number;
  postalCode?: string | null;
  customerPhone?: string | null;
  products?: CodProductRuleInput[];
}

export interface CodEligibilityResult {
  eligible: boolean;
  reason: string | null;
}

function normalizePhone10(raw?: string | null): string {
  const digits = (raw || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Authoritative server-side COD eligibility evaluation.
 * Enforced on checkout preview, order creation, and quote-to-order conversion.
 */
export function evaluateCodEligibility(input: CodEligibilityInput): CodEligibilityResult {
  const { settings, payablePaise } = input;
  const isCodEnabled = Boolean(settings.codEnabled) && CONFIG.payment.codEnabled;
  if (!isCodEnabled) {
    return { eligible: false, reason: 'Cash on Delivery is currently disabled by store management.' };
  }
  if (!CONFIG.payment.codPolicyApproved) {
    return { eligible: false, reason: 'Cash on Delivery policy is not approved by store management.' };
  }

  const maxCodPaise = settings.codMaxPaise || CONFIG.payment.codMaxPaise || 500000;
  if (payablePaise > maxCodPaise) {
    return {
      eligible: false,
      reason: `Cash on Delivery is available for orders up to ₹${(maxCodPaise / 100).toLocaleString('en-IN')}. Please select UPI or Bank Transfer.`,
    };
  }

  const blockedCats = Array.isArray(settings.codBlockedCategoryIds) ? settings.codBlockedCategoryIds : [];
  const products = input.products || [];
  for (const prod of products) {
    const rule = (prod.codEligibility || 'INHERIT').toUpperCase();
    if (rule === 'BLOCKED') {
      return {
        eligible: false,
        reason: 'Cash on Delivery is unavailable for one or more selected pieces. Please pay via UPI or Bank Transfer.',
      };
    }
    if (rule !== 'ALLOWED' && prod.categoryId && blockedCats.includes(prod.categoryId)) {
      return {
        eligible: false,
        reason: 'Cash on Delivery is unavailable for this category. Please pay via UPI or Bank Transfer.',
      };
    }
    if (settings.codBlockCustomised && rule !== 'ALLOWED' && (prod.isMadeToOrder || prod.isCustomisable)) {
      return {
        eligible: false,
        reason: 'Cash on Delivery is unavailable for made-to-order or customised pieces. Please pay via UPI or Bank Transfer.',
      };
    }
  }

  const cleanPin = (input.postalCode || '').replace(/\D/g, '').slice(0, 6);
  const blockedPins = Array.isArray(settings.codBlockedPincodes) ? settings.codBlockedPincodes : [];
  if (cleanPin && blockedPins.includes(cleanPin)) {
    return {
      eligible: false,
      reason: `Cash on Delivery is unavailable for pincode ${cleanPin}. Please pay via UPI or Bank Transfer.`,
    };
  }
  const allowedPins = Array.isArray(settings.codAllowedPincodes) ? settings.codAllowedPincodes : [];
  if (cleanPin && allowedPins.length > 0 && !allowedPins.includes(cleanPin)) {
    return {
      eligible: false,
      reason: `Cash on Delivery is not enabled for pincode ${cleanPin}. Please pay via UPI or Bank Transfer.`,
    };
  }

  const cleanPhone = normalizePhone10(input.customerPhone);
  const riskPhones = Array.isArray(settings.codRiskPhones) ? settings.codRiskPhones : [];
  if (cleanPhone && riskPhones.some((p) => normalizePhone10(p) === cleanPhone)) {
    return {
      eligible: false,
      reason: 'Cash on Delivery is unavailable for this order. Please pay via UPI or Bank Transfer.',
    };
  }

  return { eligible: true, reason: null };
}
