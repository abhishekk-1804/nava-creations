export type PromotionType = 'PERCENTAGE' | 'FLAT_AMOUNT';

export const PROMO_KINDS = [
  'PERCENTAGE',
  'FLAT_AMOUNT',
  'CAPPED_PERCENTAGE',
  'TIERED_SPEND',
  'FIRST_ORDER',
  'VIP_SEGMENT',
  'CATEGORY_DISCOUNT',
  'COLLECTION_DISCOUNT',
  'PRODUCT_DISCOUNT',
  'BOGO',
  'BUNDLE_DISCOUNT',
  'FREE_GIFT_THRESHOLD',
  'FREE_SHIPPING',
  'PREPAID_UPI_INCENTIVE',
  'GIFT_VOUCHER',
  'REFERRAL_COUPON',
  'AUTO_CART',
  'BULK_EXTRA',
] as const;

export type PromoKind = (typeof PROMO_KINDS)[number];

export type StackingMode = 'EXCLUSIVE' | 'STACKABLE' | 'PRIORITY_HIGHEST';

export interface TieredSpendRule {
  minPaise: number;
  type: PromotionType;
  value: number;
  maxDiscountPaise?: number | null;
}

export interface PromoRulesConfig {
  tiers?: TieredSpendRule[];
  buyQty?: number;
  getQty?: number;
  getDiscountPct?: number; // 100 = free, 50 = 50% off
  minBundleQty?: number;
  requireAllEligibleProducts?: boolean;
  freeGiftTitle?: string;
  freeGiftSku?: string;
  freeGiftValuePaise?: number;
  segments?: string[]; // e.g. ['VIP', 'REPEAT', 'BRIDAL']
  minLifetimeSpendPaise?: number;
  minTotalQty?: number; // For BULK_EXTRA
  ownerUserId?: string | null;
  ownerPhone?: string | null;
  ownerEmail?: string | null;
  referrerRewardPaise?: number | null;
  remainingBalancePaise?: number | null;
}

export interface CouponDto {
  id: string;
  campaignId?: string | null;
  code: string;
  title?: string | null;
  description: string;
  type: PromotionType;
  promoKind?: PromoKind;
  value: number; // Percentage (1-100) or Flat Amount in Paise
  minOrderPaise: number;
  maxDiscountPaise?: number | null;
  isActive: boolean;
  isTest?: boolean;
  validFrom?: string | null;
  validUntil?: string | null;
  usageCount: number;
  usageLimit?: number | null;
  perCustomerLimit?: number | null;
  stackingMode?: StackingMode;
  priority?: number;
  autoApply?: boolean;
  firstOrderOnly?: boolean;
  eligiblePaymentMethods?: string[];
  eligibleCategoryIds?: string[];
  eligibleCollectionIds?: string[];
  eligibleProductIds?: string[];
  rulesConfig?: PromoRulesConfig | null;
  marginFloorPct?: number;
  marginOverrideApprovedBy?: string | null;
  marginOverrideReason?: string | null;
}

export interface PromotionCartItem {
  productId: string;
  variantId?: string;
  sku?: string;
  title?: string;
  categoryId?: string | null;
  collectionIds?: string[];
  quantity: number;
  unitPricePaise: number;
  costPricePaise?: number | null;
}

export interface PromotionEvaluationContext {
  subtotalPaise: number;
  shippingPaise?: number;
  paymentMethod?: string | null;
  items?: PromotionCartItem[];
  userId?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
  isFirstOrder?: boolean;
  priorVerifiedOrderCount?: number;
  customerRedemptionCount?: number;
  customerSegment?: string | null;
  customerLifetimeSpendPaise?: number;
  currentDate?: Date;
}

export interface FreeGiftAllocation {
  title: string;
  sku: string;
  valuePaise: number;
}

export interface MarginEvaluationResult {
  marginFloorPct: number;
  eligibleSubtotalPaise: number;
  netAfterDiscountPaise: number;
  totalKnownCogsPaise: number;
  knownCogsRevenuePaise: number;
  effectiveMarginPct: number | null;
  withinFloor: boolean;
  breachedByPct: number;
  missingCogsCount: number;
}

export interface DiscountCalculationResult {
  isValid: boolean;
  couponId?: string;
  couponCode: string;
  promoKind?: PromoKind;
  discountPaise: number;
  shippingDiscountPaise?: number;
  shippingWaived?: boolean;
  freeGift?: FreeGiftAllocation | null;
  discountRupees: string;
  originalSubtotalPaise: number;
  discountedSubtotalPaise: number;
  eligibleSubtotalPaise?: number;
  stackingMode?: StackingMode;
  explanation?: string;
  rejectionReason?: string;
  marginCheck?: MarginEvaluationResult;
}
