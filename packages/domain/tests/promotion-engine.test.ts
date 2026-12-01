import { describe, it, expect } from 'vitest';
import { PromotionEngine, CouponDto, PromotionCartItem } from '../src/index.js';

describe('PromotionEngine Domain Unit Tests', () => {
  const samplePercentageCoupon: CouponDto = {
    id: 'coup-1',
    code: 'BRIDAL10',
    description: '10% off bridal edits',
    type: 'PERCENTAGE',
    value: 10,
    minOrderPaise: 200000, // ₹2,000
    maxDiscountPaise: 50000, // ₹500 cap
    isActive: true,
    usageCount: 5,
    usageLimit: 100,
  };

  const sampleFlatCoupon: CouponDto = {
    id: 'coup-2',
    code: 'NAVA200',
    description: 'Flat ₹200 off',
    type: 'FLAT_AMOUNT',
    value: 20000, // ₹200
    minOrderPaise: 150000, // ₹1,500
    isActive: true,
    usageCount: 0,
  };

  const sampleItems: PromotionCartItem[] = [
    {
      productId: 'prod-1',
      variantId: 'var-1',
      categoryId: 'cat-bridal',
      collectionIds: ['col-bridal', 'col-silk'],
      quantity: 2,
      unitPricePaise: 200000,
      costPricePaise: 110000,
    },
    {
      productId: 'prod-2',
      variantId: 'var-2',
      categoryId: 'cat-daily',
      collectionIds: ['col-daily'],
      quantity: 1,
      unitPricePaise: 120000,
      costPricePaise: 65000,
    },
  ];

  it('calculates 10% percentage discount on qualifying subtotal', () => {
    const res = PromotionEngine.calculateDiscount(samplePercentageCoupon, 300000);
    expect(res.isValid).toBe(true);
    expect(res.couponCode).toBe('BRIDAL10');
    expect(res.discountPaise).toBe(30000);
    expect(res.discountRupees).toBe('300.00');
    expect(res.discountedSubtotalPaise).toBe(270000);
  });

  it('enforces maximum discount ceiling on percentage coupons', () => {
    const res = PromotionEngine.calculateDiscount(samplePercentageCoupon, 1000000);
    expect(res.isValid).toBe(true);
    expect(res.discountPaise).toBe(50000);
    expect(res.discountRupees).toBe('500.00');
    expect(res.discountedSubtotalPaise).toBe(950000);
  });

  it('rejects coupon if order subtotal is below minimum order threshold', () => {
    const res = PromotionEngine.calculateDiscount(samplePercentageCoupon, 180000);
    expect(res.isValid).toBe(false);
    expect(res.discountPaise).toBe(0);
    expect(res.rejectionReason).toContain('Minimum order value of ₹2,000');
  });

  it('calculates flat amount discount accurately', () => {
    const res = PromotionEngine.calculateDiscount(sampleFlatCoupon, 250000);
    expect(res.isValid).toBe(true);
    expect(res.discountPaise).toBe(20000);
    expect(res.discountRupees).toBe('200.00');
    expect(res.discountedSubtotalPaise).toBe(230000);
  });

  it('rejects inactive or disabled coupons', () => {
    const inactive: CouponDto = { ...samplePercentageCoupon, isActive: false };
    const res = PromotionEngine.calculateDiscount(inactive, 300000);
    expect(res.isValid).toBe(false);
    expect(res.rejectionReason).toContain('inactive or disabled');
  });

  it('rejects coupons that have reached their redemption limit', () => {
    const exhausted: CouponDto = { ...samplePercentageCoupon, usageCount: 50, usageLimit: 50 };
    const res = PromotionEngine.calculateDiscount(exhausted, 300000);
    expect(res.isValid).toBe(false);
    expect(res.rejectionReason).toContain('maximum redemption limit');
  });

  it('rejects expired coupons based on validUntil timestamp', () => {
    const expired: CouponDto = {
      ...samplePercentageCoupon,
      validUntil: '2025-01-01T00:00:00.000Z',
    };
    const res = PromotionEngine.calculateDiscount(expired, 300000, new Date('2026-11-12T00:00:00.000Z'));
    expect(res.isValid).toBe(false);
    expect(res.rejectionReason).toContain('has expired');
  });

  it('normalizes coupon code format (case and spacing)', () => {
    expect(PromotionEngine.normalizeCode(' bridal-10 ')).toBe('BRIDAL-10');
    expect(PromotionEngine.normalizeCode('nava_festive ')).toBe('NAVA_FESTIVE');
  });

  it('supports CAPPED_PERCENTAGE, TIERED_SPEND, FIRST_ORDER, and VIP_SEGMENT', () => {
    const capped = PromotionEngine.evaluate(
      { ...samplePercentageCoupon, code: 'CAP20', promoKind: 'CAPPED_PERCENTAGE', value: 20, maxDiscountPaise: 40000 },
      { subtotalPaise: 500000 }
    );
    expect(capped.isValid).toBe(true);
    expect(capped.discountPaise).toBe(40000);

    const tieredCoupon: CouponDto = {
      id: 'c-tier',
      code: 'TIERED',
      description: 'Tiered spend discount',
      type: 'FLAT_AMOUNT',
      promoKind: 'TIERED_SPEND',
      value: 10000,
      minOrderPaise: 0,
      isActive: true,
      usageCount: 0,
      rulesConfig: {
        tiers: [
          { minPaise: 200000, type: 'FLAT_AMOUNT', value: 20000 },
          { minPaise: 500000, type: 'PERCENTAGE', value: 15, maxDiscountPaise: 120000 },
        ],
      },
    };
    expect(PromotionEngine.evaluate(tieredCoupon, { subtotalPaise: 520000 }).discountPaise).toBe(78000);
    expect(PromotionEngine.evaluate(tieredCoupon, { subtotalPaise: 250000 }).discountPaise).toBe(20000);
    expect(PromotionEngine.evaluate(tieredCoupon, { subtotalPaise: 100000 }).isValid).toBe(false);

    const firstOrder: CouponDto = {
      ...sampleFlatCoupon,
      code: 'WELCOME250',
      promoKind: 'FIRST_ORDER',
      firstOrderOnly: true,
      value: 25000,
    };
    expect(PromotionEngine.evaluate(firstOrder, { subtotalPaise: 300000, priorVerifiedOrderCount: 0 }).isValid).toBe(true);
    expect(PromotionEngine.evaluate(firstOrder, { subtotalPaise: 300000, priorVerifiedOrderCount: 2 }).isValid).toBe(false);

    const vip: CouponDto = {
      ...samplePercentageCoupon,
      code: 'VIP15',
      promoKind: 'VIP_SEGMENT',
      value: 15,
      maxDiscountPaise: null,
      rulesConfig: { segments: ['VIP'], minLifetimeSpendPaise: 1000000 },
    };
    expect(PromotionEngine.evaluate(vip, { subtotalPaise: 300000, customerSegment: 'VIP' }).discountPaise).toBe(45000);
    expect(PromotionEngine.evaluate(vip, { subtotalPaise: 300000, customerSegment: 'NEW' }).isValid).toBe(false);
  });

  it('supports CATEGORY_DISCOUNT, COLLECTION_DISCOUNT, PRODUCT_DISCOUNT, BOGO, and BUNDLE_DISCOUNT', () => {
    const catCoupon: CouponDto = {
      ...samplePercentageCoupon,
      code: 'CAT10',
      promoKind: 'CATEGORY_DISCOUNT',
      eligibleCategoryIds: ['cat-bridal'],
      maxDiscountPaise: null,
    };
    // Only prod-1 matches (2 * 200000 = 400000 -> 10% = 40000)
    const catRes = PromotionEngine.evaluate(catCoupon, { subtotalPaise: 520000, items: sampleItems });
    expect(catRes.isValid).toBe(true);
    expect(catRes.eligibleSubtotalPaise).toBe(400000);
    expect(catRes.discountPaise).toBe(40000);

    const colCoupon: CouponDto = {
      ...samplePercentageCoupon,
      code: 'SILK10',
      promoKind: 'COLLECTION_DISCOUNT',
      eligibleCollectionIds: ['col-silk'],
      maxDiscountPaise: null,
    };
    expect(PromotionEngine.evaluate(colCoupon, { subtotalPaise: 520000, items: sampleItems }).discountPaise).toBe(40000);

    const prodCoupon: CouponDto = {
      ...samplePercentageCoupon,
      code: 'PROD500',
      promoKind: 'PRODUCT_DISCOUNT',
      type: 'FLAT_AMOUNT',
      value: 50000,
      eligibleProductIds: ['prod-2'],
      minOrderPaise: 0,
    };
    expect(PromotionEngine.evaluate(prodCoupon, { subtotalPaise: 520000, items: sampleItems }).discountPaise).toBe(50000);

    const bogoCoupon: CouponDto = {
      ...samplePercentageCoupon,
      code: 'B2G1',
      promoKind: 'BOGO',
      minOrderPaise: 0,
      rulesConfig: { buyQty: 2, getQty: 1, getDiscountPct: 50 },
    };
    // Total 3 items: [120000, 200000, 200000], cheapest = 120000 -> 50% = 60000
    expect(PromotionEngine.evaluate(bogoCoupon, { subtotalPaise: 520000, items: sampleItems }).discountPaise).toBe(60000);

    const bundleCoupon: CouponDto = {
      ...samplePercentageCoupon,
      code: 'SET3',
      promoKind: 'BUNDLE_DISCOUNT',
      value: 15,
      minOrderPaise: 0,
      maxDiscountPaise: null,
      rulesConfig: { minBundleQty: 3 },
    };
    expect(PromotionEngine.evaluate(bundleCoupon, { subtotalPaise: 520000, items: sampleItems }).discountPaise).toBe(78000);
  });

  it('supports FREE_GIFT_THRESHOLD, FREE_SHIPPING, PREPAID_UPI_INCENTIVE, GIFT_VOUCHER, REFERRAL_COUPON, AUTO_CART, BULK_EXTRA', () => {
    const gift: CouponDto = {
      ...sampleFlatCoupon,
      code: 'CAREGIFT',
      promoKind: 'FREE_GIFT_THRESHOLD',
      minOrderPaise: 250000,
      rulesConfig: { freeGiftTitle: 'Silk Storage Pouch', freeGiftSku: 'GIFT-SILK', freeGiftValuePaise: 29900 },
    };
    const giftRes = PromotionEngine.evaluate(gift, { subtotalPaise: 300000 });
    expect(giftRes.isValid).toBe(true);
    expect(giftRes.freeGift?.title).toBe('Silk Storage Pouch');
    expect(giftRes.discountPaise).toBe(0);

    const freeShip: CouponDto = {
      ...sampleFlatCoupon,
      code: 'FREESHIP',
      promoKind: 'FREE_SHIPPING',
      minOrderPaise: 100000,
    };
    const shipRes = PromotionEngine.evaluate(freeShip, { subtotalPaise: 150000, shippingPaise: 14900 });
    expect(shipRes.isValid).toBe(true);
    expect(shipRes.shippingWaived).toBe(true);
    expect(shipRes.shippingDiscountPaise).toBe(14900);

    const upiCoupon: CouponDto = {
      ...sampleFlatCoupon,
      code: 'UPI100',
      promoKind: 'PREPAID_UPI_INCENTIVE',
      value: 10000,
      eligiblePaymentMethods: ['UPI_MERCHANT_QR'],
    };
    expect(PromotionEngine.evaluate(upiCoupon, { subtotalPaise: 200000, paymentMethod: 'COD' }).isValid).toBe(false);
    expect(PromotionEngine.evaluate(upiCoupon, { subtotalPaise: 200000, paymentMethod: 'UPI_MERCHANT_QR' }).discountPaise).toBe(10000);

    const voucher: CouponDto = {
      ...sampleFlatCoupon,
      code: 'VOUCH1000',
      promoKind: 'GIFT_VOUCHER',
      value: 100000,
      minOrderPaise: 0,
      rulesConfig: { remainingBalancePaise: 80000 },
    };
    expect(PromotionEngine.evaluate(voucher, { subtotalPaise: 200000 }).discountPaise).toBe(80000);

    const refCoupon: CouponDto = {
      ...sampleFlatCoupon,
      code: 'FRIEND200',
      promoKind: 'REFERRAL_COUPON',
      value: 20000,
      rulesConfig: { ownerPhone: '+91 98765 00001' },
    };
    expect(PromotionEngine.evaluate(refCoupon, { subtotalPaise: 200000, customerPhone: '9876500001' }).isValid).toBe(false);
    expect(PromotionEngine.evaluate(refCoupon, { subtotalPaise: 200000, customerPhone: '9876500002' }).isValid).toBe(true);

    const autoCart: CouponDto = {
      ...sampleFlatCoupon,
      code: 'AUTOCART5',
      promoKind: 'AUTO_CART',
      type: 'PERCENTAGE',
      value: 5,
      autoApply: true,
    };
    expect(PromotionEngine.evaluate(autoCart, { subtotalPaise: 200000 }).discountPaise).toBe(10000);

    const bulkExtra: CouponDto = {
      ...sampleFlatCoupon,
      code: 'BULK5',
      promoKind: 'BULK_EXTRA',
      type: 'PERCENTAGE',
      value: 5,
      rulesConfig: { minTotalQty: 5 },
    };
    expect(PromotionEngine.evaluate(bulkExtra, { subtotalPaise: 520000, items: sampleItems }).isValid).toBe(false);
  });

  it('computes honest margin floor check without fabricating missing COGS', () => {
    const deepDiscount: CouponDto = {
      ...samplePercentageCoupon,
      code: 'DEEP50',
      value: 50,
      maxDiscountPaise: null,
      marginFloorPct: 15,
    };
    const res = PromotionEngine.evaluate(deepDiscount, { subtotalPaise: 520000, items: sampleItems });
    expect(res.marginCheck?.withinFloor).toBe(false);
    expect(res.marginCheck?.breachedByPct).toBeGreaterThan(0);

    const missingCogsItems: PromotionCartItem[] = [
      { productId: 'p-missing', quantity: 1, unitPricePaise: 300000, costPricePaise: null },
    ];
    const missingRes = PromotionEngine.evaluate(deepDiscount, { subtotalPaise: 300000, items: missingCogsItems });
    expect(missingRes.marginCheck?.missingCogsCount).toBe(1);
    expect(missingRes.marginCheck?.effectiveMarginPct).toBeNull();
  });
});
