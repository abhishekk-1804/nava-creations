import {
  CouponDto,
  DiscountCalculationResult,
  FreeGiftAllocation,
  MarginEvaluationResult,
  PromoKind,
  PromotionCartItem,
  PromotionEvaluationContext,
  StackingMode,
} from './types.js';

function normalizePhoneTail(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function itemMatchesScope(coupon: CouponDto, item: PromotionCartItem): boolean {
  const catIds = coupon.eligibleCategoryIds ?? [];
  const colIds = coupon.eligibleCollectionIds ?? [];
  const prodIds = coupon.eligibleProductIds ?? [];

  if (catIds.length === 0 && colIds.length === 0 && prodIds.length === 0) {
    return true;
  }

  if (catIds.length > 0 && item.categoryId && catIds.includes(item.categoryId)) {
    return true;
  }
  if (colIds.length > 0 && item.collectionIds && item.collectionIds.some((cid) => colIds.includes(cid))) {
    return true;
  }
  if (
    prodIds.length > 0 &&
    (prodIds.includes(item.productId) || (item.variantId ? prodIds.includes(item.variantId) : false))
  ) {
    return true;
  }

  return false;
}

function failResult(
  code: string,
  subtotalPaise: number,
  reason: string,
  promoKind?: PromoKind,
  couponId?: string
): DiscountCalculationResult {
  return {
    isValid: false,
    couponId,
    couponCode: code,
    promoKind,
    discountPaise: 0,
    shippingDiscountPaise: 0,
    shippingWaived: false,
    freeGift: null,
    discountRupees: '0.00',
    originalSubtotalPaise: subtotalPaise,
    discountedSubtotalPaise: subtotalPaise,
    rejectionReason: reason,
  };
}

export class PromotionEngine {
  /**
   * Normalizes coupon code to uppercase alphanumeric string.
   */
  static normalizeCode(code: string): string {
    return code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  }

  /**
   * Evaluates real COGS gross margin impact for a coupon & cart items.
   * Never invents missing COGS; reports missingCogsCount honestly.
   */
  static evaluateMarginFloor(
    coupon: Pick<CouponDto, 'marginFloorPct'>,
    items: PromotionCartItem[],
    discountPaise: number,
    fallbackSubtotalPaise: number
  ): MarginEvaluationResult {
    const floor = coupon.marginFloorPct ?? 15;
    if (!items || items.length === 0) {
      return {
        marginFloorPct: floor,
        eligibleSubtotalPaise: fallbackSubtotalPaise,
        netAfterDiscountPaise: Math.max(0, fallbackSubtotalPaise - discountPaise),
        totalKnownCogsPaise: 0,
        knownCogsRevenuePaise: 0,
        effectiveMarginPct: null,
        withinFloor: true,
        breachedByPct: 0,
        missingCogsCount: 0,
      };
    }

    let totalCartPaise = 0;
    let knownCogsPaise = 0;
    let knownRevenuePaise = 0;
    let missingCogsCount = 0;

    for (const item of items) {
      const lineRev = item.unitPricePaise * item.quantity;
      totalCartPaise += lineRev;
      if (item.costPricePaise !== null && item.costPricePaise !== undefined && item.costPricePaise > 0) {
        knownCogsPaise += item.costPricePaise * item.quantity;
        knownRevenuePaise += lineRev;
      } else {
        missingCogsCount += 1;
      }
    }

    const totalNetAfterDiscount = Math.max(0, totalCartPaise - discountPaise);
    if (knownRevenuePaise <= 0 || totalCartPaise <= 0) {
      return {
        marginFloorPct: floor,
        eligibleSubtotalPaise: totalCartPaise,
        netAfterDiscountPaise: totalNetAfterDiscount,
        totalKnownCogsPaise: 0,
        knownCogsRevenuePaise: 0,
        effectiveMarginPct: null,
        withinFloor: true,
        breachedByPct: 0,
        missingCogsCount,
      };
    }

    const discountShareForKnown = Math.round((discountPaise * knownRevenuePaise) / totalCartPaise);
    const netKnownRevenue = Math.max(0, knownRevenuePaise - discountShareForKnown);
    if (netKnownRevenue <= 0) {
      return {
        marginFloorPct: floor,
        eligibleSubtotalPaise: totalCartPaise,
        netAfterDiscountPaise: totalNetAfterDiscount,
        totalKnownCogsPaise: knownCogsPaise,
        knownCogsRevenuePaise: knownRevenuePaise,
        effectiveMarginPct: -100,
        withinFloor: false,
        breachedByPct: floor + 100,
        missingCogsCount,
      };
    }

    const effectiveMarginPct = Number((((netKnownRevenue - knownCogsPaise) / netKnownRevenue) * 100).toFixed(2));
    const withinFloor = effectiveMarginPct >= floor;
    const breachedByPct = withinFloor ? 0 : Number((floor - effectiveMarginPct).toFixed(2));

    return {
      marginFloorPct: floor,
      eligibleSubtotalPaise: totalCartPaise,
      netAfterDiscountPaise: totalNetAfterDiscount,
      totalKnownCogsPaise: knownCogsPaise,
      knownCogsRevenuePaise: knownRevenuePaise,
      effectiveMarginPct,
      withinFloor,
      breachedByPct,
      missingCogsCount,
    };
  }

  /**
   * Backward-compatible discount calculation entrypoint.
   */
  static calculateDiscount(
    coupon: CouponDto,
    subtotalPaise: number,
    currentDate: Date = new Date()
  ): DiscountCalculationResult {
    return this.evaluate(coupon, { subtotalPaise, currentDate });
  }

  /**
   * Full context-aware promotion evaluator supporting all 18 NAVA Creations promotion archetypes.
   */
  static evaluate(
    coupon: CouponDto,
    ctx: PromotionEvaluationContext
  ): DiscountCalculationResult {
    const code = this.normalizeCode(coupon.code);
    const currentDate = ctx.currentDate ?? new Date();
    const subtotalPaise = Math.max(0, ctx.subtotalPaise);
    const promoKind: PromoKind = coupon.promoKind || coupon.type;
    const stackingMode: StackingMode = coupon.stackingMode || 'EXCLUSIVE';

    if (!coupon.isActive) {
      return failResult(code, subtotalPaise, `Coupon code '${code}' is currently inactive or disabled.`, promoKind, coupon.id);
    }

    if (coupon.validFrom && new Date(coupon.validFrom).getTime() > currentDate.getTime()) {
      return failResult(code, subtotalPaise, `Coupon code '${code}' is not yet active.`, promoKind, coupon.id);
    }

    if (coupon.validUntil && new Date(coupon.validUntil).getTime() < currentDate.getTime()) {
      return failResult(code, subtotalPaise, `Coupon code '${code}' has expired.`, promoKind, coupon.id);
    }

    if (coupon.usageLimit !== undefined && coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) {
      return failResult(code, subtotalPaise, `Coupon code '${code}' has reached its maximum redemption limit.`, promoKind, coupon.id);
    }

    if (
      coupon.perCustomerLimit !== undefined &&
      coupon.perCustomerLimit !== null &&
      ctx.customerRedemptionCount !== undefined &&
      ctx.customerRedemptionCount >= coupon.perCustomerLimit
    ) {
      return failResult(
        code,
        subtotalPaise,
        `You have already used coupon '${code}' the maximum ${coupon.perCustomerLimit} time(s).`,
        promoKind,
        coupon.id
      );
    }

    // First-order eligibility
    if (coupon.firstOrderOnly || promoKind === 'FIRST_ORDER') {
      if (ctx.isFirstOrder === false || (ctx.priorVerifiedOrderCount ?? 0) > 0) {
        return failResult(
          code,
          subtotalPaise,
          `Coupon '${code}' is valid for first-time NAVA Creations orders only.`,
          promoKind,
          coupon.id
        );
      }
    }

    // Prepaid / payment method restriction
    const allowedMethods =
      coupon.eligiblePaymentMethods && coupon.eligiblePaymentMethods.length > 0
        ? coupon.eligiblePaymentMethods
        : promoKind === 'PREPAID_UPI_INCENTIVE'
        ? ['UPI_MERCHANT_QR']
        : [];
    if (allowedMethods.length > 0 && ctx.paymentMethod && !allowedMethods.includes(ctx.paymentMethod)) {
      return failResult(
        code,
        subtotalPaise,
        `Coupon '${code}' is valid only for ${allowedMethods.map((m) => (m === 'UPI_MERCHANT_QR' ? 'UPI Prepaid' : m)).join(' or ')} orders.`,
        promoKind,
        coupon.id
      );
    }

    // VIP / Customer segment check
    if (promoKind === 'VIP_SEGMENT') {
      const allowedSegments = (coupon.rulesConfig?.segments || ['VIP', 'REPEAT']).map((s) => s.toUpperCase());
      const customerSeg = (ctx.customerSegment || '').toUpperCase();
      const minLifetime = coupon.rulesConfig?.minLifetimeSpendPaise ?? 0;
      const meetsSegment = customerSeg && allowedSegments.includes(customerSeg);
      const meetsLifetime = minLifetime > 0 && (ctx.customerLifetimeSpendPaise ?? 0) >= minLifetime;
      if (!meetsSegment && !meetsLifetime) {
        return failResult(
          code,
          subtotalPaise,
          `Coupon '${code}' is reserved for eligible ${allowedSegments.join('/')} collectors.`,
          promoKind,
          coupon.id
        );
      }
    }

    // Self-referral check
    if (promoKind === 'REFERRAL_COUPON' && coupon.rulesConfig) {
      const sameUser = Boolean(coupon.rulesConfig.ownerUserId && ctx.userId && coupon.rulesConfig.ownerUserId === ctx.userId);
      const ownerPhone = normalizePhoneTail(coupon.rulesConfig.ownerPhone);
      const buyerPhone = normalizePhoneTail(ctx.customerPhone);
      const samePhone = Boolean(ownerPhone && buyerPhone && ownerPhone === buyerPhone);
      const sameEmail = Boolean(
        coupon.rulesConfig.ownerEmail &&
          ctx.customerEmail &&
          coupon.rulesConfig.ownerEmail.trim().toLowerCase() === ctx.customerEmail.trim().toLowerCase()
      );
      if (sameUser || samePhone || sameEmail) {
        return failResult(
          code,
          subtotalPaise,
          `Self-referral is not allowed for referral coupon '${code}'.`,
          promoKind,
          coupon.id
        );
      }
    }

    // Scope filtering (category / collection / product / variant)
    const hasScopeFilter =
      (coupon.eligibleCategoryIds?.length ?? 0) > 0 ||
      (coupon.eligibleCollectionIds?.length ?? 0) > 0 ||
      (coupon.eligibleProductIds?.length ?? 0) > 0;

    const cartItems = ctx.items ?? [];
    const matchingItems = hasScopeFilter
      ? cartItems.filter((item) => itemMatchesScope(coupon, item))
      : cartItems;

    if (hasScopeFilter && cartItems.length > 0 && matchingItems.length === 0) {
      return failResult(
        code,
        subtotalPaise,
        `Coupon '${code}' does not apply to the items currently in your bag.`,
        promoKind,
        coupon.id
      );
    }

    const eligibleSubtotalPaise =
      hasScopeFilter && cartItems.length > 0
        ? matchingItems.reduce((sum, item) => sum + item.unitPricePaise * item.quantity, 0)
        : subtotalPaise;

    if (subtotalPaise < coupon.minOrderPaise) {
      const minRupees = (coupon.minOrderPaise / 100).toLocaleString('en-IN');
      return failResult(
        code,
        subtotalPaise,
        `Minimum order value of ₹${minRupees} required to use coupon '${code}'.`,
        promoKind,
        coupon.id
      );
    }

    let calculatedDiscountPaise = 0;
    let shippingDiscountPaise = 0;
    let shippingWaived = false;
    let freeGift: FreeGiftAllocation | null = null;
    let explanation = coupon.description || `${code} applied`;

    switch (promoKind) {
      case 'TIERED_SPEND': {
        const tiers = [...(coupon.rulesConfig?.tiers ?? [])].sort((a, b) => b.minPaise - a.minPaise);
        const matchedTier = tiers.find((t) => eligibleSubtotalPaise >= t.minPaise);
        if (!matchedTier) {
          const lowest = tiers[tiers.length - 1];
          const minRupees = lowest ? (lowest.minPaise / 100).toLocaleString('en-IN') : '0';
          return failResult(
            code,
            subtotalPaise,
            `Add at least ₹${minRupees} in eligible items to unlock tiered offer '${code}'.`,
            promoKind,
            coupon.id
          );
        }
        if (matchedTier.type === 'PERCENTAGE') {
          calculatedDiscountPaise = Math.round((eligibleSubtotalPaise * matchedTier.value) / 100);
          if (matchedTier.maxDiscountPaise && matchedTier.maxDiscountPaise > 0) {
            calculatedDiscountPaise = Math.min(calculatedDiscountPaise, matchedTier.maxDiscountPaise);
          }
          explanation = `Tiered ${matchedTier.value}% off unlocked (min ₹${(matchedTier.minPaise / 100).toLocaleString('en-IN')}).`;
        } else {
          calculatedDiscountPaise = matchedTier.value;
          explanation = `Tiered ₹${(matchedTier.value / 100).toLocaleString('en-IN')} off unlocked.`;
        }
        break;
      }

      case 'BOGO': {
        const buyQty = Math.max(1, coupon.rulesConfig?.buyQty ?? 1);
        const getQty = Math.max(1, coupon.rulesConfig?.getQty ?? 1);
        const getDiscountPct = Math.min(100, Math.max(1, coupon.rulesConfig?.getDiscountPct ?? 100));
        const groupSize = buyQty + getQty;
        const unitPrices: number[] = [];
        for (const item of matchingItems) {
          for (let q = 0; q < item.quantity; q++) {
            unitPrices.push(item.unitPricePaise);
          }
        }
        if (unitPrices.length < groupSize) {
          return failResult(
            code,
            subtotalPaise,
            `Add at least ${groupSize} eligible units (Buy ${buyQty} Get ${getQty}) to apply '${code}'.`,
            promoKind,
            coupon.id
          );
        }
        unitPrices.sort((a, b) => a - b); // Discount lowest-priced units cleanly per standard BOGO
        const freeSets = Math.floor(unitPrices.length / groupSize);
        const discountedUnitCount = freeSets * getQty;
        for (let i = 0; i < discountedUnitCount; i++) {
          calculatedDiscountPaise += Math.round(((unitPrices[i] ?? 0) * getDiscountPct) / 100);
        }
        explanation = `Buy ${buyQty} Get ${getQty} (${getDiscountPct}% off ${discountedUnitCount} unit${discountedUnitCount > 1 ? 's' : ''}).`;
        break;
      }

      case 'BUNDLE_DISCOUNT': {
        const minBundleQty = Math.max(2, coupon.rulesConfig?.minBundleQty ?? 2);
        const totalMatchingQty = matchingItems.reduce((sum, i) => sum + i.quantity, 0);
        if (totalMatchingQty < minBundleQty) {
          return failResult(
            code,
            subtotalPaise,
            `Bundle offer '${code}' requires at least ${minBundleQty} qualifying pieces in your bag.`,
            promoKind,
            coupon.id
          );
        }
        if (coupon.rulesConfig?.requireAllEligibleProducts && (coupon.eligibleProductIds?.length ?? 0) > 0) {
          const present = new Set(matchingItems.flatMap((i) => [i.productId, i.variantId || '']));
          const missingAny = coupon.eligibleProductIds!.some((reqId) => !present.has(reqId));
          if (missingAny) {
            return failResult(
              code,
              subtotalPaise,
              `Bundle offer '${code}' requires all designated bundle products in your bag.`,
              promoKind,
              coupon.id
            );
          }
        }
        if (coupon.type === 'PERCENTAGE') {
          calculatedDiscountPaise = Math.round((eligibleSubtotalPaise * coupon.value) / 100);
          if (coupon.maxDiscountPaise && coupon.maxDiscountPaise > 0) {
            calculatedDiscountPaise = Math.min(calculatedDiscountPaise, coupon.maxDiscountPaise);
          }
        } else {
          calculatedDiscountPaise = coupon.value;
        }
        explanation = `Bundle savings (${totalMatchingQty} pieces) applied.`;
        break;
      }

      case 'FREE_GIFT_THRESHOLD': {
        freeGift = {
          title: coupon.rulesConfig?.freeGiftTitle || 'Complimentary Bangle Care Pouch',
          sku: coupon.rulesConfig?.freeGiftSku || 'NAVA-GIFT-CARE',
          valuePaise: Math.max(0, coupon.rulesConfig?.freeGiftValuePaise ?? 0),
        };
        calculatedDiscountPaise = 0;
        explanation = `Complimentary gift unlocked: ${freeGift.title}.`;
        break;
      }

      case 'FREE_SHIPPING': {
        shippingWaived = true;
        shippingDiscountPaise = Math.max(0, ctx.shippingPaise ?? 0);
        calculatedDiscountPaise = 0;
        explanation = shippingDiscountPaise > 0
          ? `Free insured shipping applied (saves ₹${(shippingDiscountPaise / 100).toLocaleString('en-IN')}).`
          : 'Free shipping benefit applied.';
        break;
      }

      case 'GIFT_VOUCHER': {
        const balance = coupon.rulesConfig?.remainingBalancePaise ?? coupon.value;
        if (balance <= 0) {
          return failResult(code, subtotalPaise, `Gift voucher '${code}' has zero remaining balance.`, promoKind, coupon.id);
        }
        calculatedDiscountPaise = Math.min(balance, eligibleSubtotalPaise);
        explanation = `Gift voucher balance applied (up to ₹${(balance / 100).toLocaleString('en-IN')}).`;
        break;
      }

      case 'BULK_EXTRA': {
        const minTotalQty = Math.max(2, coupon.rulesConfig?.minTotalQty ?? 5);
        const totalQty = (cartItems.length > 0 ? matchingItems : []).reduce((sum, i) => sum + i.quantity, 0);
        if (cartItems.length > 0 && totalQty < minTotalQty) {
          return failResult(
            code,
            subtotalPaise,
            `Extra bulk discount '${code}' requires at least ${minTotalQty} pieces in your bag.`,
            promoKind,
            coupon.id
          );
        }
        calculatedDiscountPaise =
          coupon.type === 'PERCENTAGE'
            ? Math.round((eligibleSubtotalPaise * coupon.value) / 100)
            : coupon.value;
        if (coupon.type === 'PERCENTAGE' && coupon.maxDiscountPaise && coupon.maxDiscountPaise > 0) {
          calculatedDiscountPaise = Math.min(calculatedDiscountPaise, coupon.maxDiscountPaise);
        }
        explanation = `Extra trade/bulk incentive applied (${minTotalQty}+ units).`;
        break;
      }

      case 'CAPPED_PERCENTAGE': {
        const rawPaise = Math.round((eligibleSubtotalPaise * coupon.value) / 100);
        calculatedDiscountPaise =
          coupon.maxDiscountPaise && coupon.maxDiscountPaise > 0
            ? Math.min(rawPaise, coupon.maxDiscountPaise)
            : rawPaise;
        explanation = `${coupon.value}% off eligible items${
          coupon.maxDiscountPaise ? ` (capped at ₹${(coupon.maxDiscountPaise / 100).toLocaleString('en-IN')})` : ''
        }.`;
        break;
      }

      default: {
        // PERCENTAGE, FLAT_AMOUNT, FIRST_ORDER, VIP_SEGMENT, CATEGORY_DISCOUNT,
        // COLLECTION_DISCOUNT, PRODUCT_DISCOUNT, PREPAID_UPI_INCENTIVE, REFERRAL_COUPON, AUTO_CART
        if (coupon.type === 'PERCENTAGE') {
          calculatedDiscountPaise = Math.round((eligibleSubtotalPaise * coupon.value) / 100);
          if (coupon.maxDiscountPaise && coupon.maxDiscountPaise > 0) {
            calculatedDiscountPaise = Math.min(calculatedDiscountPaise, coupon.maxDiscountPaise);
          }
        } else {
          calculatedDiscountPaise = coupon.value;
        }
        break;
      }
    }

    // Safety guard: product discount cannot exceed eligible subtotal or total subtotal
    const maxAllowed = Math.min(subtotalPaise, eligibleSubtotalPaise);
    calculatedDiscountPaise = Math.max(0, Math.min(calculatedDiscountPaise, maxAllowed));
    const discountedSubtotalPaise = Math.max(0, subtotalPaise - calculatedDiscountPaise);
    const marginCheck = this.evaluateMarginFloor(coupon, cartItems, calculatedDiscountPaise, subtotalPaise);

    return {
      isValid: true,
      couponId: coupon.id,
      couponCode: code,
      promoKind,
      discountPaise: calculatedDiscountPaise,
      shippingDiscountPaise,
      shippingWaived,
      freeGift,
      discountRupees: (calculatedDiscountPaise / 100).toFixed(2),
      originalSubtotalPaise: subtotalPaise,
      discountedSubtotalPaise,
      eligibleSubtotalPaise,
      stackingMode,
      explanation,
      marginCheck,
    };
  }
}
