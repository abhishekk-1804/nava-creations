import { prisma, Prisma } from '@nava/db';
import {
  CouponDto,
  DiscountCalculationResult,
  MarginEvaluationResult,
  PromoKind,
  PromoRulesConfig,
  PromotionCartItem,
  PromotionEngine,
  PromotionEvaluationContext,
  PromotionType,
  StackingMode,
} from '@nava/domain';
import { NotFoundError, ValidationError } from '@nava/shared';
import { isDatabaseAvailable } from './catalog-service';
import { hasZzTestPrefix } from './test-markers';

// Global singleton registry for in-memory promotion management (fallback for unit tests / offline)
const globalForPromotions = globalThis as unknown as {
  __nava_coupons__?: Map<string, CouponDto>;
};

if (!globalForPromotions.__nava_coupons__) {
  globalForPromotions.__nava_coupons__ = new Map<string, CouponDto>();
}

const couponsRegistry = globalForPromotions.__nava_coupons__;

function initializeCoupons() {
  if (process.env.NODE_ENV === 'production') {
    return;
  }

  if (couponsRegistry.size === 0) {
    const c1: CouponDto = {
      id: 'coup-bridal-10',
      code: 'BRIDAL10',
      title: 'Bridal Edit 10% Off',
      description: '10% off handcrafted bridal edit sets (Min ₹2,000)',
      type: 'PERCENTAGE',
      promoKind: 'CAPPED_PERCENTAGE',
      value: 10,
      minOrderPaise: 200000,
      maxDiscountPaise: 50000,
      isActive: true,
      usageCount: 0,
      usageLimit: 200,
      stackingMode: 'EXCLUSIVE',
      marginFloorPct: 15,
    };

    const c2: CouponDto = {
      id: 'coup-nava-200',
      code: 'NAVA200',
      title: 'Welcome ₹200 Savings',
      description: 'Flat ₹200 off on handcrafted bangle purchases above ₹1,500',
      type: 'FLAT_AMOUNT',
      promoKind: 'FLAT_AMOUNT',
      value: 20000,
      minOrderPaise: 150000,
      isActive: true,
      usageCount: 0,
      stackingMode: 'EXCLUSIVE',
      marginFloorPct: 15,
    };

    const c3: CouponDto = {
      id: 'coup-festive-15',
      code: 'FESTIVE15',
      title: 'Festive Wedding 15% Off',
      description: '15% festive wedding discount (Min ₹3,000, Max ₹750)',
      type: 'PERCENTAGE',
      promoKind: 'CAPPED_PERCENTAGE',
      value: 15,
      minOrderPaise: 300000,
      maxDiscountPaise: 75000,
      isActive: true,
      usageCount: 0,
      usageLimit: 100,
      stackingMode: 'EXCLUSIVE',
      marginFloorPct: 15,
    };

    couponsRegistry.set(c1.code, c1);
    couponsRegistry.set(c2.code, c2);
    couponsRegistry.set(c3.code, c3);
  }
}

initializeCoupons();

type DbCouponRow = {
  id: string;
  campaignId: string | null;
  code: string;
  title: string | null;
  description: string;
  type: string;
  promoKind: string;
  value: number;
  minOrderPaise: number;
  maxDiscountPaise: number | null;
  usageLimit: number | null;
  usageCount: number;
  perCustomerLimit: number | null;
  stackingMode: string;
  priority: number;
  autoApply: boolean;
  firstOrderOnly: boolean;
  eligiblePaymentMethods: string[];
  eligibleCategoryIds: string[];
  eligibleCollectionIds: string[];
  eligibleProductIds: string[];
  rulesConfig: Prisma.JsonValue | null;
  marginFloorPct: number;
  marginOverrideApprovedBy: string | null;
  marginOverrideReason: string | null;
  isActive: boolean;
  isTest: boolean;
  validFrom: Date | null;
  validUntil: Date | null;
};

function mapDbCouponToDto(c: DbCouponRow): CouponDto {
  return {
    id: c.id,
    campaignId: c.campaignId,
    code: c.code,
    title: c.title,
    description: c.description,
    type: c.type as PromotionType,
    promoKind: (c.promoKind || c.type) as PromoKind,
    value: c.value,
    minOrderPaise: c.minOrderPaise,
    maxDiscountPaise: c.maxDiscountPaise,
    usageLimit: c.usageLimit,
    usageCount: c.usageCount,
    perCustomerLimit: c.perCustomerLimit,
    stackingMode: (c.stackingMode || 'EXCLUSIVE') as StackingMode,
    priority: c.priority ?? 100,
    autoApply: c.autoApply ?? false,
    firstOrderOnly: c.firstOrderOnly ?? false,
    eligiblePaymentMethods: c.eligiblePaymentMethods ?? [],
    eligibleCategoryIds: c.eligibleCategoryIds ?? [],
    eligibleCollectionIds: c.eligibleCollectionIds ?? [],
    eligibleProductIds: c.eligibleProductIds ?? [],
    rulesConfig: (c.rulesConfig as PromoRulesConfig | null) ?? null,
    marginFloorPct: c.marginFloorPct ?? 15,
    marginOverrideApprovedBy: c.marginOverrideApprovedBy,
    marginOverrideReason: c.marginOverrideReason,
    isActive: c.isActive,
    isTest: c.isTest,
    validFrom: c.validFrom ? c.validFrom.toISOString() : null,
    validUntil: c.validUntil ? c.validUntil.toISOString() : null,
  };
}

function normalizePhoneTail(phone?: string | null): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export interface CreateCouponInput {
  campaignId?: string | null;
  code: string;
  title?: string | null;
  description: string;
  type: PromotionType;
  promoKind?: PromoKind;
  value: number;
  minOrderPaise: number;
  maxDiscountPaise?: number | null;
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
  actorRole?: string;
  validFrom?: string | null;
  validUntil?: string | null;
  isTest?: boolean;
}

export interface SimulatePromotionInput {
  couponId?: string;
  code?: string;
  draftCoupon?: Partial<CouponDto>;
  subtotalPaise?: number;
  shippingPaise?: number;
  paymentMethod?: string | null;
  items?: Array<{ productId?: string; variantId?: string; quantity: number }>;
  customerSegment?: string | null;
  priorVerifiedOrderCount?: number;
  customerRedemptionCount?: number;
  userId?: string | null;
  customerPhone?: string | null;
  customerEmail?: string | null;
}

export class PromotionService {
  static resetForTesting(): void {
    couponsRegistry.clear();
    initializeCoupons();
  }

  static async listCoupons(): Promise<CouponDto[]> {
    if (isDatabaseAvailable()) {
      try {
        const dbCoupons = await prisma.coupon.findMany({
          orderBy: { createdAt: 'desc' },
        });
        if (dbCoupons && dbCoupons.length > 0) {
          return dbCoupons.map(mapDbCouponToDto);
        }
      } catch (_e) {
        // Fallback
      }
    }

    initializeCoupons();
    return Array.from(couponsRegistry.values());
  }

  static async getCouponByCode(
    code: string,
    tx?: Prisma.TransactionClient
  ): Promise<CouponDto | null> {
    const cleanCode = PromotionEngine.normalizeCode(code);
    if (!cleanCode) return null;

    if (isDatabaseAvailable()) {
      try {
        const client = tx || prisma;
        const dbCoupon = await client.coupon.findUnique({
          where: { code: cleanCode },
        });
        if (dbCoupon) {
          return mapDbCouponToDto(dbCoupon);
        }
      } catch (_e) {
        // Fallback
      }
    }

    initializeCoupons();
    return couponsRegistry.get(cleanCode) || null;
  }

  /**
   * Resolves product categories, collections, prices & real COGS for cart evaluation.
   */
  static async resolveEvaluationContext(
    coupon: CouponDto,
    ctx: PromotionEvaluationContext,
    tx?: Prisma.TransactionClient
  ): Promise<PromotionEvaluationContext> {
    const enriched: PromotionEvaluationContext = { ...ctx };
    if (!isDatabaseAvailable()) return enriched;

    const client = tx || prisma;

    // 1. Enrich cart items from authoritative DB Product/Variant/COGS records
    if (ctx.items && ctx.items.length > 0) {
      const variantIds = ctx.items.map((i) => i.variantId).filter((v): v is string => Boolean(v));
      const productIds = ctx.items.map((i) => i.productId).filter(Boolean);

      const variants = variantIds.length
        ? await client.productVariant.findMany({
            where: { id: { in: variantIds } },
            select: {
              id: true,
              sku: true,
              pricePaise: true,
              costPricePaise: true,
              productId: true,
              product: {
                select: {
                  id: true,
                  name: true,
                  categoryId: true,
                  pricePaise: true,
                  costPricePaise: true,
                  collections: { select: { collectionId: true } },
                },
              },
            },
          })
        : [];

      const products = productIds.length
        ? await client.product.findMany({
            where: { id: { in: productIds } },
            select: {
              id: true,
              name: true,
              categoryId: true,
              pricePaise: true,
              costPricePaise: true,
              collections: { select: { collectionId: true } },
            },
          })
        : [];

      const vMap = new Map(variants.map((v) => [v.id, v]));
      const pMap = new Map(products.map((p) => [p.id, p]));

      const normalizedItems: PromotionCartItem[] = ctx.items.map((item) => {
        const dbVar = item.variantId ? vMap.get(item.variantId) : undefined;
        const dbProd = dbVar?.product || pMap.get(item.productId);
        return {
          productId: dbProd?.id || item.productId,
          variantId: dbVar?.id || item.variantId,
          sku: dbVar?.sku || item.sku,
          title: dbProd?.name || item.title,
          categoryId: dbProd?.categoryId ?? item.categoryId ?? null,
          collectionIds: dbProd
            ? dbProd.collections.map((c) => c.collectionId)
            : item.collectionIds ?? [],
          quantity: item.quantity,
          unitPricePaise: dbVar?.pricePaise ?? dbProd?.pricePaise ?? item.unitPricePaise,
          costPricePaise: dbVar?.costPricePaise ?? dbProd?.costPricePaise ?? item.costPricePaise ?? null,
        };
      });

      enriched.items = normalizedItems;
    }

    // 2. Customer history & per-customer redemption count
    if (enriched.customerRedemptionCount === undefined && (ctx.userId || ctx.customerPhone)) {
      const phoneTail = normalizePhoneTail(ctx.customerPhone);
      const redemptionWhere: Prisma.CouponRedemptionWhereInput = {
        couponId: coupon.id,
        status: 'APPLIED',
        OR: [
          ...(ctx.userId ? [{ userId: ctx.userId }] : []),
          ...(phoneTail ? [{ customerPhone: { endsWith: phoneTail } }] : []),
        ],
      };
      if ((redemptionWhere.OR || []).length > 0) {
        enriched.customerRedemptionCount = await client.couponRedemption.count({
          where: redemptionWhere,
        });
      }
    }

    if (
      (enriched.priorVerifiedOrderCount === undefined || enriched.customerSegment === undefined) &&
      (ctx.userId || ctx.customerPhone)
    ) {
      const phoneTail = normalizePhoneTail(ctx.customerPhone);
      const orderWhere: Prisma.OrderWhereInput = {
        status: { notIn: ['CANCELLED'] },
        isTestOrder: false,
        ...(ctx.userId
          ? { userId: ctx.userId }
          : phoneTail
          ? { shippingAddress: { path: ['phone'], string_contains: phoneTail } }
          : {}),
      };
      if (ctx.userId || phoneTail) {
        const priorOrders = await client.order.findMany({
          where: orderWhere,
          select: { totalPaise: true, paymentState: true },
        });
        const paidOrders = priorOrders.filter((o) => !['failed', 'expired'].includes(o.paymentState));
        if (enriched.priorVerifiedOrderCount === undefined) {
          enriched.priorVerifiedOrderCount = paidOrders.length;
        }
        if (enriched.isFirstOrder === undefined) {
          enriched.isFirstOrder = paidOrders.length === 0;
        }
        const lifetimeSpend = paidOrders.reduce((s, o) => s + o.totalPaise, 0);
        if (enriched.customerLifetimeSpendPaise === undefined) {
          enriched.customerLifetimeSpendPaise = lifetimeSpend;
        }
        if (enriched.customerSegment === undefined) {
          enriched.customerSegment =
            lifetimeSpend >= 1500000 || paidOrders.length >= 3
              ? 'VIP'
              : paidOrders.length >= 2
              ? 'REPEAT'
              : paidOrders.length === 1
              ? 'ACTIVE'
              : 'NEW';
        }
      }
    }

    return enriched;
  }

  /**
   * Validates and applies a coupon code against order subtotal + optional full cart context.
   */
  static async validateAndApply(
    code: string,
    subtotalPaise: number,
    tx?: Prisma.TransactionClient,
    extraContext?: Omit<PromotionEvaluationContext, 'subtotalPaise'>
  ): Promise<DiscountCalculationResult> {
    const cleanCode = PromotionEngine.normalizeCode(code);
    if (!cleanCode) {
      throw new ValidationError('Please enter a coupon code.');
    }

    const coupon = await this.getCouponByCode(cleanCode, tx);
    if (!coupon) {
      return {
        isValid: false,
        couponCode: cleanCode,
        discountPaise: 0,
        discountRupees: '0.00',
        originalSubtotalPaise: subtotalPaise,
        discountedSubtotalPaise: subtotalPaise,
        rejectionReason: `Coupon code '${cleanCode}' does not exist or has expired.`,
      };
    }

    const context = await this.resolveEvaluationContext(
      coupon,
      { subtotalPaise, ...(extraContext || {}) },
      tx
    );
    return PromotionEngine.evaluate(coupon, context);
  }

  /**
   * Evaluates margin guardrail against active published products that carry real COGS.
   */
  static async checkCatalogMarginGuardrail(
    coupon: CouponDto
  ): Promise<MarginEvaluationResult | null> {
    if (!isDatabaseAvailable()) return null;
    try {
      const products = await prisma.product.findMany({
        where: {
          status: 'PUBLISHED',
          isTest: false,
          costPricePaise: { not: null, gt: 0 },
          ...(coupon.eligibleProductIds?.length ? { id: { in: coupon.eligibleProductIds } } : {}),
          ...(coupon.eligibleCategoryIds?.length ? { categoryId: { in: coupon.eligibleCategoryIds } } : {}),
        },
        select: {
          id: true,
          categoryId: true,
          pricePaise: true,
          costPricePaise: true,
          collections: { select: { collectionId: true } },
        },
        take: 30,
      });

      if (products.length === 0) return null;

      // Evaluate at representative single-item order >= minOrderPaise on lowest-margin SKU
      let worst: MarginEvaluationResult | null = null;
      for (const p of products) {
        const qty = p.pricePaise > 0 && coupon.minOrderPaise > p.pricePaise
          ? Math.ceil(coupon.minOrderPaise / p.pricePaise)
          : 1;
        const subtotal = p.pricePaise * qty;
        const item: PromotionCartItem = {
          productId: p.id,
          categoryId: p.categoryId,
          collectionIds: p.collections.map((c) => c.collectionId),
          quantity: qty,
          unitPricePaise: p.pricePaise,
          costPricePaise: p.costPricePaise,
        };
        const res = PromotionEngine.evaluate(
          {
            ...coupon,
            isActive: true,
            validFrom: null,
            validUntil: null,
            usageCount: 0,
            usageLimit: null,
            firstOrderOnly: false,
            eligiblePaymentMethods: [],
          },
          { subtotalPaise: subtotal, items: [item] }
        );
        if (res.isValid && res.marginCheck && res.marginCheck.effectiveMarginPct !== null) {
          if (!worst || (worst.effectiveMarginPct ?? 100) > res.marginCheck.effectiveMarginPct) {
            worst = res.marginCheck;
          }
        }
      }
      return worst;
    } catch {
      return null;
    }
  }

  /**
   * Non-consuming simulation engine for admins to preview rules & COGS margin safety.
   */
  static async simulate(input: SimulatePromotionInput): Promise<{
    coupon: CouponDto;
    result: DiscountCalculationResult;
    cartItemsCount: number;
    effectiveSubtotalPaise: number;
  }> {
    let coupon: CouponDto | null = null;
    if (input.couponId && isDatabaseAvailable()) {
      const dbRow = await prisma.coupon.findUnique({ where: { id: input.couponId } });
      if (dbRow) coupon = mapDbCouponToDto(dbRow);
    } else if (input.code) {
      coupon = await this.getCouponByCode(input.code);
    }

    if (!coupon && !input.draftCoupon) {
      throw new NotFoundError('Coupon or draft promotion configuration is required to simulate.');
    }

    const baseCoupon: CouponDto = {
      id: coupon?.id || 'sim-preview',
      campaignId: input.draftCoupon?.campaignId ?? coupon?.campaignId ?? null,
      code: PromotionEngine.normalizeCode(input.draftCoupon?.code || coupon?.code || 'PREVIEW'),
      title: input.draftCoupon?.title ?? coupon?.title ?? 'Simulator Preview',
      description: input.draftCoupon?.description ?? coupon?.description ?? 'Simulated promotion evaluation',
      type: (input.draftCoupon?.type || coupon?.type || 'PERCENTAGE') as PromotionType,
      promoKind: (input.draftCoupon?.promoKind || coupon?.promoKind || input.draftCoupon?.type || coupon?.type || 'PERCENTAGE') as PromoKind,
      value: Number(input.draftCoupon?.value ?? coupon?.value ?? 10),
      minOrderPaise: Number(input.draftCoupon?.minOrderPaise ?? coupon?.minOrderPaise ?? 0),
      maxDiscountPaise: input.draftCoupon?.maxDiscountPaise ?? coupon?.maxDiscountPaise ?? null,
      usageLimit: input.draftCoupon?.usageLimit ?? coupon?.usageLimit ?? null,
      usageCount: input.draftCoupon?.usageCount ?? coupon?.usageCount ?? 0,
      perCustomerLimit: input.draftCoupon?.perCustomerLimit ?? coupon?.perCustomerLimit ?? null,
      stackingMode: (input.draftCoupon?.stackingMode || coupon?.stackingMode || 'EXCLUSIVE') as StackingMode,
      autoApply: input.draftCoupon?.autoApply ?? coupon?.autoApply ?? false,
      firstOrderOnly: input.draftCoupon?.firstOrderOnly ?? coupon?.firstOrderOnly ?? false,
      eligiblePaymentMethods: input.draftCoupon?.eligiblePaymentMethods ?? coupon?.eligiblePaymentMethods ?? [],
      eligibleCategoryIds: input.draftCoupon?.eligibleCategoryIds ?? coupon?.eligibleCategoryIds ?? [],
      eligibleCollectionIds: input.draftCoupon?.eligibleCollectionIds ?? coupon?.eligibleCollectionIds ?? [],
      eligibleProductIds: input.draftCoupon?.eligibleProductIds ?? coupon?.eligibleProductIds ?? [],
      rulesConfig: input.draftCoupon?.rulesConfig ?? coupon?.rulesConfig ?? null,
      marginFloorPct: Number(input.draftCoupon?.marginFloorPct ?? coupon?.marginFloorPct ?? 15),
      isActive: input.draftCoupon?.isActive ?? coupon?.isActive ?? true,
      validFrom: input.draftCoupon?.validFrom ?? coupon?.validFrom ?? null,
      validUntil: input.draftCoupon?.validUntil ?? coupon?.validUntil ?? null,
    };

    const rawItems: PromotionCartItem[] = (input.items || [])
      .filter((i) => (i.productId || i.variantId) && i.quantity > 0)
      .map((i) => ({
        productId: i.productId || '',
        variantId: i.variantId,
        quantity: i.quantity,
        unitPricePaise: 0,
      }));

    const ctx = await this.resolveEvaluationContext(baseCoupon, {
      subtotalPaise: input.subtotalPaise ?? 0,
      shippingPaise: input.shippingPaise ?? 0,
      paymentMethod: input.paymentMethod ?? null,
      items: rawItems,
      customerSegment: input.customerSegment ?? null,
      priorVerifiedOrderCount: input.priorVerifiedOrderCount,
      customerRedemptionCount: input.customerRedemptionCount,
      userId: input.userId ?? null,
      customerPhone: input.customerPhone ?? null,
      customerEmail: input.customerEmail ?? null,
    });

    const computedSubtotal =
      ctx.items && ctx.items.length > 0
        ? ctx.items.reduce((sum, i) => sum + i.unitPricePaise * i.quantity, 0)
        : Math.max(0, input.subtotalPaise ?? 0);

    ctx.subtotalPaise = computedSubtotal;
    const result = PromotionEngine.evaluate(baseCoupon, ctx);

    return {
      coupon: baseCoupon,
      result,
      cartItemsCount: ctx.items?.reduce((s, i) => s + i.quantity, 0) || 0,
      effectiveSubtotalPaise: computedSubtotal,
    };
  }

  /**
   * Increments usage count atomically during checkout.
   * Optionally writes an immutable CouponRedemption row when orderId is supplied.
   */
  static async incrementUsage(
    code: string,
    tx?: Prisma.TransactionClient,
    redemptionMeta?: {
      orderId?: string;
      userId?: string | null;
      customerPhone?: string | null;
      customerEmail?: string | null;
      discountPaise?: number;
      isTest?: boolean;
    }
  ): Promise<void> {
    const cleanCode = PromotionEngine.normalizeCode(code);
    if (!cleanCode) return;

    if (isDatabaseAvailable()) {
      const client = tx || prisma;
      const affectedCount = await client.$executeRaw`
        UPDATE "coupons"
        SET "usage_count" = "usage_count" + 1, "updated_at" = NOW()
        WHERE "code" = ${cleanCode}
          AND "is_active" = true
          AND ("valid_from" IS NULL OR "valid_from" <= NOW())
          AND ("valid_until" IS NULL OR "valid_until" >= NOW())
          AND ("usage_limit" IS NULL OR "usage_count" < "usage_limit");
      `;

      if (affectedCount === 0) {
        const existing = await client.coupon.findUnique({ where: { code: cleanCode } });
        if (!existing || !existing.isActive) {
          throw new ValidationError(`Coupon '${cleanCode}' does not exist or is inactive.`);
        }
        if (existing.usageLimit !== null && existing.usageCount >= existing.usageLimit) {
          throw new ValidationError(`Coupon '${cleanCode}' has reached its maximum redemption limit.`);
        }
        if (existing.validFrom && existing.validFrom > new Date()) {
          throw new ValidationError(`Coupon '${cleanCode}' is not yet active.`);
        }
        if (existing.validUntil && existing.validUntil < new Date()) {
          throw new ValidationError(`Coupon '${cleanCode}' has expired.`);
        }
        throw new ValidationError(`Unable to apply coupon '${cleanCode}'.`);
      }

      if (redemptionMeta?.orderId) {
        const couponRow = await client.coupon.findUnique({
          where: { code: cleanCode },
          select: { id: true, perCustomerLimit: true },
        });
        if (couponRow) {
          if (couponRow.perCustomerLimit && couponRow.perCustomerLimit > 0) {
            const phoneTail = normalizePhoneTail(redemptionMeta.customerPhone);
            const existingUses = await client.couponRedemption.count({
              where: {
                couponId: couponRow.id,
                status: 'APPLIED',
                OR: [
                  ...(redemptionMeta.userId ? [{ userId: redemptionMeta.userId }] : []),
                  ...(phoneTail ? [{ customerPhone: { endsWith: phoneTail } }] : []),
                ],
              },
            });
            if (
              (redemptionMeta.userId || phoneTail) &&
              existingUses >= couponRow.perCustomerLimit
            ) {
              throw new ValidationError(
                `Customer redemption limit (${couponRow.perCustomerLimit}) reached for coupon '${cleanCode}'.`
              );
            }
          }

          await client.couponRedemption.upsert({
            where: {
              couponId_orderId: {
                couponId: couponRow.id,
                orderId: redemptionMeta.orderId,
              },
            },
            create: {
              couponId: couponRow.id,
              orderId: redemptionMeta.orderId,
              userId: redemptionMeta.userId || null,
              customerPhone: redemptionMeta.customerPhone || null,
              customerEmail: redemptionMeta.customerEmail || null,
              discountPaise: Math.max(0, redemptionMeta.discountPaise ?? 0),
              status: 'APPLIED',
              isTest: Boolean(redemptionMeta.isTest),
            },
            update: {},
          });
        }
      }

      const cached = couponsRegistry.get(cleanCode);
      if (cached) {
        cached.usageCount += 1;
      }
      return;
    }

    const coupon = await this.getCouponByCode(cleanCode);
    if (coupon) {
      if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) {
        throw new ValidationError(`Coupon '${coupon.code}' has reached its maximum redemption limit.`);
      }
      coupon.usageCount += 1;
      couponsRegistry.set(coupon.code, coupon);
    }
  }

  /**
   * Deterministic reversal of coupon redemptions when an order is cancelled or payment rejected.
   */
  static async releaseRedemptionsForOrder(
    orderId: string,
    reason: string,
    tx?: Prisma.TransactionClient
  ): Promise<number> {
    if (!isDatabaseAvailable() || !orderId) return 0;
    const client = tx || prisma;

    const applied = await client.couponRedemption.findMany({
      where: { orderId, status: 'APPLIED' },
      select: { id: true, couponId: true },
    });

    if (applied.length === 0) return 0;

    let released = 0;
    for (const row of applied) {
      const updated = await client.couponRedemption.updateMany({
        where: { id: row.id, status: 'APPLIED' },
        data: {
          status: 'RELEASED',
          releasedAt: new Date(),
          releaseReason: reason.slice(0, 200),
        },
      });
      if (updated.count > 0) {
        released += 1;
        await client.$executeRaw`
          UPDATE "coupons"
          SET "usage_count" = GREATEST(0, "usage_count" - 1), "updated_at" = NOW()
          WHERE "id" = ${row.couponId};
        `;
      }
    }

    return released;
  }

  static async createCoupon(input: CreateCouponInput): Promise<CouponDto> {
    const code = PromotionEngine.normalizeCode(input.code);
    if (!code || code.length < 3) {
      throw new ValidationError('Coupon code must be at least 3 characters.');
    }

    if (input.type === 'PERCENTAGE' && (input.value <= 0 || input.value > 100)) {
      throw new ValidationError('Percentage discount value must be between 1% and 100%.');
    }

    if (input.type === 'FLAT_AMOUNT' && input.value <= 0 && !['FREE_SHIPPING', 'FREE_GIFT_THRESHOLD', 'BOGO', 'TIERED_SPEND'].includes(input.promoKind || '')) {
      throw new ValidationError('Flat discount amount must be greater than zero.');
    }

    const promoKind: PromoKind = input.promoKind || input.type;
    const marginFloorPct = input.marginFloorPct ?? 15;

    const candidateDto: CouponDto = {
      id: 'pending',
      campaignId: input.campaignId || null,
      code,
      title: input.title?.trim() || null,
      description: input.description.trim(),
      type: input.type,
      promoKind,
      value: input.value,
      minOrderPaise: input.minOrderPaise || 0,
      maxDiscountPaise: input.maxDiscountPaise || null,
      usageLimit: input.usageLimit || null,
      usageCount: 0,
      perCustomerLimit: input.perCustomerLimit || null,
      stackingMode: input.stackingMode || 'EXCLUSIVE',
      priority: input.priority ?? 100,
      autoApply: Boolean(input.autoApply),
      firstOrderOnly: Boolean(input.firstOrderOnly || promoKind === 'FIRST_ORDER'),
      eligiblePaymentMethods: input.eligiblePaymentMethods || [],
      eligibleCategoryIds: input.eligibleCategoryIds || [],
      eligibleCollectionIds: input.eligibleCollectionIds || [],
      eligibleProductIds: input.eligibleProductIds || [],
      rulesConfig: input.rulesConfig || null,
      marginFloorPct,
      isActive: true,
      validFrom: input.validFrom || null,
      validUntil: input.validUntil || null,
    };

    if (isDatabaseAvailable()) {
      const existing = await prisma.coupon.findUnique({ where: { code } });
      if (existing) {
        throw new ValidationError(`Coupon with code '${code}' already exists.`);
      }

      const marginRes = await this.checkCatalogMarginGuardrail(candidateDto);
      if (marginRes && !marginRes.withinFloor) {
        const canOverride =
          input.actorRole === 'SUPER_ADMIN' &&
          Boolean(input.marginOverrideReason && input.marginOverrideReason.trim().length >= 5);
        if (!canOverride) {
          throw new ValidationError(
            `Margin guardrail breached (${marginRes.effectiveMarginPct}% effective margin vs ${marginFloorPct}% floor). Requires Super Admin override with reason.`
          );
        }
      }

      const markedTest = Boolean(input.isTest) || hasZzTestPrefix(code, input.description);
      const created = await prisma.coupon.create({
        data: {
          campaignId: input.campaignId || null,
          code,
          title: input.title?.trim() || null,
          description: input.description.trim(),
          type: input.type,
          promoKind,
          value: input.value,
          minOrderPaise: input.minOrderPaise || 0,
          maxDiscountPaise: input.maxDiscountPaise || null,
          usageLimit: input.usageLimit || null,
          perCustomerLimit: input.perCustomerLimit || null,
          stackingMode: input.stackingMode || 'EXCLUSIVE',
          priority: input.priority ?? 100,
          autoApply: Boolean(input.autoApply),
          firstOrderOnly: Boolean(input.firstOrderOnly || promoKind === 'FIRST_ORDER'),
          eligiblePaymentMethods: input.eligiblePaymentMethods || [],
          eligibleCategoryIds: input.eligibleCategoryIds || [],
          eligibleCollectionIds: input.eligibleCollectionIds || [],
          eligibleProductIds: input.eligibleProductIds || [],
          rulesConfig: (input.rulesConfig as Prisma.InputJsonValue) ?? Prisma.DbNull,
          marginFloorPct,
          marginOverrideApprovedBy:
            marginRes && !marginRes.withinFloor ? input.marginOverrideApprovedBy || null : null,
          marginOverrideReason:
            marginRes && !marginRes.withinFloor ? input.marginOverrideReason?.trim() || null : null,
          isActive: true,
          isTest: markedTest,
          validFrom: input.validFrom ? new Date(input.validFrom) : null,
          validUntil: input.validUntil ? new Date(input.validUntil) : null,
        },
      });

      const dto = mapDbCouponToDto(created);
      couponsRegistry.set(code, dto);
      return dto;
    }

    if (couponsRegistry.has(code)) {
      throw new ValidationError(`Coupon with code '${code}' already exists.`);
    }

    const newCoupon: CouponDto = {
      ...candidateDto,
      id: `coup_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    };
    couponsRegistry.set(code, newCoupon);
    return newCoupon;
  }

  static async updateCoupon(
    id: string,
    updates: Partial<CouponDto> & { actorRole?: string }
  ): Promise<CouponDto> {
    initializeCoupons();

    if (isDatabaseAvailable()) {
      const existing = await prisma.coupon.findFirst({
        where: { OR: [{ id }, { code: id }] },
      });

      if (existing) {
        const nextType = (updates.type ?? existing.type) as PromotionType;
        const nextValue = updates.value ?? existing.value;
        const nextKind = (updates.promoKind ?? existing.promoKind) as PromoKind;
        if (nextType === 'PERCENTAGE' && (nextValue <= 0 || nextValue > 100)) {
          throw new ValidationError('Percentage discount value must be between 1% and 100%.');
        }
        if (
          nextType === 'FLAT_AMOUNT' &&
          nextValue <= 0 &&
          !['FREE_SHIPPING', 'FREE_GIFT_THRESHOLD', 'BOGO', 'TIERED_SPEND'].includes(nextKind)
        ) {
          throw new ValidationError('Flat discount amount must be greater than zero.');
        }

        const mergedCandidate: CouponDto = {
          ...mapDbCouponToDto(existing),
          ...updates,
          type: nextType,
          promoKind: nextKind,
          value: nextValue,
        };

        if (
          updates.value !== undefined ||
          updates.type !== undefined ||
          updates.maxDiscountPaise !== undefined ||
          updates.marginFloorPct !== undefined ||
          updates.eligibleCategoryIds !== undefined ||
          updates.eligibleProductIds !== undefined
        ) {
          const marginRes = await this.checkCatalogMarginGuardrail(mergedCandidate);
          const floor = mergedCandidate.marginFloorPct ?? 15;
          if (marginRes && !marginRes.withinFloor) {
            const canOverride =
              updates.actorRole === 'SUPER_ADMIN' &&
              Boolean(
                updates.marginOverrideReason && updates.marginOverrideReason.trim().length >= 5
              );
            if (!canOverride) {
              throw new ValidationError(
                `Margin guardrail breached (${marginRes.effectiveMarginPct}% effective margin vs ${floor}% floor). Requires Super Admin override with reason.`
              );
            }
          }
        }

        const updated = await prisma.coupon.update({
          where: { id: existing.id },
          data: {
            ...(updates.campaignId !== undefined ? { campaignId: updates.campaignId } : {}),
            ...(updates.title !== undefined ? { title: updates.title?.trim() || null } : {}),
            ...(updates.isActive !== undefined ? { isActive: updates.isActive } : {}),
            ...(updates.description !== undefined ? { description: updates.description.trim() } : {}),
            ...(updates.type !== undefined ? { type: updates.type } : {}),
            ...(updates.promoKind !== undefined ? { promoKind: updates.promoKind } : {}),
            ...(updates.value !== undefined ? { value: updates.value } : {}),
            ...(updates.minOrderPaise !== undefined ? { minOrderPaise: updates.minOrderPaise } : {}),
            ...(updates.maxDiscountPaise !== undefined ? { maxDiscountPaise: updates.maxDiscountPaise } : {}),
            ...(updates.usageLimit !== undefined ? { usageLimit: updates.usageLimit } : {}),
            ...(updates.perCustomerLimit !== undefined ? { perCustomerLimit: updates.perCustomerLimit } : {}),
            ...(updates.stackingMode !== undefined ? { stackingMode: updates.stackingMode } : {}),
            ...(updates.priority !== undefined ? { priority: updates.priority } : {}),
            ...(updates.autoApply !== undefined ? { autoApply: updates.autoApply } : {}),
            ...(updates.firstOrderOnly !== undefined ? { firstOrderOnly: updates.firstOrderOnly } : {}),
            ...(updates.eligiblePaymentMethods !== undefined
              ? { eligiblePaymentMethods: updates.eligiblePaymentMethods }
              : {}),
            ...(updates.eligibleCategoryIds !== undefined
              ? { eligibleCategoryIds: updates.eligibleCategoryIds }
              : {}),
            ...(updates.eligibleCollectionIds !== undefined
              ? { eligibleCollectionIds: updates.eligibleCollectionIds }
              : {}),
            ...(updates.eligibleProductIds !== undefined
              ? { eligibleProductIds: updates.eligibleProductIds }
              : {}),
            ...(updates.rulesConfig !== undefined
              ? {
                  rulesConfig: updates.rulesConfig
                    ? (updates.rulesConfig as Prisma.InputJsonValue)
                    : Prisma.DbNull,
                }
              : {}),
            ...(updates.marginFloorPct !== undefined ? { marginFloorPct: updates.marginFloorPct } : {}),
            ...(updates.marginOverrideApprovedBy !== undefined
              ? { marginOverrideApprovedBy: updates.marginOverrideApprovedBy }
              : {}),
            ...(updates.marginOverrideReason !== undefined
              ? { marginOverrideReason: updates.marginOverrideReason }
              : {}),
            ...(updates.validFrom !== undefined
              ? { validFrom: updates.validFrom ? new Date(updates.validFrom) : null }
              : {}),
            ...(updates.validUntil !== undefined
              ? { validUntil: updates.validUntil ? new Date(updates.validUntil) : null }
              : {}),
          },
        });

        const dto = mapDbCouponToDto(updated);
        couponsRegistry.set(updated.code, dto);
        return dto;
      }
    }

    let foundCoupon: CouponDto | null = null;
    for (const c of couponsRegistry.values()) {
      if (c.id === id || c.code === id) {
        foundCoupon = c;
        break;
      }
    }

    if (!foundCoupon) {
      throw new NotFoundError(`Coupon '${id}' not found.`);
    }

    Object.assign(foundCoupon, updates);
    couponsRegistry.set(foundCoupon.code, foundCoupon);
    return foundCoupon;
  }
}
