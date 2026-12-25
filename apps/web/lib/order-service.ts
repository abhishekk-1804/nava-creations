/**
 * NAVA CREATIONS — Server-Authoritative Order Service
 * 
 * Strict E-Commerce & Financial Integrity Guarantees:
 * 1. Server-authoritative integer paise: zero floating-point arithmetic.
 * 2. Real-time stock reservation via InventoryReservationService.
 * 3. Sovereign India-First Payments: BharatPe UPI QR & Cash on Delivery (COD).
 * 4. Dual persistence engine: Prisma PostgreSQL (live) with robust structured memory fallback (offline/dev).
 * 5. Full state machine enforcement: @nava/domain OrderStateMachine & PaymentStateMachine.
 */

import { prisma } from '@nava/db';
import crypto from 'node:crypto';
import {
  OrderStateMachine,
  OrderStatus,
  PaymentStatus,
  buildUpiPaymentUri,
  normalizeUtrReference,
  buildVerifiedCreditKey,
  isValidUpiVpaSyntax,
  type UpiAccountMode,
} from '@nava/domain';
import {
  type PaymentLifecycleState,
  assertPaymentLifecycleTransition,
  derivePaymentLifecycleState,
  mapOrderStatusToLifecycleState,
} from './orders/state';
import { ValidationError, NotFoundError, ConflictError } from '@nava/shared';
import { isDatabaseAvailable, CatalogService } from './catalog-service';
import { PaymentService, UpiPaymentInstructionsResult, CodOrderResult } from './payment-service';
import { evaluateCodEligibility } from './cod-eligibility';
import { InventoryReservationService } from './inventory-reservation-service';
import { PromotionService } from './promotion-service';
import { SettingsService, isBankTransferConfigured } from './settings-service';
import { PaymentConfigService, type PaymentInstructionSnapshot } from './payment-config-service';
import { sanitizeUtmSnapshot } from './utm-attribution';
import { CONFIG, buildWhatsAppLink } from './config';
import { calculateBulkTierForLine, isValidGstin } from './bulk-pricing';
import { normalizeIndianPhoneStrict } from '@nava/domain';
import { normalizeIndianPhone } from './format-utils';
import { generateRandomCapabilityToken, hashGuestCapabilityToken } from './order-access';

export const MAX_ACTIVE_UNPAID_RESERVATIONS = 3;

export class TooManyActiveHoldsError extends Error {
  readonly retryAfterSeconds: number;
  constructor(message: string, retryAfterSeconds = 60) {
    super(message);
    this.name = 'TooManyActiveHoldsError';
    this.retryAfterSeconds = Math.max(30, Math.min(900, Math.ceil(retryAfterSeconds)));
  }
}

export interface CreateOrderItemInput {
  variantId: string;
  quantity: number;
}

export interface CustomerAddressInput {
  name: string;
  phone: string;
  email?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  stateCode: string;
  stateName: string;
  postalCode: string;
}

export interface CreateOrderInput {
  items: CreateOrderItemInput[];
  customer: {
    name: string;
    phone: string;
    email?: string;
  };
  shippingAddress: CustomerAddressInput;
  paymentMethod: 'UPI_MERCHANT_QR' | 'COD' | 'NET_BANKING_DIRECT';
  customerNotes?: string;
  couponCode?: string;
  userId?: string;
  channel?: 'WEB' | 'WHATSAPP';
  idempotencyKey?: string;
  walletDeductionPaise?: number;
  giftWrap?: boolean;
  giftMessage?: string;
  hidePriceOnPackingSlip?: boolean;
  companyName?: string;
  gstin?: string;
  quoteId?: string;
  checkoutSessionKey?: string;
  firstTouchUtm?: unknown;
  lastTouchUtm?: unknown;
}

export interface OrderItemDto {
  id: string;
  variantId: string;
  title: string;
  sku: string;
  quantity: number;
  unitPricePaise: number;
  totalPaise: number;
  productSlug?: string | null;
}

export interface OrderPaymentDto {
  id: string;
  method: 'UPI_MERCHANT_QR' | 'COD' | 'NET_BANKING_DIRECT' | string;
  provider: string;
  paymentReference: string;
  amountPaise: number;
  status: PaymentStatus;
  claimedUtr?: string | null;
  verifiedTransactionId?: string | null;
  isDuplicateClaim: boolean;
  verifiedAt?: Date | null;
  verifiedByUserId?: string | null;
  verificationNotes?: string | null;
  courierAwb?: string | null;
  claimSubmittedAt?: Date | null;
  verifiedCreditKey?: string | null;
  collisionFlag?: string | null;
  collisionResolutionStatus?: string | null;
  collisionResolvedByUserId?: string | null;
  collisionResolvedAt?: Date | null;
  collisionResolutionReason?: string | null;
  gatewayRefundId?: string | null;
}

export interface OrderDto {
  id: string;
  orderNumber: string;
  userId?: string | null;
  status: OrderStatus;
  paymentState?: PaymentLifecycleState;
  paymentMethod: 'UPI_MERCHANT_QR' | 'COD' | 'NET_BANKING_DIRECT';
  totalPaise: number;
  subtotalPaise: number;
  taxPaise: number;
  shippingPaise: number;
  discountPaise: number;
  couponCode?: string | null;
  taxMode: string;
  shippingAddress: CustomerAddressInput;
  billingAddress: CustomerAddressInput;
  customerNotes?: string | null;
  rtoAwb?: string | null;
  courierAwb?: string | null;
  courierName?: string | null;
  trackingUrl?: string | null;
  timerPausedAt?: Date | null;
  verificationDeadlineAt?: Date | null;
  reservationExpiresAt?: Date | null;
  cancellationRequestedAt?: Date | null;
  cancellationRequestReason?: string | null;
  items: OrderItemDto[];
  payment?: OrderPaymentDto;
  paymentInstructions?: UpiPaymentInstructionsResult | CodOrderResult;
  guestAccessToken?: string;
  channel?: 'WEB' | 'WHATSAPP';
  whatsappConciergeUrl?: string;
  giftWrap?: boolean;
  giftMessage?: string | null;
  hidePriceOnPackingSlip?: boolean;
  companyName?: string | null;
  gstin?: string | null;
  quoteId?: string | null;
  paymentConfigVersionId?: string | null;
  paymentInstructionSnapshot?: PaymentInstructionSnapshot | null;
  isTestOrder?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// Global singleton in-memory persistent order repository for test execution & offline development
const globalForOrders = globalThis as unknown as {
  __nava_memory_orders__?: Map<string, OrderDto>;
  __nava_idempotency_store__?: Map<string, { order: OrderDto; timestamp: number }>;
  __nava_inflight_idempotency__?: Map<string, Promise<OrderDto>>;
};

if (!globalForOrders.__nava_memory_orders__) {
  globalForOrders.__nava_memory_orders__ = new Map<string, OrderDto>();
}
if (!globalForOrders.__nava_idempotency_store__) {
  globalForOrders.__nava_idempotency_store__ = new Map();
}
if (!globalForOrders.__nava_inflight_idempotency__) {
  globalForOrders.__nava_inflight_idempotency__ = new Map();
}

const memoryOrders = globalForOrders.__nava_memory_orders__;
const idempotencyStore = globalForOrders.__nava_idempotency_store__;
const inFlightIdempotency = globalForOrders.__nava_inflight_idempotency__;

function sanitizeText(input: string): string {
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/javascript:/gi, '')
    .trim();
}

// Helper to seed sample initial orders for admin UI preview if empty
function initializeSampleOrders() {
  if (!memoryOrders.has('NAV-2026-8821')) {
    const sampleDate = new Date();
    const sample1: OrderDto = {
      id: 'ord-mem-001',
      orderNumber: 'NAV-2026-8821',
      status: 'PROCESSING',
      paymentMethod: 'UPI_MERCHANT_QR',
      totalPaise: 349900,
      subtotalPaise: 349900,
      taxPaise: 0,
      shippingPaise: 0,
      discountPaise: 0,
      taxMode: 'UNREGISTERED',
      shippingAddress: {
        name: 'Ananya Rao',
        phone: '+919886011223',
        email: 'ananya.rao@example.in',
        addressLine1: '42, 4th Cross, Indiranagar',
        city: 'Bengaluru',
        stateCode: '29',
        stateName: 'Karnataka',
        postalCode: '560038',
      },
      billingAddress: {
        name: 'Ananya Rao',
        phone: '+919886011223',
        addressLine1: '42, 4th Cross, Indiranagar',
        city: 'Bengaluru',
        stateCode: '29',
        stateName: 'Karnataka',
        postalCode: '560038',
      },
      courierAwb: 'DELHIVERY-BLR-99812',
      items: [
        {
          id: 'item-1',
          variantId: 'var-1-26',
          title: 'Regal Kundan Bridal Chuda & Kada Set (Size 2.6)',
          sku: 'NAV-BDL-KDN-001-26',
          quantity: 1,
          unitPricePaise: 349900,
          totalPaise: 349900,
        },
      ],
      payment: {
        id: 'pay-mem-001',
        method: 'UPI_MERCHANT_QR',
        provider: 'BHARATPE_QR',
        paymentReference: 'PAY-NAV-2026-8821',
        amountPaise: 349900,
        status: 'VERIFIED',
        claimedUtr: '431289004512',
        verifiedTransactionId: 'BANK-CREDIT-992110',
        isDuplicateClaim: false,
        verifiedAt: new Date(sampleDate.getTime() - 86400000),
        verifiedByUserId: 'dev-store-manager',
        verificationNotes: 'Bank settlement confirmed via BharatPe merchant statement',
      },
      createdAt: new Date(sampleDate.getTime() - 86400000),
      updatedAt: new Date(sampleDate.getTime() - 86400000),
    };

    const sample2: OrderDto = {
      id: 'ord-mem-002',
      orderNumber: 'NAV-2026-8822',
      status: 'AWAITING_PAYMENT_VERIFICATION',
      paymentMethod: 'UPI_MERCHANT_QR',
      totalPaise: 189900,
      subtotalPaise: 189900,
      taxPaise: 0,
      shippingPaise: 0,
      discountPaise: 0,
      taxMode: 'UNREGISTERED',
      shippingAddress: {
        name: 'Priyanka Sharma',
        phone: '+919876543210',
        email: 'priyanka@example.in',
        addressLine1: 'Flat 302, Palm Grove',
        city: 'Mumbai',
        stateCode: '27',
        stateName: 'Maharashtra',
        postalCode: '400050',
      },
      billingAddress: {
        name: 'Priyanka Sharma',
        phone: '+919876543210',
        addressLine1: 'Flat 302, Palm Grove',
        city: 'Mumbai',
        stateCode: '27',
        stateName: 'Maharashtra',
        postalCode: '400050',
      },
      items: [
        {
          id: 'item-2',
          variantId: 'var-2-24',
          title: 'Temple Nakshi Antique Kada Pair (Size 2.4)',
          sku: 'NAV-NKS-ANT-002-24',
          quantity: 1,
          unitPricePaise: 189900,
          totalPaise: 189900,
        },
      ],
      payment: {
        id: 'pay-mem-002',
        method: 'UPI_MERCHANT_QR',
        provider: 'BHARATPE_QR',
        paymentReference: 'PAY-NAV-2026-8822',
        amountPaise: 189900,
        status: 'AWAITING_VERIFICATION',
        claimedUtr: '431289110099',
        isDuplicateClaim: false,
      },
      createdAt: sampleDate,
      updatedAt: sampleDate,
    };

    memoryOrders.set(sample1.orderNumber, sample1);
    memoryOrders.set(sample2.orderNumber, sample2);
  }
}

// Auto-seed initial sample orders on module load
initializeSampleOrders();

export class OrderService {
  /**
   * Resets in-memory store for clean test suites.
   */
  static resetForTesting(): void {
    memoryOrders.clear();
    initializeSampleOrders();
  }

  /**
   * Generates a unique, crypto-random order reference number (12 random chars).
   * Format: NAV-<12 random unambiguous chars> (e.g. NAV-K8M4P9X2Q7B3)
   */
  static generateOrderNumber(): string {
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    const bytes = crypto.randomBytes(12);
    let suffix = '';
    for (let i = 0; i < 12; i++) {
      suffix += alphabet[(bytes[i] ?? 0) % alphabet.length];
    }
    return `NAV-${suffix}`;
  }

  /**
   * Generates a high-entropy CSPRNG guest capability token (64 hex chars).
   */
  static generateGuestAccessToken(_orderNumber?: string, _createdAt?: Date): string {
    return generateRandomCapabilityToken();
  }

  /**
   * Legacy stateless HMAC token verification is disabled in V5.
   * Capabilities are strictly verified via SHA-256 hashes in `guest_order_capabilities`.
   */
  static verifyGuestAccessToken(_orderNumber: string, _createdAt: Date, _token?: string | null): boolean {
    return false;
  }

  /**
   * Sanitizes an order object so that sensitive internal tokens (e.g. guestAccessToken)
   * are never returned in public or administrative API response payloads.
   */
  static sanitizeOrder<T extends Partial<OrderDto>>(order: T): Omit<T, 'guestAccessToken'> {
    const { guestAccessToken: _token, ...sanitized } = order;
    return sanitized as Omit<T, 'guestAccessToken'>;
  }

  /**
   * Validates customer details and address format for Indian logistics.
   */
  static validateAddress(address: CustomerAddressInput): void {
    if (!address) {
      throw new ValidationError('Shipping address is required.');
    }
    if (!address.name || address.name.trim().length < 2) {
      throw new ValidationError('Customer name must be at least 2 characters.');
    }
    const phoneRes = normalizeIndianPhoneStrict(address.phone);
    if (!phoneRes.ok) {
      throw new ValidationError(phoneRes.reason);
    }
    if (!address.addressLine1 || address.addressLine1.trim().length < 5) {
      throw new ValidationError('Street address line 1 must be at least 5 characters.');
    }
    if (!address.city || address.city.trim().length < 2) {
      throw new ValidationError('City name is required.');
    }
    const cleanPostal = (address.postalCode || '').trim();
    if (!/^[1-9][0-9]{5}$/.test(cleanPostal)) {
      throw new ValidationError('Please enter a valid 6-digit Indian PIN code (must start with digits 1-9).');
    }
  }

  /**
   * Derives an order idempotency key bound to BOTH the per-session key AND canonical cart/address/totals/payment content.
   * Identical submissions return the existing order; modifying cart items, quantities, totals, address, or payment method yields a distinct key.
   */
  static computeContentBoundIdempotencyKey(
    sessionKey: string,
    input: CreateOrderInput,
    totals?: { subtotalPaise: number; shippingPaise: number; discountPaise: number; totalPaise: number }
  ): string {
    const cleanSession = sessionKey.trim();
    const sortedItems = [...(input.items || [])]
      .map((i) => ({ variantId: String(i.variantId), quantity: Number(i.quantity) }))
      .sort((a, b) => a.variantId.localeCompare(b.variantId));

    const addr = input.shippingAddress || ({} as CustomerAddressInput);
    const canonicalPayload = {
      items: sortedItems,
      paymentMethod: input.paymentMethod,
      couponCode: input.couponCode ? input.couponCode.trim().toUpperCase() : null,
      walletDeductionPaise: typeof input.walletDeductionPaise === 'number' ? input.walletDeductionPaise : 0,
      totals: totals || null,
      shippingAddress: {
        name: String(addr.name || '').trim(),
        phone: normalizeIndianPhone(addr.phone) || String(addr.phone || '').trim(),
        addressLine1: String(addr.addressLine1 || '').trim(),
        postalCode: String(addr.postalCode || '').trim(),
        city: String(addr.city || '').trim(),
        stateCode: String(addr.stateCode || '').trim(),
      },
    };
    const digest = crypto
      .createHash('sha256')
      .update(JSON.stringify(canonicalPayload))
      .digest('hex')
      .slice(0, 24);
    return `${cleanSession}:${digest}`;
  }

  /**
   * Creates and persists a customer order with server-authoritative pricing and stock reservation.
   * MULTI-INSTANCE GUARANTEE: PostgreSQL's unique constraint on `orders.idempotency_key` (`P2002`)
   * is the authoritative source of truth across concurrent/horizontally-scaled server instances.
   * `idempotencyStore` and `inFlightIdempotency` are local-process fast-path optimizations only.
   */
  static async createOrder(input: CreateOrderInput): Promise<OrderDto> {
    const rawSessionKey = input.idempotencyKey?.trim();
    const cleanKey = rawSessionKey
      ? this.computeContentBoundIdempotencyKey(rawSessionKey, input)
      : undefined;

    if (cleanKey) {
      if (isDatabaseAvailable()) {
        const existingDbOrder = await prisma.order.findUnique({
          where: { idempotencyKey: cleanKey },
          select: { orderNumber: true },
        });
        if (existingDbOrder) {
          const hydrated = await this.getOrder(existingDbOrder.orderNumber);
          if (hydrated) return hydrated;
        }
      }
      const cached = idempotencyStore.get(cleanKey);
      if (cached && Date.now() - cached.timestamp < 24 * 60 * 60 * 1000) {
        return cached.order;
      }
      const inFlight = inFlightIdempotency.get(cleanKey);
      if (inFlight) {
        return await inFlight;
      }
    }

    const orderPromise = this.executeCreateOrder({
      ...input,
      idempotencyKey: cleanKey,
    }).catch(async (err: any) => {
      if (cleanKey && err?.code === 'P2002' && isDatabaseAvailable()) {
        const racedOrder = await prisma.order.findUnique({
          where: { idempotencyKey: cleanKey },
          select: { orderNumber: true },
        });
        if (racedOrder) {
          const hydrated = await this.getOrder(racedOrder.orderNumber);
          if (hydrated) return hydrated;
        }
      }
      throw err;
    });
    if (cleanKey) {
      inFlightIdempotency.set(cleanKey, orderPromise);
    }

    try {
      const orderDto = await orderPromise;
      if (cleanKey) {
        idempotencyStore.set(cleanKey, { order: orderDto, timestamp: Date.now() });
      }
      return orderDto;
    } finally {
      if (cleanKey) {
        inFlightIdempotency.delete(cleanKey);
      }
    }
  }

  private static async executeCreateOrder(input: CreateOrderInput): Promise<OrderDto> {
    if (!input.items || input.items.length === 0) {
      throw new ValidationError('Order must contain at least one item.');
    }

    this.validateAddress(input.shippingAddress);
    const settings = await SettingsService.getSettings();

    const cleanGstin = input.gstin ? input.gstin.trim().toUpperCase() : null;
    if (cleanGstin && !isValidGstin(cleanGstin)) {
      throw new ValidationError('Invalid 15-character GSTIN format (example: 29ABCDE1234F1Z5).');
    }
    const cleanGiftMessage = input.giftMessage ? sanitizeText(input.giftMessage).slice(0, 250) : null;
    const cleanCompanyName = input.companyName ? sanitizeText(input.companyName).slice(0, 120) : null;
    const giftWrap = Boolean(input.giftWrap);
    const hidePriceOnPackingSlip = Boolean(input.hidePriceOnPackingSlip);

    // 1. Server-authoritative price validation & variant lookup
    const resolvedItems: OrderItemDto[] = [];
    const promoCartItems: Array<{
      productId: string;
      variantId: string;
      sku: string;
      title: string;
      categoryId?: string | null;
      collectionIds?: string[];
      quantity: number;
      unitPricePaise: number;
    }> = [];
    let subtotalPaise = 0;
    let bulkDiscountPaise = 0;

    for (const item of input.items) {
      if (!item.quantity || item.quantity <= 0 || !Number.isInteger(item.quantity)) {
        throw new ValidationError('Item quantity must be a positive integer.');
      }
      if (!input.quoteId && item.quantity > settings.maxDirectQtyPerLine) {
        throw new ValidationError(
          `Direct checkout supports up to ${settings.maxDirectQtyPerLine} units per size/item. For larger orders, request a custom quote via Corporate & Event Gifting.`
        );
      }

      // Lookup variant from catalog service
      const product = await CatalogService.getProductByVariantId(item.variantId);
      if (!product) {
        throw new NotFoundError(`Product variant ${item.variantId} not found in active catalogue.`);
      }

      const variant = product.variants?.find((v) => v.id === item.variantId);
      if (!variant) {
        throw new NotFoundError(`Variant ${item.variantId} does not exist on product ${product.name}.`);
      }

      // Server-authoritative pricing (never trusts client price)
      const unitPricePaise = variant.pricePaise;
      const totalPaise = unitPricePaise * item.quantity;
      const tierCalc = calculateBulkTierForLine(unitPricePaise, item.quantity);
      bulkDiscountPaise += tierCalc.savingsPaise;
      subtotalPaise += totalPaise;

      resolvedItems.push({
        id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        variantId: variant.id,
        title: `${product.name} (${variant.size ? `Size ${variant.size}` : variant.title})`,
        sku: variant.sku,
        quantity: item.quantity,
        unitPricePaise,
        totalPaise,
      });

      promoCartItems.push({
        productId: product.id,
        variantId: variant.id,
        sku: variant.sku,
        title: product.name,
        categoryId: product.categoryId ?? null,
        collectionIds: product.collections?.map((c) => c.id) ?? [],
        quantity: item.quantity,
        unitPricePaise,
      });
    }

    // 2. Promotional discounts & coupon validation
    let couponDiscountPaise = 0;
    let appliedCouponCode: string | null = null;
    let appliedCouponId: string | null = null;
    let appliedCampaignId: string | null = null;
    let couponShippingWaived = false;
    let promotionSnapshot: Record<string, unknown> | null = null;

    if (input.couponCode && input.couponCode.trim() !== '') {
      const postBulkSubtotal = Math.max(0, subtotalPaise - bulkDiscountPaise);
      const preliminaryShipping = SettingsService.calculateShipping(postBulkSubtotal, settings);
      const discountCalc = await PromotionService.validateAndApply(
        input.couponCode,
        postBulkSubtotal,
        undefined,
        {
          shippingPaise: preliminaryShipping,
          paymentMethod: input.paymentMethod,
          items: promoCartItems,
          userId: input.userId || null,
          customerPhone: input.shippingAddress.phone,
          customerEmail: input.shippingAddress.email || null,
        }
      );
      if (!discountCalc.isValid) {
        throw new ValidationError(discountCalc.rejectionReason || 'Invalid coupon code applied.');
      }
      couponDiscountPaise = discountCalc.discountPaise;
      appliedCouponCode = discountCalc.couponCode;
      appliedCouponId = discountCalc.couponId || null;
      couponShippingWaived = Boolean(discountCalc.shippingWaived);
      const matchedCoupon = await PromotionService.getCouponByCode(appliedCouponCode);
      appliedCampaignId = matchedCoupon?.campaignId || null;
      promotionSnapshot = {
        code: appliedCouponCode,
        couponId: appliedCouponId,
        campaignId: appliedCampaignId,
        promoKind: discountCalc.promoKind || matchedCoupon?.promoKind || null,
        discountPaise: couponDiscountPaise,
        shippingWaived: couponShippingWaived,
        shippingDiscountPaise: discountCalc.shippingDiscountPaise || 0,
        freeGift: discountCalc.freeGift || null,
        explanation: discountCalc.explanation || null,
        evaluatedAt: new Date().toISOString(),
      };
    }

    const discountPaise = bulkDiscountPaise + couponDiscountPaise;

    // 3. Dynamic Authoritative Shipping Calculation (SettingsService)
    const netSubtotal = Math.max(0, subtotalPaise - discountPaise);
    const isTrialSku = resolvedItems.some(
      (i) =>
        i.sku?.toLowerCase().includes('trial') ||
        i.variantId?.toLowerCase().includes('trial') ||
        i.title?.toLowerCase().includes('trial') ||
        i.title?.includes('₹1')
    );
    const isOneRupeeOrder = netSubtotal === 100 || isTrialSku;
    const shippingPaise =
      isOneRupeeOrder || couponShippingWaived
        ? 0
        : SettingsService.calculateShipping(netSubtotal, settings);
    const totalPaise = netSubtotal + shippingPaise;
    const requestedWalletDeduction = Math.max(0, input.walletDeductionPaise || 0);
    const walletRedeemedPaise = Math.min(requestedWalletDeduction, totalPaise);
    const payablePaise = totalPaise - walletRedeemedPaise;
    const isFullyPaidByWallet = walletRedeemedPaise > 0 && payablePaise === 0;

    const orderNumber = this.generateOrderNumber();
    const paymentRef = `PAY-${orderNumber}`;

    const dbActivePaymentSnapshot = isDatabaseAvailable()
      ? await PaymentConfigService.buildSnapshotForOrder(input.paymentMethod)
      : null;

    // 4. Determine initial statuses
    let initialOrderStatus: OrderStatus;
    let initialPaymentStatus: PaymentStatus;
    let paymentInstructions: UpiPaymentInstructionsResult | CodOrderResult | undefined;

    if (isFullyPaidByWallet) {
      initialOrderStatus = 'PAYMENT_CONFIRMED';
      initialPaymentStatus = 'VERIFIED';
      paymentInstructions = {
        orderNumber,
        amountPaise: 0,
        upiIntentUrl: '',
        qrDataUrl: '',
        vpa: 'nava.wallet@internal',
        merchantName: 'NAVA CREATIONS',
        expiresAt: new Date(Date.now() + 86400000),
      } as any;
    } else if (input.paymentMethod === 'UPI_MERCHANT_QR') {
      if (settings.upiEnabled === false) {
        throw new ValidationError('UPI payment is currently disabled by store management.');
      }
      const effectiveVpa = (dbActivePaymentSnapshot?.upiVpa || settings.upiVpa || '').trim();
      const hasSettingsUpi = Boolean(
        settings.isMerchantConfirmed &&
          isValidUpiVpaSyntax(effectiveVpa) &&
          effectiveVpa !== 'UNCONFIGURED_MERCHANT_VPA'
      );
      if (!PaymentService.isUpiConfigured() && !hasSettingsUpi) {
        throw new ValidationError(
          'Studio UPI collection is not yet configured or approved by the business owner. Please select Cash on Delivery or contact our studio via WhatsApp.'
        );
      }
      initialOrderStatus = 'AWAITING_PAYMENT_VERIFICATION';
      initialPaymentStatus = 'INITIATED';

      if (hasSettingsUpi && isValidUpiVpaSyntax(effectiveVpa)) {
        const upiMode: UpiAccountMode =
          (dbActivePaymentSnapshot?.upiMode || settings.upiMode) === 'VERIFIED_MERCHANT'
            ? 'VERIFIED_MERCHANT'
            : 'STANDARD_VPA';
        const effectiveMcc =
          upiMode === 'VERIFIED_MERCHANT'
            ? (dbActivePaymentSnapshot?.merchantCategoryCode ?? settings.merchantCategoryCode ?? null) || null
            : null;
        const effectiveMerchant =
          (dbActivePaymentSnapshot?.merchantName || settings.merchantName || 'NAVA CREATIONS').trim();
        const built = buildUpiPaymentUri({
          upiVpa: effectiveVpa,
          merchantName: effectiveMerchant,
          amountPaise: payablePaise,
          orderNumber,
          upiMode,
          merchantCategoryCode: effectiveMcc,
        });
        paymentInstructions = {
          orderNumber,
          amountPaise: payablePaise,
          amountRupees: built.amountRupees,
          vpa: effectiveVpa,
          merchantName: effectiveMerchant,
          upiIntentUrl: built.upiUri,
          qrImageUrl: '',
          orderReferenceTag: built.orderReferenceTag,
          status: 'AWAITING_PAYMENT_VERIFICATION',
          customerState: 'AWAITING_PAYMENT',
          instructions:
            dbActivePaymentSnapshot?.upiInstructions ||
            settings.upiInstructions ||
            `Pay using the UPI QR code or UPI ID (${effectiveVpa}) below and enter your 12-digit RRN after payment.`,
        };
      } else {
        paymentInstructions = PaymentService.generateUpiInstructions({
          orderNumber,
          amountPaise: payablePaise,
        });
      }
    } else if (input.paymentMethod === 'NET_BANKING_DIRECT') {
      if (settings.bankTransferEnabled === false || !isBankTransferConfigured(settings)) {
        throw new ValidationError('Direct bank transfer is currently unavailable or not configured.');
      }
      if (payablePaise < settings.bankTransferThresholdPaise) {
        throw new ValidationError(
          `Direct bank transfer is enabled for orders of ₹${(settings.bankTransferThresholdPaise / 100).toLocaleString('en-IN')} or above.`
        );
      }
      initialOrderStatus = 'AWAITING_PAYMENT_VERIFICATION';
      initialPaymentStatus = 'INITIATED';
    } else {
      // Cash on Delivery — Server-Side COD Eligibility Engine
      const variantIds = input.items.map((i) => i.variantId);
      const variantRows = await prisma.productVariant.findMany({
        where: { id: { in: variantIds } },
        include: {
          product: {
            select: { id: true, name: true, categoryId: true, codEligibility: true, isMadeToOrder: true, isCustomisable: true },
          },
        },
      });
      const codCheck = evaluateCodEligibility({
        settings,
        payablePaise,
        postalCode: input.shippingAddress.postalCode,
        customerPhone: input.shippingAddress.phone,
        products: variantRows.map((v) => v.product),
      });
      if (!codCheck.eligible) {
        throw new ValidationError(codCheck.reason || 'Cash on Delivery is unavailable for this order.');
      }

      initialOrderStatus = 'PENDING_PAYMENT';
      initialPaymentStatus = 'PENDING_COLLECTION';

      paymentInstructions = PaymentService.createCodOrder({
        orderNumber,
        amountPaise: payablePaise,
        customerPhone: input.shippingAddress.phone,
        shippingPostalCode: input.shippingAddress.postalCode,
      });
    }

    const orderChannel = input.channel || 'WEB';
    let customerNotes = input.customerNotes ? sanitizeText(input.customerNotes) : null;
    if (walletRedeemedPaise > 0) {
      const walletTag = `[WALLET_REDEEMED: ₹${(walletRedeemedPaise / 100).toFixed(2)}]`;
      customerNotes = customerNotes ? `${customerNotes} ${walletTag}` : walletTag;
    }
    let whatsappConciergeUrl: string | undefined;

    if (orderChannel === 'WHATSAPP') {
      customerNotes = customerNotes ? `[CHANNEL: WHATSAPP] ${customerNotes}` : '[CHANNEL: WHATSAPP]';
      const msg = `Order ${orderNumber} - NAVA Creations: Hi! I have placed an artisanal order (${orderNumber}) for ₹${(totalPaise / 100).toFixed(2)}. Please confirm receipt.`;
      whatsappConciergeUrl = buildWhatsAppLink(msg, settings.whatsappNumber);
    }

    const initialPaymentState: PaymentLifecycleState = isFullyPaidByWallet
      ? 'paid'
      : input.paymentMethod === 'COD'
      ? 'confirmed'
      : 'awaiting_payment';

    assertPaymentLifecycleTransition('created', initialPaymentState, {
      paymentMethod: input.paymentMethod,
      payablePaise,
      totalPaise,
      isWalletOnly: isFullyPaidByWallet,
    });

    const orderDto: OrderDto = {
      id: `ord_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      orderNumber,
      userId: input.userId || null,
      status: initialOrderStatus,
      paymentState: initialPaymentState,
      paymentMethod: input.paymentMethod,
      subtotalPaise,
      shippingPaise,
      taxPaise: 0,
      discountPaise,
      couponCode: appliedCouponCode,
      totalPaise,
      taxMode: 'UNREGISTERED',
      shippingAddress: input.shippingAddress,
      billingAddress: input.shippingAddress,
      customerNotes,
      channel: orderChannel,
      whatsappConciergeUrl,
      giftWrap,
      giftMessage: cleanGiftMessage,
      hidePriceOnPackingSlip,
      companyName: cleanCompanyName,
      gstin: cleanGstin,
      quoteId: input.quoteId || null,
      items: resolvedItems,
      payment: {
        id: `pay_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        method: input.paymentMethod,
        provider: isFullyPaidByWallet
          ? 'NAVA_WALLET'
          : input.paymentMethod === 'UPI_MERCHANT_QR'
          ? 'BHARATPE_QR'
          : input.paymentMethod === 'NET_BANKING_DIRECT'
          ? 'NEFT_RTGS_BANK_TRANSFER'
          : 'COD',
        paymentReference: isFullyPaidByWallet ? `PAY-WALLET-${orderNumber}` : paymentRef,
        amountPaise: payablePaise,
        status: initialPaymentStatus,
        isDuplicateClaim: false,
        verifiedTransactionId: isFullyPaidByWallet ? `WALLET-${orderNumber}` : undefined,
        verifiedAt: isFullyPaidByWallet ? new Date() : undefined,
      },
      paymentInstructions,
      guestAccessToken: undefined,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Session-first unpaid stock-hoarding guard (protects inventory without blocking shared Indian NAT IPs)
    if (isDatabaseAvailable() && !input.quoteId && !isFullyPaidByWallet) {
      const now = new Date();
      const inputPhoneNorm = normalizeIndianPhone(input.shippingAddress.phone) || input.shippingAddress.phone.trim();
      const inputEmailNorm = (input.shippingAddress.email || input.customer?.email || '').trim().toLowerCase();

      const activeHolds = await prisma.inventoryReservation.findMany({
        where: {
          status: 'PENDING',
          expiresAt: { gt: now },
          orderId: { not: null },
        },
        select: {
          orderId: true,
          expiresAt: true,
          checkoutSessionKey: true,
          order: {
            select: {
              userId: true,
              status: true,
              shippingAddress: true,
            },
          },
        },
        take: 250,
      });

      const matchingOrderExpiries = new Map<string, number>();
      for (const hold of activeHolds) {
        if (!hold.orderId || hold.order?.status === 'CANCELLED') continue;
        const addr = (hold.order?.shippingAddress || {}) as { phone?: string; email?: string };
        const holdPhoneNorm = addr.phone ? (normalizeIndianPhone(addr.phone) || addr.phone.trim()) : '';
        const holdEmailNorm = (addr.email || '').trim().toLowerCase();

        const sameUser = Boolean(input.userId && hold.order?.userId && hold.order.userId === input.userId);
        const sameSession = Boolean(input.checkoutSessionKey && hold.checkoutSessionKey === input.checkoutSessionKey);
        const samePhone = Boolean(inputPhoneNorm && holdPhoneNorm && inputPhoneNorm === holdPhoneNorm);
        const sameEmail = Boolean(inputEmailNorm && holdEmailNorm && inputEmailNorm === holdEmailNorm);

        if (sameUser || sameSession || samePhone || sameEmail) {
          const prevExp = matchingOrderExpiries.get(hold.orderId) ?? Infinity;
          matchingOrderExpiries.set(hold.orderId, Math.min(prevExp, hold.expiresAt.getTime()));
        }
      }

      if (matchingOrderExpiries.size >= MAX_ACTIVE_UNPAID_RESERVATIONS) {
        const earliestExpiryMs = Math.min(...Array.from(matchingOrderExpiries.values()));
        const retryAfterSec = Math.max(30, Math.ceil((earliestExpiryMs - now.getTime()) / 1000));
        throw new TooManyActiveHoldsError(
          `You already have ${MAX_ACTIVE_UNPAID_RESERVATIONS} pending unpaid order holds. Please complete payment or cancel an existing reservation before placing another order.`,
          retryAfterSec
        );
      }
    }

    // 5. Unified Interactive Database Transaction (Fail-Closed, Zero Phantom Holds)
    if (isDatabaseAvailable()) {
      const paymentSnapshot =
        dbActivePaymentSnapshot ||
        (await PaymentConfigService.buildSnapshotForOrder(orderDto.paymentMethod));
      const createdOrderDto = await prisma.$transaction(
        async (tx) => {
        // Step A: Concurrency-Safe Stock Reservation with Deterministic Sorting (ARCH-03 Fix)
        const sortedItems = [...resolvedItems].sort((a, b) => a.variantId.localeCompare(b.variantId));
        const reservationIds: string[] = [];

        for (const item of sortedItems) {
          const res = await InventoryReservationService.reserveStock(
            {
              variantId: item.variantId,
              quantity: item.quantity,
              checkoutSessionKey: input.checkoutSessionKey,
              ttlMinutes: settings.paymentWindowMinutes,
            },
            tx
          );
          reservationIds.push(res.id);
        }

        // Step B: Mark as test order automatically if any ordered item is a DRAFT/test product or buyer is a test user
        const [orderedVariants, buyerUser] = await Promise.all([
          tx.productVariant.findMany({
            where: { id: { in: sortedItems.map((i) => i.variantId) } },
            select: { product: { select: { status: true, isTest: true } } },
          }),
          input.userId
            ? tx.user.findUnique({ where: { id: input.userId }, select: { isTest: true } })
            : Promise.resolve(null),
        ]);
        const containsDraftTestProduct =
          orderedVariants.some((v) => v.product?.status === 'DRAFT' || v.product?.isTest === true) ||
          Boolean(buyerUser?.isTest);

        // Step C: Insert Order, Items, and Payment (Satisfying foreign key first - ARCH-02 Fix)
        const createdOrder = await tx.order.create({
          data: {
            orderNumber: orderDto.orderNumber,
            isTestOrder: containsDraftTestProduct,
            idempotencyKey: input.idempotencyKey?.trim() || null,
            userId: input.userId || null,
            status: orderDto.status,
            paymentState: initialPaymentState,
            paymentMethod: orderDto.paymentMethod,
            paymentConfigVersionId: paymentSnapshot.versionId,
            paymentInstructionSnapshot: paymentSnapshot as unknown as object,
            couponId: appliedCouponId,
            campaignId: appliedCampaignId,
            promotionSnapshot: promotionSnapshot ? (promotionSnapshot as unknown as object) : undefined,
            firstTouchUtm: (() => {
              const s = sanitizeUtmSnapshot(input.firstTouchUtm);
              return s ? (s as unknown as object) : undefined;
            })(),
            lastTouchUtm: (() => {
              const s = sanitizeUtmSnapshot(input.lastTouchUtm);
              return s ? (s as unknown as object) : undefined;
            })(),
            subtotalPaise: orderDto.subtotalPaise,
            shippingPaise: orderDto.shippingPaise,
            taxPaise: orderDto.taxPaise,
            discountPaise: orderDto.discountPaise,
            totalPaise: orderDto.totalPaise,
            taxMode: orderDto.taxMode,
            giftWrap,
            giftMessage: cleanGiftMessage,
            hidePriceOnPackingSlip,
            companyName: cleanCompanyName,
            gstin: cleanGstin,
            quoteId: input.quoteId || null,
            shippingAddress: orderDto.shippingAddress as unknown as object,
            billingAddress: orderDto.billingAddress as unknown as object,
            items: {
              create: orderDto.items.map((i) => ({
                variantId: i.variantId,
                title: i.title,
                sku: i.sku,
                quantity: i.quantity,
                unitPricePaise: i.unitPricePaise,
                totalPaise: i.totalPaise,
              })),
            },
            payments: {
              create: {
                method: orderDto.paymentMethod,
                provider: orderDto.payment?.provider || 'BHARATPE_QR',
                paymentReference: orderDto.payment?.paymentReference || paymentRef,
                amountPaise: payablePaise,
                paymentConfigVersionId: paymentSnapshot.versionId,
                status: orderDto.payment?.status || initialPaymentStatus,
                verifiedTransactionId: isFullyPaidByWallet ? `WALLET-${orderNumber}` : undefined,
                verifiedCreditKey: isFullyPaidByWallet ? buildVerifiedCreditKey(`WALLET-${orderNumber}`) : undefined,
                verifiedAt: isFullyPaidByWallet ? new Date() : undefined,
              },
            },
          },
        });

        // Step C2: Atomic Coupon Usage Increment & CouponRedemption Ledger within Same Transaction
        if (appliedCouponCode) {
          await PromotionService.incrementUsage(appliedCouponCode, tx, {
            orderId: createdOrder.id,
            userId: input.userId || null,
            customerPhone: input.shippingAddress.phone,
            customerEmail: input.shippingAddress.email || null,
            discountPaise: couponDiscountPaise,
            isTest: containsDraftTestProduct,
          });
        }

        // Step D: Link Reservations to the Newly Created Order
        await tx.inventoryReservation.updateMany({
          where: { id: { in: reservationIds } },
          data: {
            orderId: createdOrder.id,
            status: isFullyPaidByWallet ? 'CONFIRMED' : 'PENDING',
          },
        });

        if (isFullyPaidByWallet) {
          for (const item of sortedItems) {
            await tx.inventoryItem.updateMany({
              where: { variantId: item.variantId },
              data: {
                reservedQty: { decrement: item.quantity },
                allocatedSoldQty: { increment: item.quantity },
              },
            });
          }
        }

        // Step E: Debit Customer Wallet directly within transaction boundary via authoritative wallet_ledger
        if (input.userId && walletRedeemedPaise > 0) {
          const { WalletService } = await import('./wallet-service');
          await WalletService.debitWalletInTx(tx, {
            customerId: input.userId,
            amountPaise: walletRedeemedPaise,
            reason: 'ORDER_REDEMPTION',
            orderNumber: orderDto.orderNumber,
            idempotencyKey: `order_debit_${orderDto.orderNumber}`,
          });
        }

        orderDto.id = createdOrder.id;
        orderDto.createdAt = createdOrder.createdAt;
        orderDto.updatedAt = createdOrder.updatedAt;

        const rawCapabilityToken = generateRandomCapabilityToken();
        await tx.guestOrderCapability.create({
          data: {
            orderId: createdOrder.id,
            tokenHash: hashGuestCapabilityToken(rawCapabilityToken),
            scope: 'FULL',
            expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
          },
        });
        orderDto.guestAccessToken = rawCapabilityToken;

        // Same-transaction durable outbox insert (zero lost messages on crash between commit & send)
        const { NotificationService: OutboxNotif } = await import('./notification-service');
        await OutboxNotif.enqueueOutboxInTx(
          tx,
          isFullyPaidByWallet || orderDto.paymentMethod === 'COD'
            ? 'ORDER_CREATED_COD_CONFIRMED'
            : 'ORDER_CREATED_UPI_PENDING',
          orderDto
        );

        // Sync local memory cache for immediate queries
        memoryOrders.set(orderDto.orderNumber, orderDto);

        return orderDto;
      },
      {
        maxWait: 10000,
        timeout: 30000,
      }
    );

    try {
      const { NotificationService } = await import('./notification-service');
      NotificationService.scheduleImmediateOutboxFlush(createdOrderDto.orderNumber);
    } catch (_notifErr) {
      console.warn('[OrderService:createOrder] Non-blocking notification schedule error:', _notifErr);
    }

    // Non-blocking zero-PII owner alert (NEW_ORDER Normal, or HIGH_VALUE_ORDER Urgent)
    try {
      const { OwnerAlertsService } = await import('./owner-alerts-service');
      const highValThresholdPaise = Math.max(500000, settings.bankTransferThresholdPaise || 2500000);
      const isHighValue = createdOrderDto.totalPaise >= highValThresholdPaise;
      await OwnerAlertsService.sendOwnerAlert({
        event: isHighValue ? 'HIGH_VALUE_ORDER' : 'NEW_ORDER',
        eventKey: `order-created:${createdOrderDto.orderNumber}`,
        subject: isHighValue ? 'High-Value Order Placed' : 'New Order Placed',
        message: `${createdOrderDto.paymentMethod === 'COD' ? 'Cash on Delivery' : 'UPI / Bank'} order received.`,
        severity: isHighValue ? 'CRITICAL' : 'INFO',
        orderId: createdOrderDto.id,
        orderNumber: createdOrderDto.orderNumber,
        amountPaise: createdOrderDto.totalPaise,
        city: createdOrderDto.shippingAddress?.city || null,
        state: createdOrderDto.shippingAddress?.stateName || null,
        linkUrl: `/admin/orders/${createdOrderDto.id}`,
        metadata: { isTestOrder: Boolean(createdOrderDto.isTestOrder) },
      });
    } catch {
      // Non-blocking owner alert
    }

    return createdOrderDto;
  }

    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'Database service is unavailable. Order creation cannot proceed in production without persistent database.'
      );
    }

    // In-Memory Fallback Path (dev/offline mode without database)
    for (const item of resolvedItems) {
      await InventoryReservationService.reserveStock({
        variantId: item.variantId,
        quantity: item.quantity,
      });
    }

    if (appliedCouponCode) {
      await PromotionService.incrementUsage(appliedCouponCode);
    }

    memoryOrders.set(orderDto.orderNumber, orderDto);
    return orderDto;
  }

  /**
   * Creates a verified quote-linked B2B / bespoke order honoring negotiated unit prices,
   * supporting UPI QR, COD (up to codMaxPaise), or NEFT/RTGS/IMPS bank transfer above threshold.
   */
  static async createOrderFromQuote(
    quote: {
      id: string;
      quoteNumber: string;
      customerName: string;
      customerPhone: string;
      customerEmail?: string | null;
      subtotalPaise: number;
      discountPaise: number;
      shippingPaise: number;
      totalPaise: number;
      items: Array<{
        variantId?: string | null;
        title: string;
        size?: string | null;
        quantity: number;
        unitPricePaise: number;
        totalPaise: number;
      }>;
    },
    input: {
      shippingAddress: CustomerAddressInput;
      paymentMethod: 'UPI_MERCHANT_QR' | 'COD' | 'NET_BANKING_DIRECT';
      giftWrap?: boolean;
      giftMessage?: string;
      hidePriceOnPackingSlip?: boolean;
      companyName?: string;
      gstin?: string;
      userId?: string;
    }
  ): Promise<OrderDto> {
    this.validateAddress(input.shippingAddress);
    const settings = await SettingsService.getSettings();

    const cleanGstin = input.gstin ? input.gstin.trim().toUpperCase() : null;
    if (cleanGstin && !isValidGstin(cleanGstin)) {
      throw new ValidationError('Invalid 15-character GSTIN format (example: 29ABCDE1234F1Z5).');
    }
    const cleanGiftMessage = input.giftMessage ? sanitizeText(input.giftMessage).slice(0, 250) : null;
    const cleanCompanyName = input.companyName ? sanitizeText(input.companyName).slice(0, 120) : null;

    if (input.paymentMethod === 'UPI_MERCHANT_QR' && (settings.upiEnabled === false || !PaymentService.isUpiConfigured())) {
      throw new ValidationError('Merchant UPI collection is not enabled or configured.');
    }
    if (
      input.paymentMethod === 'NET_BANKING_DIRECT' &&
      (settings.bankTransferEnabled === false ||
        !isBankTransferConfigured(settings) ||
        quote.totalPaise < settings.bankTransferThresholdPaise)
    ) {
      throw new ValidationError(
        settings.bankTransferEnabled === false || !isBankTransferConfigured(settings)
          ? 'Direct bank transfer is currently unavailable or not configured.'
          : `Direct bank transfer is enabled only for orders of ₹${(settings.bankTransferThresholdPaise / 100).toLocaleString('en-IN')} or above.`
      );
    }
    if (input.paymentMethod === 'COD') {
      const codCheck = evaluateCodEligibility({
        settings,
        payablePaise: quote.totalPaise,
        postalCode: input.shippingAddress.postalCode,
        customerPhone: quote.customerPhone,
      });
      if (!codCheck.eligible) {
        throw new ValidationError(codCheck.reason || 'Cash on Delivery is unavailable.');
      }
    }

    const orderNumber = this.generateOrderNumber();
    const paymentRef = `PAY-${orderNumber}`;
    const initialOrderStatus: OrderStatus =
      input.paymentMethod === 'COD' ? 'PENDING_PAYMENT' : 'AWAITING_PAYMENT_VERIFICATION';
    const initialPaymentStatus: PaymentStatus =
      input.paymentMethod === 'COD' ? 'PENDING_COLLECTION' : 'INITIATED';
    const initialPaymentState: PaymentLifecycleState = 'awaiting_payment';

    const fallbackVariant = await prisma.productVariant.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true, sku: true },
    });
    if (!fallbackVariant) {
      throw new ValidationError('No active catalogue variant available to anchor quote order.');
    }

    const resolvedItems = [];
    let containsTestQuoteProduct = false;
    for (const item of quote.items) {
      let resolvedVarId = fallbackVariant.id;
      let resolvedSku = fallbackVariant.sku;
      if (item.variantId) {
        const matched = await prisma.productVariant.findUnique({
          where: { id: item.variantId },
          select: { id: true, sku: true, product: { select: { status: true, isTest: true } } },
        });
        if (matched) {
          resolvedVarId = matched.id;
          resolvedSku = matched.sku;
          if (matched.product?.isTest || matched.product?.status === 'DRAFT') {
            containsTestQuoteProduct = true;
          }
        }
      }
      resolvedItems.push({
        variantId: resolvedVarId,
        title: `${item.title}${item.size ? ` (Size ${item.size})` : ''}`,
        sku: resolvedSku,
        quantity: item.quantity,
        unitPricePaise: item.unitPricePaise,
        totalPaise: item.totalPaise,
      });
    }

    const [quoteRow, quoteBuyer] = await Promise.all([
      prisma.quote.findUnique({
        where: { id: quote.id },
        select: { enquiry: { select: { isTest: true } } },
      }),
      input.userId
        ? prisma.user.findUnique({ where: { id: input.userId }, select: { isTest: true } })
        : Promise.resolve(null),
    ]);
    const isQuoteTestOrder =
      containsTestQuoteProduct || Boolean(quoteRow?.enquiry?.isTest) || Boolean(quoteBuyer?.isTest);
    const quotePaySnapshot = await PaymentConfigService.buildSnapshotForOrder(input.paymentMethod);

    const createdOrder = await prisma.order.create({
      data: {
        orderNumber,
        isTestOrder: isQuoteTestOrder,
        idempotencyKey: `quote_accept_${quote.id}_${orderNumber}`,
        userId: input.userId || null,
        status: initialOrderStatus,
        paymentState: initialPaymentState,
        paymentMethod: input.paymentMethod,
        paymentConfigVersionId: quotePaySnapshot.versionId,
        paymentInstructionSnapshot: quotePaySnapshot as unknown as object,
        subtotalPaise: quote.subtotalPaise,
        shippingPaise: quote.shippingPaise,
        taxPaise: 0,
        discountPaise: quote.discountPaise,
        totalPaise: quote.totalPaise,
        taxMode: 'UNREGISTERED',
        giftWrap: Boolean(input.giftWrap),
        giftMessage: cleanGiftMessage,
        hidePriceOnPackingSlip: Boolean(input.hidePriceOnPackingSlip),
        companyName: cleanCompanyName,
        gstin: cleanGstin,
        quoteId: quote.id,
        shippingAddress: input.shippingAddress as unknown as object,
        billingAddress: input.shippingAddress as unknown as object,
        items: {
          create: resolvedItems,
        },
        payments: {
          create: {
            method: input.paymentMethod,
            provider:
              input.paymentMethod === 'UPI_MERCHANT_QR'
                ? 'BHARATPE_QR'
                : input.paymentMethod === 'NET_BANKING_DIRECT'
                ? 'NEFT_RTGS_BANK_TRANSFER'
                : 'COD',
            paymentReference: paymentRef,
            amountPaise: quote.totalPaise,
            status: initialPaymentStatus,
          },
        },
      },
      include: { items: true, payments: true },
    });

    const rawQuoteCapabilityToken = generateRandomCapabilityToken();
    await prisma.guestOrderCapability.create({
      data: {
        orderId: createdOrder.id,
        tokenHash: hashGuestCapabilityToken(rawQuoteCapabilityToken),
        scope: 'FULL',
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });

    const dto = (await this.getOrder(createdOrder.orderNumber))!;
    dto.guestAccessToken = rawQuoteCapabilityToken;

    try {
      const { NotificationService } = await import('./notification-service');
      if (dto.paymentMethod === 'COD') {
        await NotificationService.dispatchLifecycleNotification('ORDER_CREATED_COD_CONFIRMED', dto);
      } else {
        await NotificationService.dispatchLifecycleNotification('ORDER_CREATED_UPI_PENDING', dto);
      }
    } catch (_notifErr) {
      // Non-blocking notification dispatch
    }

    return dto;
  }

  /**
   * Retrieves an order by orderNumber.
   */
  static async getOrder(orderNumber: string): Promise<OrderDto | null> {
    initializeSampleOrders();

    if (isDatabaseAvailable()) {
      try {
        const order = await prisma.order.findFirst({
          where: {
            OR: [
              { orderNumber },
              { id: orderNumber },
            ],
          },
          include: {
            items: {
              include: {
                variant: {
                  include: {
                    product: {
                      select: { slug: true },
                    },
                  },
                },
              },
            },
            payments: true,
            reservations: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
            refunds: {
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        });

        if (order) {
          const payment = order.payments[0];
          const latestReservation = (order as any).reservations?.[0];
          const latestRefund = (order as any).refunds?.[0];
          const settings = await SettingsService.getSettings();
          const defaultExpiry = new Date(order.createdAt.getTime() + settings.paymentWindowMinutes * 60 * 1000);
          const effectiveExpiresAt = latestReservation?.expiresAt || defaultExpiry;
          const derivedPaymentState = derivePaymentLifecycleState({
            orderStatus: order.status,
            paymentStatus: payment?.status,
            paymentMethod: order.paymentMethod,
            explicitPaymentState: order.paymentState,
          });
          // Read-time 10-minute hold expiry evaluation: never display an expired unpaid UPI hold as active while awaiting cron
          const isUnpaidUpiHold =
            (order.paymentMethod === 'UPI_MERCHANT_QR' || order.paymentMethod === 'NET_BANKING_DIRECT') &&
            (derivedPaymentState === 'awaiting_payment' || derivedPaymentState === 'created') &&
            payment?.status !== 'VERIFIED' &&
            payment?.status !== 'AWAITING_VERIFICATION' &&
            !payment?.claimedUtr &&
            !order.timerPausedAt &&
            !['PAYMENT_CONFIRMED', 'PROCESSING', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURN_REQUESTED', 'RETURNED', 'CLOSED', 'RTO_DELIVERED'].includes(order.status);
          const readTimePaymentState =
            isUnpaidUpiHold && effectiveExpiresAt.getTime() <= Date.now()
              ? 'expired'
              : derivedPaymentState;
          return {
            id: order.id,
            orderNumber: order.orderNumber,
            userId: order.userId,
            status: order.status,
            paymentState: readTimePaymentState,
            paymentMethod: order.paymentMethod,
            totalPaise: order.totalPaise,
            subtotalPaise: order.subtotalPaise,
            taxPaise: order.taxPaise,
            shippingPaise: order.shippingPaise,
            discountPaise: order.discountPaise,
            taxMode: order.taxMode,
            shippingAddress: order.shippingAddress as unknown as CustomerAddressInput,
            billingAddress: order.billingAddress as unknown as CustomerAddressInput,
            timerPausedAt: order.timerPausedAt,
            verificationDeadlineAt: order.verificationDeadlineAt,
            reservationExpiresAt: effectiveExpiresAt,
            cancellationRequestedAt: order.cancellationRequestedAt || null,
            cancellationRequestReason: order.cancellationRequestReason || null,
            courierAwb: (payment?.courierAwb) || null,
            courierName: (payment?.courierAwb) ? 'BlueDart Express' : null,
            trackingUrl: (payment?.courierAwb) ? `https://www.bluedart.com/tracking?awb=${payment.courierAwb}` : null,
            rtoAwb: order.rtoAwb || null,
            giftWrap: Boolean((order as any).giftWrap),
            giftMessage: (order as any).giftMessage || null,
            hidePriceOnPackingSlip: Boolean((order as any).hidePriceOnPackingSlip),
            companyName: (order as any).companyName || null,
            gstin: (order as any).gstin || null,
            quoteId: (order as any).quoteId || null,
            paymentConfigVersionId: (order as any).paymentConfigVersionId || null,
            paymentInstructionSnapshot:
              ((order as any).paymentInstructionSnapshot as PaymentInstructionSnapshot | null) || null,
            isTestOrder: Boolean((order as any).isTestOrder),
            items: order.items.map((i: any) => ({
              id: i.id,
              variantId: i.variantId,
              title: i.title,
              sku: i.sku,
              quantity: i.quantity,
              unitPricePaise: i.unitPricePaise,
              totalPaise: i.totalPaise,
              productSlug: i.variant?.product?.slug || null,
            })),
            payment: payment
              ? {
                  id: payment.id,
                  method: payment.method,
                  provider: payment.provider,
                  paymentReference: payment.paymentReference,
                  amountPaise: payment.amountPaise,
                  status: payment.status,
                  claimedUtr: payment.claimedUtr,
                  verifiedTransactionId: payment.verifiedTransactionId,
                  verifiedCreditKey: payment.verifiedCreditKey || null,
                  isDuplicateClaim: payment.isDuplicateClaim,
                  collisionFlag: payment.collisionFlag || null,
                  collisionResolutionStatus: payment.collisionResolutionStatus || null,
                  collisionResolvedByUserId: payment.collisionResolvedByUserId || null,
                  collisionResolvedAt: payment.collisionResolvedAt || null,
                  collisionResolutionReason: payment.collisionResolutionReason || null,
                  verifiedAt: payment.verifiedAt,
                  verifiedByUserId: payment.verifiedByUserId,
                  verificationNotes: payment.verificationNotes,
                  courierAwb: payment.courierAwb,
                  claimSubmittedAt: payment.claimSubmittedAt || null,
                  gatewayRefundId:
                    order.paymentState === 'refunded' && latestRefund?.status === 'PROCESSED'
                      ? latestRefund.gatewayRefundId || null
                      : null,
                }
              : undefined,
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
          };
        }
      } catch (err: unknown) {
        console.error('[OrderService:getOrder] Database query failed:', err instanceof Error ? err.message : String(err));
        if (process.env.NODE_ENV === 'production') {
          throw err;
        }
      }
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error('Database service is unavailable.');
    }

    const byNumber = memoryOrders.get(orderNumber);
    if (byNumber) {
      return byNumber;
    }
    for (const ord of memoryOrders.values()) {
      if (ord.id === orderNumber || ord.orderNumber === orderNumber) {
        return ord;
      }
    }
    return null;
  }

  /**
   * Retrieves an order for Studio Admin routes by public orderNumber, legacyOrderNumber, or UUID id.
   * Never exposed to public customer routes.
   */
  static async getAdminOrder(idOrOrderNumber: string): Promise<OrderDto | null> {
    if (isDatabaseAvailable()) {
      const match = await prisma.order.findFirst({
        where: {
          OR: [
            { orderNumber: idOrOrderNumber },
            { legacyOrderNumber: idOrOrderNumber },
            { id: idOrOrderNumber },
          ],
        },
        select: { orderNumber: true },
      });
      if (match) {
        return this.getOrder(match.orderNumber);
      }
    }
    return this.getOrder(idOrOrderNumber);
  }

  /**
   * Customer submits a 12-digit UPI Bank UTR reference for a pending order.
   */
  static async submitCustomerUtr(orderNumber: string, rawUtr: string): Promise<OrderDto> {
    const order = await this.getOrder(orderNumber);
    if (!order) {
      throw new NotFoundError(`Order ${orderNumber} not found.`);
    }

    const currentPaymentState =
      order.paymentState ||
      derivePaymentLifecycleState({
        orderStatus: order.status,
        paymentStatus: order.payment?.status,
        paymentMethod: order.paymentMethod,
      });

    // Guard: Allow late UTR review on expired orders, but block orders manually cancelled/failed/fulfilled
    if (order.status === 'CANCELLED' && currentPaymentState !== 'expired') {
      throw new ValidationError(`Cannot submit UPI reference: Order ${orderNumber} has been cancelled.`);
    }

    if (order.status === 'PAYMENT_CONFIRMED' || order.status === 'SHIPPED' || order.status === 'DELIVERED') {
      throw new ValidationError('Cannot submit UPI reference: Payment for this order is already confirmed.');
    }

    if (order.payment?.status === 'VERIFIED') {
      throw new ValidationError('Payment for this order has already been verified.');
    }

    const normUtr = normalizeUtrReference(rawUtr);
    const verificationResult = PaymentService.submitUpiTransactionReference({
      orderNumber,
      claimedUtr: normUtr,
    });

    assertPaymentLifecycleTransition(currentPaymentState, 'under_review');

    const verificationWindowHours = Math.min(24, CONFIG.payment.verificationWindowHours || 24);
    const now = new Date();
    const verificationExpiresAt = new Date(now.getTime() + verificationWindowHours * 60 * 60 * 1000);

    let isDuplicateClaim = verificationResult.isDuplicateClaim;
    let isLatePayment = false;
    let collisionFlag: string | null = null;
    const settings = await SettingsService.getSettings();

    if (isDatabaseAvailable()) {
      const creditKey = buildVerifiedCreditKey(normUtr);
      await prisma.$transaction(async (tx) => {
        // Unified per-order lifecycle advisory lock: serializes UTR submission against concurrent cancellation or verification
        await tx.$executeRawUnsafe(
          'SELECT pg_advisory_xact_lock(hashtext($1))',
          'order_payment_lifecycle_' + order.id
        );

        const freshOrder = await tx.order.findUnique({
          where: { id: order.id },
          include: { payments: true },
        });
        if (!freshOrder) {
          throw new NotFoundError(`Order ${orderNumber} not found.`);
        }
        const freshPaymentState = derivePaymentLifecycleState({
          orderStatus: freshOrder.status,
          paymentStatus: freshOrder.payments[0]?.status,
          paymentMethod: freshOrder.paymentMethod,
          explicitPaymentState: freshOrder.paymentState,
        });
        if (freshOrder.status === 'CANCELLED' && freshPaymentState !== 'expired') {
          throw new ValidationError(`Cannot submit UPI reference: Order ${orderNumber} has been cancelled.`);
        }
        if (
          ['PAYMENT_CONFIRMED', 'PROCESSING', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(freshOrder.status) ||
          freshOrder.payments.some((p) => p.status === 'VERIFIED')
        ) {
          throw new ValidationError('Cannot submit UPI reference: Payment for this order is already confirmed.');
        }

        // Cross-order RRN lock: serializes concurrent colliding RRN submissions cleanly across processes
        await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', 'utr_claim_' + normUtr);

        // C6 Evidence Preservation: Detect cross-order collisions WITHOUT rejecting/discarding second customer's submission
        const collidingPayments = await tx.payment.findMany({
          where: {
            orderId: { not: order.id },
            OR: [
              { verifiedTransactionId: normUtr },
              { verifiedCreditKey: creditKey },
              { claimedUtr: normUtr },
            ],
          },
          include: {
            order: {
              select: {
                id: true,
                orderNumber: true,
                totalPaise: true,
                paymentState: true,
                paymentConfigVersionId: true,
              },
            },
          },
        });

        const hasCollision = collidingPayments.length > 0;
        isDuplicateClaim = hasCollision;
        collisionFlag = hasCollision ? 'DUPLICATE_RRN_COLLISION' : null;

        const activeReservations = await tx.inventoryReservation.findMany({
          where: { orderId: order.id },
        });
        const pendingRes = activeReservations.filter((r) => r.status === 'PENDING' && r.expiresAt > now);
        isLatePayment =
          freshPaymentState === 'expired' ||
          pendingRes.length === 0 ||
          activeReservations.some((r) => r.status === 'EXPIRED' || (r.status === 'PENDING' && r.expiresAt <= now));

        await tx.payment.updateMany({
          where: { orderId: order.id },
          data: {
            claimedUtr: normUtr,
            claimSubmittedAt: now,
            isDuplicateClaim: hasCollision,
            collisionFlag: hasCollision ? 'DUPLICATE_RRN_COLLISION' : null,
            collisionResolutionStatus: hasCollision ? 'UNRESOLVED' : null,
            status: 'AWAITING_VERIFICATION',
            ...(isLatePayment
              ? {
                  verificationNotes: `LATE_UTR_REVIEW: Submitted after ${settings.paymentWindowMinutes}-minute checkout timeout; awaiting manual admin verification.`,
                }
              : hasCollision
              ? {
                  verificationNotes:
                    'DUPLICATE_RRN_COLLISION: Reference matches another order submission; preserved for manual reconciliation.',
                }
              : {}),
          },
        });

        if (hasCollision) {
          for (const cp of collidingPayments) {
            await tx.payment.update({
              where: { id: cp.id },
              data: {
                collisionFlag: 'DUPLICATE_RRN_COLLISION',
                ...(cp.collisionResolutionStatus ? {} : { collisionResolutionStatus: 'UNRESOLVED' }),
              },
            });
          }
        }

        if (pendingRes.length > 0) {
          // Pause active checkout hold timer & extend reservation hold capped at 24 hours; never recreate expired holds
          await tx.inventoryReservation.updateMany({
            where: { orderId: order.id, status: 'PENDING' },
            data: { expiresAt: verificationExpiresAt },
          });
        }

        await tx.order.update({
          where: { id: order.id },
          data: {
            status: 'AWAITING_PAYMENT_VERIFICATION',
            paymentState: 'under_review',
            timerPausedAt: now,
            verificationDeadlineAt: verificationExpiresAt,
          },
        });

        await tx.auditLog.create({
          data: {
            userId: order.userId || null,
            action: hasCollision
              ? 'DUPLICATE_RRN_COLLISION_DETECTED'
              : isLatePayment
              ? 'LATE_PAYMENT_UNDER_REVIEW'
              : 'UTR_SUBMITTED',
            entity: 'Order',
            entityId: order.id,
            newValues: {
              orderNumber: order.orderNumber,
              claimedUtrMasked: `••••${normUtr.slice(-4)}`,
              claimedUtrHash: crypto.createHash('sha256').update(normUtr).digest('hex').slice(0, 12),
              isLatePayment,
              isDuplicateClaim: hasCollision,
              collisionFlag,
              affectedOrderNumbers: hasCollision
                ? Array.from(new Set([order.orderNumber, ...collidingPayments.map((c) => c.order.orderNumber)]))
                : [order.orderNumber],
              submittedAt: now.toISOString(),
            },
          },
        });

        const { NotificationService: OutboxNotif } = await import('./notification-service');
        await OutboxNotif.enqueueOutboxInTx(tx, 'PAYMENT_UTR_SUBMITTED', order, {
          idempotencySuffix: normUtr.slice(-4),
        });
      });
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error('Database service is unavailable.');
    }

    if (order.payment) {
      order.payment.claimedUtr = normUtr;
      order.payment.claimSubmittedAt = now;
      order.payment.isDuplicateClaim = isDuplicateClaim;
      order.payment.collisionFlag = collisionFlag;
      order.payment.collisionResolutionStatus = isDuplicateClaim ? 'UNRESOLVED' : null;
      order.payment.status = 'AWAITING_VERIFICATION';
    }
    order.status = 'AWAITING_PAYMENT_VERIFICATION';
    order.paymentState = 'under_review';
    order.timerPausedAt = now;
    order.verificationDeadlineAt = verificationExpiresAt;
    order.updatedAt = now;

    memoryOrders.set(order.orderNumber, order);

    try {
      const { NotificationService } = await import('./notification-service');
      NotificationService.scheduleImmediateOutboxFlush(order.orderNumber);
    } catch (_notifErr) {
      // Non-blocking notification flush
    }

    // Non-blocking zero-PII urgent owner alert (NEVER includes customer name, phone, address, or raw UTR)
    try {
      const { OwnerAlertsService } = await import('./owner-alerts-service');
      const alertEvent = isDuplicateClaim
        ? 'DUPLICATE_RRN_COLLISION'
        : isLatePayment
        ? 'LATE_PAYMENT_UTR'
        : 'UTR_SUBMITTED';
      const exceptionFlag = isDuplicateClaim
        ? 'DUPLICATE_RRN_COLLISION'
        : isLatePayment
        ? 'Late (Post-Hold)'
        : null;
      await OwnerAlertsService.sendOwnerAlert({
        event: alertEvent,
        eventKey: `OWNER:${alertEvent}:${order.id}:${order.payment?.id || 'pay'}:${normUtr.slice(-4)}`,
        subject: isDuplicateClaim
          ? 'Duplicate UTR Flagged'
          : isLatePayment
          ? 'Late UTR Submitted'
          : 'UTR Submitted',
        message: isDuplicateClaim
          ? 'Verify against bank statement before approving. Matching reference exists on another order.'
          : isLatePayment
          ? 'Submitted after hold expired. Review stock and bank credit manually.'
          : 'Customer submitted a payment reference. Verify bank credit manually.',
        severity: 'CRITICAL',
        orderId: order.id,
        orderNumber: order.orderNumber,
        amountPaise: order.totalPaise,
        city: order.shippingAddress?.city || null,
        state: order.shippingAddress?.stateName || null,
        exceptionFlag,
        linkUrl: '/admin/payments',
        metadata: { isTestOrder: Boolean(order.isTestOrder) },
      });
    } catch {
      // Non-blocking owner alert
    }

    return order;
  }

  /**
   * Store Owner / Manager verifies payment against authoritative bank credit records.
   * Fail-closed: Requires database availability; executes atomic interactive transaction;
   * records durable audit log; maps duplicate transactions to ConflictError (HTTP 409);
   * prevents premature in-memory state mutation.
   */
  static async verifyPayment(
    orderNumber: string,
    input: {
      verifiedTransactionId: string;
      verifiedByUserId: string;
      amountPaise: number;
      notes?: string;
      lateResolution?: 'REFUND' | 'BACKORDER';
      viaAdminApproval?: boolean;
    }
  ): Promise<OrderDto> {
    const order = await this.getOrder(orderNumber);
    if (!order) {
      throw new NotFoundError(`Order ${orderNumber} not found.`);
    }

    // Fail closed: financial verification requires authoritative database connection
    if (!isDatabaseAvailable()) {
      throw new Error('DATABASE_UNAVAILABLE: Financial payment verification requires an active database connection.');
    }

    const currentPaymentState =
      order.paymentState ||
      derivePaymentLifecycleState({
        orderStatus: order.status,
        paymentStatus: order.payment?.status,
        paymentMethod: order.paymentMethod,
      });

    // Guard: Prevent verifying manually cancelled/rejected orders (unless late-payment expired/paid_late)
    if (order.status === 'CANCELLED' && currentPaymentState !== 'expired' && currentPaymentState !== 'paid_late') {
      throw new ValidationError(`Cannot verify payment: Order ${orderNumber} is cancelled.`);
    }

    const isLateState = currentPaymentState === 'expired' || currentPaymentState === 'paid_late';
    if (currentPaymentState === 'expired') {
      assertPaymentLifecycleTransition('expired', 'paid_late');
      assertPaymentLifecycleTransition('paid_late', 'paid', {
        viaAdminApproval: Boolean(input.viaAdminApproval),
      });
    } else {
      assertPaymentLifecycleTransition(currentPaymentState, 'paid', {
        viaAdminApproval: Boolean(input.viaAdminApproval),
      });
    }

    // Guard: Amount verification integrity
    if (input.amountPaise !== order.totalPaise) {
      throw new ValidationError(
        `Verified amount (${input.amountPaise} paise) does not match order total amount (${order.totalPaise} paise).`
      );
    }

    const normVerifiedId = input.verifiedTransactionId.trim().toUpperCase();
    const result = PaymentService.validateUpiVerification({
      orderNumber: order.orderNumber,
      verifiedTransactionId: normVerifiedId,
      verifiedByUserId: input.verifiedByUserId,
      amountPaise: input.amountPaise,
      verificationNotes: input.notes,
    });

    // Enforce transition to PAYMENT_CONFIRMED
    let nextStatus: OrderStatus = 'PAYMENT_CONFIRMED';
    if (order.status !== 'CANCELLED') {
      const orderTransition = OrderStateMachine.transition(order.status, 'PAYMENT_CONFIRMED', {
        performedByUserId: input.verifiedByUserId,
        reason: input.notes || 'Manual bank ledger verification',
      });

      if (orderTransition.isFailure) {
        throw new ValidationError(orderTransition.error.message);
      }
      nextStatus = orderTransition.value.to;
    }

    const decisionTimestamp = new Date();
    let finalPaymentState: PaymentLifecycleState = 'paid';
    let finalOrderStatus: OrderStatus = nextStatus;
    const creditKey = buildVerifiedCreditKey(normVerifiedId);

    // Atomic interactive database transaction
    try {
      await prisma.$transaction(async (tx) => {
        // Acquire per-order and per-verified-bank-credit locks deterministically
        await tx.$executeRawUnsafe(
          'SELECT pg_advisory_xact_lock(hashtext($1))',
          'order_payment_lifecycle_' + order.id
        );
        await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', 'utr_verify_' + normVerifiedId);

        // Strict single bank-credit allocation check: one verified bank credit can NEVER approve two orders
        const existingAllocation = await tx.payment.findFirst({
          where: {
            orderId: { not: order.id },
            OR: [
              { verifiedTransactionId: normVerifiedId },
              { verifiedCreditKey: creditKey },
            ],
          },
          include: { order: { select: { orderNumber: true } } },
        });
        if (existingAllocation) {
          throw new ConflictError(
            `Bank transaction reference "${normVerifiedId}" has already been verified and credited to order ${existingAllocation.order.orderNumber}.`
          );
        }

        // Find the specific pending/under_review payment record eligible for verification
        const existingPayment = await tx.payment.findFirst({
          where: {
            orderId: order.id,
            status: { in: ['INITIATED', 'AWAITING_VERIFICATION', 'FAILED'] },
          },
        });

        if (!existingPayment) {
          throw new NotFoundError(
            `No pending payment record found for order ${order.orderNumber} eligible for verification.`
          );
        }

        const linkedReservations = await tx.inventoryReservation.findMany({
          where: { orderId: order.id },
        });

        const hasActivePending =
          !isLateState &&
          linkedReservations.length > 0 &&
          linkedReservations.every(
            (r) =>
              r.status === 'CONFIRMED' ||
              (r.status === 'PENDING' && (r.expiresAt >= decisionTimestamp || Boolean(order.timerPausedAt)))
          );

        const sortedOrderItems = [...order.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
        let resolvedAction = 'PAYMENT_VERIFIED';

        if (hasActivePending) {
          await tx.inventoryReservation.updateMany({
            where: { orderId: order.id, status: 'PENDING' },
            data: { status: 'CONFIRMED' },
          });

          for (const item of sortedOrderItems) {
            await tx.inventoryItem.updateMany({
              where: { variantId: item.variantId },
              data: {
                reservedQty: { decrement: item.quantity },
                allocatedSoldQty: { increment: item.quantity },
              },
            });
          }
        } else {
          // Late / expired / released reservation: always re-check live stock
          const shortages: string[] = [];
          const invMap = new Map<string, number>();
          for (const item of sortedOrderItems) {
            const inv = await tx.inventoryItem.findUnique({ where: { variantId: item.variantId } });
            const available = inv?.availableQty ?? 0;
            invMap.set(item.variantId, available);
            if (available < item.quantity) {
              shortages.push(`${item.title} (need ${item.quantity}, available ${available})`);
            }
          }

          if (shortages.length > 0 && !input.lateResolution) {
            throw new ConflictError(
              `STOCK_EXHAUSTED: Insufficient stock for late approval on order ${order.orderNumber} (${shortages.join('; ')}). Admin must choose "refund" or "backorder".`
            );
          }

          if (shortages.length > 0 && input.lateResolution === 'REFUND') {
            finalPaymentState = 'refund_pending';
            finalOrderStatus = 'CANCELLED';
            resolvedAction = 'PAYMENT_VERIFIED_REFUND_INITIATED';

            await tx.inventoryReservation.updateMany({
              where: { orderId: order.id, status: { in: ['PENDING', 'EXPIRED'] } },
              data: { status: 'RELEASED' },
            });

            await tx.refund.create({
              data: {
                orderId: order.id,
                paymentId: existingPayment.id,
                amountPaise: order.totalPaise,
                status: 'PENDING',
                reason: `Late payment verified after stock exhaustion (${shortages.join('; ')})`,
                idempotencyKey: `late_stock_refund_${order.id}_${existingPayment.id}`,
              },
            });
          } else if (shortages.length > 0 && input.lateResolution === 'BACKORDER') {
            resolvedAction = 'PAYMENT_VERIFIED_BACKORDER';
            for (const item of sortedOrderItems) {
              const available = invMap.get(item.variantId) ?? 0;
              const take = Math.min(available, item.quantity);
              if (take > 0) {
                await tx.inventoryItem.update({
                  where: { variantId: item.variantId },
                  data: {
                    availableQty: { decrement: take },
                    allocatedSoldQty: { increment: take },
                  },
                });
              }
            }
            await tx.inventoryReservation.updateMany({
              where: { orderId: order.id, status: { in: ['PENDING', 'EXPIRED'] } },
              data: { status: 'CONFIRMED' },
            });
          } else {
            for (const item of sortedOrderItems) {
              await tx.inventoryItem.update({
                where: { variantId: item.variantId },
                data: {
                  availableQty: { decrement: item.quantity },
                  allocatedSoldQty: { increment: item.quantity },
                },
              });
            }
            await tx.inventoryReservation.updateMany({
              where: { orderId: order.id, status: { in: ['PENDING', 'EXPIRED'] } },
              data: { status: 'CONFIRMED' },
            });
          }
        }

        await tx.order.update({
          where: { orderNumber },
          data: {
            status: finalOrderStatus,
            paymentState: finalPaymentState,
            timerPausedAt: null,
            verificationDeadlineAt: null,
          },
        });

        await tx.payment.update({
          where: { id: existingPayment.id },
          data: {
            status: 'VERIFIED',
            verifiedTransactionId: normVerifiedId,
            verifiedCreditKey: creditKey,
            verifiedAt: result.verifiedAt,
            verifiedByUserId: result.verifiedByUserId,
            ...(existingPayment.collisionFlag === 'DUPLICATE_RRN_COLLISION'
              ? {
                  collisionResolutionStatus:
                    existingPayment.claimedUtr && existingPayment.claimedUtr !== normVerifiedId
                      ? 'RESOLVED_DIFFERENT_CREDIT'
                      : 'ALLOCATED_PRIMARY_ORDER',
                  collisionResolvedByUserId: input.verifiedByUserId,
                  collisionResolvedAt: decisionTimestamp,
                  collisionResolutionReason:
                    input.notes || 'Allocated verified bank credit after manual review',
                }
              : {}),
            verificationNotes:
              input.lateResolution === 'BACKORDER'
                ? `[BACKORDER] ${input.notes || 'Approved as backorder after stock check'}`
                : input.lateResolution === 'REFUND'
                ? `[LATE_STOCK_REFUND] ${input.notes || 'Stock exhausted; refund initiated'}`
                : input.notes || null,
          },
        });

        // Safe check for valid user foreign key in audit log
        let auditUserId: string | null = null;
        if (input.verifiedByUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.verifiedByUserId)) {
          const userRec = await tx.user.findUnique({
            where: { id: input.verifiedByUserId },
            select: { id: true },
          });
          if (userRec) {
            auditUserId = userRec.id;
          }
        }

        // Durable audit log persisted within transaction boundary
        await tx.auditLog.create({
          data: {
            userId: auditUserId,
            action: resolvedAction,
            entity: 'Payment',
            entityId: existingPayment.id,
            oldValues: { status: existingPayment.status, paymentState: currentPaymentState },
            newValues: {
              decision: 'APPROVE',
              status: 'VERIFIED',
              paymentState: finalPaymentState,
              enteredReference: normVerifiedId,
              enteredUtr: existingPayment.claimedUtr || null,
              verifiedTransactionId: normVerifiedId,
              verifiedBy: input.verifiedByUserId,
              decidedAt: decisionTimestamp.toISOString(),
              notes: input.notes || null,
              lateResolution: input.lateResolution || null,
              orderNumber,
            },
          },
        });

        if (finalPaymentState === 'paid') {
          const { NotificationService: OutboxNotif } = await import('./notification-service');
          await OutboxNotif.enqueueOutboxInTx(tx, 'PAYMENT_VERIFIED_CONFIRMED', order);
          if (finalOrderStatus === 'SHIPPED' || finalOrderStatus === 'OUT_FOR_DELIVERY' || order.payment?.courierAwb) {
            await OutboxNotif.enqueueOutboxInTx(tx, 'ORDER_DISPATCHED', order);
          }
        }
      });
    } catch (error: any) {
      // Map Prisma unique constraint violation (duplicate verifiedTransactionId) to ConflictError
      if (error?.code === 'P2002') {
        try {
          await prisma.auditLog.create({
            data: {
              userId: null,
              action: 'PAYMENT_VERIFICATION_REJECTED',
              entity: 'Order',
              entityId: order.id,
              newValues: {
                attemptedTransactionId: normVerifiedId,
                verifiedBy: input.verifiedByUserId,
                reason: 'DUPLICATE_TRANSACTION_ID',
                errorCode: 'P2002',
              },
            },
          });
        } catch (_logErr) {}

        throw new ConflictError(
          `Bank transaction reference "${normVerifiedId}" has already been verified and credited to another order.`
        );
      }
      // Re-throw all other database errors; execution halts before in-memory mutation
      throw error;
    }

    // In-memory state updated ONLY AFTER database transaction commits
    PaymentService.recordVerifiedUpi(order.orderNumber, normVerifiedId, input.verifiedByUserId);
    order.status = finalOrderStatus;
    order.paymentState = finalPaymentState;
    order.timerPausedAt = null;
    order.verificationDeadlineAt = null;
    if (order.payment) {
      order.payment.status = 'VERIFIED';
      order.payment.verifiedTransactionId = normVerifiedId;
      order.payment.verifiedAt = result.verifiedAt;
      order.payment.verifiedByUserId = result.verifiedByUserId;
      order.payment.verificationNotes = input.notes || null;
    }
    order.updatedAt = new Date();

    memoryOrders.set(order.orderNumber, order);

    try {
      if (finalPaymentState === 'paid') {
        const { OrderDocumentService } = await import('./order-document-service');
        await OrderDocumentService.issueOrderDocumentIfEligible(order.orderNumber, {
          issuedByUserId: input.verifiedByUserId,
        });
      }
    } catch (_docErr) {}

    try {
      if (finalPaymentState === 'paid') {
        const { NotificationService } = await import('./notification-service');
        NotificationService.scheduleImmediateOutboxFlush(order.orderNumber);
      }
      // Note: Cashback & referral rewards are intentionally deferred until DELIVERED + returnWindowDays.
    } catch (_notifErr) {}

    return order;
  }

  /**
   * Store Owner / Manager rejects an unverified or invalid payment reference.
   * Atomically cancels the order, sets payment status to REJECTED (unlocking UTR),
   * releases reserved stock back to availableQty, and records an audit log.
   */
  static async rejectPayment(
    orderNumber: string,
    input: {
      reason: string;
      rejectedByUserId: string;
      notes?: string;
      eventType?: 'PAYMENT_REJECTED' | 'ORDER_CANCELLED';
    }
  ): Promise<OrderDto> {
    const cleanReason = (input.reason || '').trim();
    if (!cleanReason) {
      throw new ValidationError('Rejection reason is required.');
    }

    const order = await this.getOrder(orderNumber);
    if (!order) {
      throw new NotFoundError(`Order ${orderNumber} not found.`);
    }

    if (!isDatabaseAvailable()) {
      throw new Error('DATABASE_UNAVAILABLE: Payment rejection requires an active database connection.');
    }

    if (['SHIPPED', 'DELIVERED', 'CLOSED'].includes(order.status)) {
      throw new ConflictError(`Cannot reject payment: Order ${orderNumber} is already in state ${order.status}.`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        'order_payment_lifecycle_' + order.id
      );
      // 1. Update Order Status to CANCELLED & paymentState to failed
      await tx.order.update({
        where: { orderNumber },
        data: {
          status: 'CANCELLED',
          paymentState: 'failed',
          timerPausedAt: null,
          verificationDeadlineAt: null,
        },
      });

      // 2. Update Payment Status to REJECTED
      await tx.payment.updateMany({
        where: { orderId: order.id },
        data: {
          status: 'REJECTED',
          verificationNotes: input.reason || 'Admin rejected payment reference',
          ...(order.payment?.collisionFlag === 'DUPLICATE_RRN_COLLISION'
            ? {
                collisionResolutionStatus: 'REJECTED_DUPLICATE_CLAIM',
                collisionResolvedByUserId: input.rejectedByUserId,
                collisionResolvedAt: new Date(),
                collisionResolutionReason: cleanReason,
              }
            : {}),
        },
      });

      // 3. Release linked inventory reservations back to available_qty
      const linkedReservations = await tx.inventoryReservation.findMany({
        where: { orderId: order.id, status: 'PENDING' },
      });

      for (const res of linkedReservations) {
        const resItems = await tx.inventoryReservationItem.findMany({
          where: { reservationId: res.id },
        });
        for (const item of resItems) {
          await tx.inventoryItem.update({
            where: { variantId: item.variantId },
            data: {
              availableQty: { increment: item.quantity },
              reservedQty: { decrement: item.quantity },
            },
          });
        }
      }

      await tx.inventoryReservation.updateMany({
        where: { orderId: order.id, status: 'PENDING' },
        data: { status: 'RELEASED' },
      });

      await PromotionService.releaseRedemptionsForOrder(
        order.id,
        `PAYMENT_REJECTED: ${cleanReason}`,
        tx
      );

      // Safe check for valid user foreign key in audit log
      let auditUserId: string | null = null;
      if (input.rejectedByUserId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.rejectedByUserId)) {
        const userRec = await tx.user.findUnique({
          where: { id: input.rejectedByUserId },
          select: { id: true },
        });
        if (userRec) {
          auditUserId = userRec.id;
        }
      }

      // 4. Audit Log
      await tx.auditLog.create({
        data: {
          userId: auditUserId,
          action: 'PAYMENT_REJECTED',
          entity: 'Order',
          entityId: order.id,
          newValues: {
            decision: 'REJECT',
            status: 'CANCELLED',
            paymentState: 'failed',
            paymentStatus: 'REJECTED',
            enteredReference: order.payment?.claimedUtr || null,
            enteredUtr: order.payment?.claimedUtr || null,
            rejectedBy: input.rejectedByUserId,
            decidedAt: new Date().toISOString(),
            reason: cleanReason,
            notes: input.notes || cleanReason,
            orderNumber,
          },
        },
      });

      const { NotificationService: OutboxNotif } = await import('./notification-service');
      const txTargetEvent =
        input.eventType || (order.payment?.claimedUtr ? 'PAYMENT_REJECTED' : 'ORDER_CANCELLED');
      await OutboxNotif.enqueueOutboxInTx(tx, txTargetEvent, order);
    });

    if (order.payment?.claimedUtr) {
      PaymentService.releaseUtrClaim(order.payment.claimedUtr);
    }

    try {
      const { WalletService } = await import('./wallet-service');
      await WalletService.reverseOrderRewards(orderNumber, 'PAYMENT_REJECTED');
    } catch {}

    order.status = 'CANCELLED';
    order.paymentState = 'failed';
    order.timerPausedAt = null;
    order.verificationDeadlineAt = null;
    if (order.payment) {
      order.payment.status = 'REJECTED';
    }
    order.updatedAt = new Date();
    memoryOrders.set(order.orderNumber, order);

    try {
      const { OrderDocumentService } = await import('./order-document-service');
      await OrderDocumentService.issueCreditNoteForOrder(order.orderNumber, {
        reason: cleanReason,
        reasonKey: 'CANCELLED',
        issuedByUserId: input.rejectedByUserId,
      });
    } catch (_docErr) {}

    try {
      const { NotificationService } = await import('./notification-service');
      NotificationService.scheduleImmediateOutboxFlush(order.orderNumber);
    } catch (_notifErr) {
      // Non-blocking notification flush
    }

    return order;
  }

  /**
   * Store Owner / Manager updates order status and fulfillment information.
   */
  static async updateOrderStatus(
    orderNumber: string,
    newStatus: OrderStatus,
    metadata?: {
      courierAwb?: string;
      courierName?: string;
      rtoAwb?: string;
      updatedBy?: string;
      reason?: string;
    }
  ): Promise<OrderDto> {
    const order = await this.getOrder(orderNumber);
    if (!order) {
      throw new NotFoundError(`Order ${orderNumber} not found.`);
    }

    // Enforce domain state machine transition rules if status is changing
    if (order.status !== newStatus) {
      const transition = OrderStateMachine.transition(order.status, newStatus, {
        performedByUserId: metadata?.updatedBy || 'admin',
        reason: metadata?.reason,
      });

      if (transition.isFailure) {
        throw new ValidationError(transition.error.message);
      }

      order.status = transition.value.to;
    }
    if (metadata?.courierAwb) {
      order.courierAwb = metadata.courierAwb;
      order.trackingUrl = `https://www.bluedart.com/tracking?awb=${metadata.courierAwb}`;
      if (order.payment) {
        order.payment.courierAwb = metadata.courierAwb;
      }
    }
    if (metadata?.courierName) {
      order.courierName = metadata.courierName;
    }
    if (metadata?.rtoAwb) {
      order.rtoAwb = metadata.rtoAwb;
    }
    order.updatedAt = new Date();

    // If order was cancelled, release stock and coupon redemptions safely
    if (newStatus === 'CANCELLED') {
      try {
        await InventoryReservationService.cancelPreDispatchOrder(
          order.orderNumber,
          order.status,
          undefined,
          metadata?.reason || 'Order cancelled'
        );
      } catch (_e) {}
      try {
        await PromotionService.releaseRedemptionsForOrder(
          order.id,
          metadata?.reason || 'ORDER_CANCELLED'
        );
      } catch (_e) {}
      try {
        const { WalletService } = await import('./wallet-service');
        await WalletService.reverseOrderRewards(
          order.orderNumber,
          metadata?.reason || 'ORDER_CANCELLED'
        );
      } catch (_e) {}
    }

    const nextLifecycleState = mapOrderStatusToLifecycleState(order.status, order.paymentState);
    order.paymentState = nextLifecycleState;

    if (isDatabaseAvailable()) {
      try {
        await prisma.$transaction(async (tx) => {
          await tx.order.update({
            where: { orderNumber },
            data: {
              status: newStatus,
              paymentState: nextLifecycleState,
              rtoAwb: metadata?.rtoAwb || undefined,
            },
          });

          if (metadata?.courierAwb) {
            await tx.payment.updateMany({
              where: { orderId: order.id },
              data: { courierAwb: metadata.courierAwb },
            });
          }

          if (newStatus === 'DELIVERED') {
            await tx.auditLog.create({
              data: {
                userId: null,
                action: 'ORDER_DELIVERED',
                entity: 'Order',
                entityId: order.id,
                newValues: {
                  orderNumber: order.orderNumber,
                  deliveredAt: new Date().toISOString(),
                },
              },
            });
          }

          const { NotificationService: OutboxNotif } = await import('./notification-service');
          if (newStatus === 'PAYMENT_CONFIRMED') {
            await OutboxNotif.enqueueOutboxInTx(tx, 'PAYMENT_VERIFIED_CONFIRMED', order);
          } else if (newStatus === 'SHIPPED' || newStatus === 'OUT_FOR_DELIVERY' || Boolean(metadata?.courierAwb)) {
            await OutboxNotif.enqueueOutboxInTx(tx, 'ORDER_DISPATCHED', order);
          } else if (newStatus === 'DELIVERED') {
            await OutboxNotif.enqueueOutboxInTx(tx, 'ORDER_DELIVERED', order);
          } else if (newStatus === 'CANCELLED') {
            await OutboxNotif.enqueueOutboxInTx(tx, 'ORDER_CANCELLED', order);
          }
        });
      } catch (err: unknown) {
        console.error('[OrderService:updateOrderStatus] Database query failed:', err instanceof Error ? err.message : String(err));
        if (process.env.NODE_ENV === 'production') {
          throw err;
        }
      }
    } else if (process.env.NODE_ENV === 'production') {
      throw new Error('Database service is unavailable.');
    }

    memoryOrders.set(order.orderNumber, order);

    try {
      const { OrderDocumentService } = await import('./order-document-service');
      if (['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED'].includes(newStatus)) {
        await OrderDocumentService.issueOrderDocumentIfEligible(order.orderNumber, {
          issuedByUserId: metadata?.updatedBy,
          courierName: metadata?.courierName || order.courierName || null,
          courierAwb: metadata?.courierAwb || order.courierAwb || null,
        });
      } else if (newStatus === 'CANCELLED') {
        await OrderDocumentService.issueCreditNoteForOrder(order.orderNumber, {
          reason: metadata?.reason || 'Order cancelled',
          reasonKey: 'CANCELLED',
          issuedByUserId: metadata?.updatedBy,
        });
      }
    } catch (_docErr) {}

    try {
      const { NotificationService } = await import('./notification-service');
      NotificationService.scheduleImmediateOutboxFlush(order.orderNumber);
      // Note: Cashback & referral rewards are intentionally deferred until DELIVERED + returnWindowDays.
    } catch (_notifErr) {}

    return order;
  }

  /**
   * Flags or unflags an order as a synthetic/smoke test order so studio analytics exclude it by default.
   */
  static async setTestOrderFlag(
    orderNumber: string,
    isTestOrder: boolean,
    updatedBy?: string
  ): Promise<OrderDto> {
    const order = await this.getOrder(orderNumber);
    if (!order) {
      throw new NotFoundError(`Order ${orderNumber} not found.`);
    }
    order.isTestOrder = Boolean(isTestOrder);
    order.updatedAt = new Date();

    if (isDatabaseAvailable()) {
      await prisma.order.update({
        where: { orderNumber },
        data: { isTestOrder: Boolean(isTestOrder) },
      });
      await prisma.auditLog.create({
        data: {
          userId: updatedBy || null,
          action: isTestOrder ? 'ORDER_MARKED_TEST' : 'ORDER_UNMARKED_TEST',
          entity: 'Order',
          entityId: order.id,
          newValues: { orderNumber: order.orderNumber, isTestOrder: Boolean(isTestOrder) },
        },
      }).catch(() => {});
    }

    memoryOrders.set(order.orderNumber, order);
    return order;
  }

  /**
   * Lists orders for administrative oversight.
   * Authoritatively queries Prisma PostgreSQL when database is available,
   * falling back to in-memory store in offline/development mode.
   */
  static async listOrders(filters?: {
    status?: OrderStatus;
    paymentState?: string;
    paymentMethod?: string;
    search?: string;
    dateFrom?: string;
    dateTo?: string;
    excludeTestOrders?: boolean;
    limit?: number;
    page?: number;
  }): Promise<{ items: OrderDto[]; total: number }> {
    const limit = filters?.limit ?? 20;
    const page = filters?.page ?? 1;

    if (isDatabaseAvailable()) {
      try {
        const where: Record<string, unknown> = {};
        if (filters?.status) {
          where.status = filters.status;
        }
        if (filters?.paymentState) {
          const states = filters.paymentState
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          if (states.length > 1) {
            where.paymentState = { in: states };
          } else if (states.length === 1) {
            where.paymentState = states[0];
          }
        }
        if (filters?.paymentMethod) {
          where.paymentMethod = filters.paymentMethod;
        }
        if (filters?.excludeTestOrders) {
          where.isTestOrder = false;
        }
        if (filters?.dateFrom || filters?.dateTo) {
          const createdRange: Record<string, Date> = {};
          if (filters.dateFrom) {
            const dFrom = new Date(`${filters.dateFrom}T00:00:00.000+05:30`);
            if (!isNaN(dFrom.getTime())) createdRange.gte = dFrom;
          }
          if (filters.dateTo) {
            const dTo = new Date(`${filters.dateTo}T23:59:59.999+05:30`);
            if (!isNaN(dTo.getTime())) createdRange.lte = dTo;
          }
          if (Object.keys(createdRange).length > 0) {
            where.createdAt = createdRange;
          }
        }
        if (filters?.search && filters.search.trim() !== '') {
          const q = filters.search.trim();
          where.OR = [
            { orderNumber: { contains: q, mode: 'insensitive' } },
            { legacyOrderNumber: { contains: q, mode: 'insensitive' } },
            { payments: { some: { claimedUtr: { contains: q, mode: 'insensitive' } } } },
            { payments: { some: { verifiedTransactionId: { contains: q, mode: 'insensitive' } } } },
          ];
        }

        const [total, dbOrders] = await Promise.all([
          prisma.order.count({ where }),
          prisma.order.findMany({
            where,
            skip: (page - 1) * limit,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: {
              items: true,
              payments: true,
            },
          }),
        ]);

        const items: OrderDto[] = dbOrders.map((order) => {
          const payment = order.payments[0];
          return {
            id: order.id,
            orderNumber: order.orderNumber,
            userId: order.userId,
            status: order.status,
            paymentState: derivePaymentLifecycleState({
              orderStatus: order.status,
              paymentStatus: payment?.status,
              paymentMethod: order.paymentMethod,
              explicitPaymentState: order.paymentState,
            }),
            paymentMethod: order.paymentMethod as 'UPI_MERCHANT_QR' | 'COD' | 'NET_BANKING_DIRECT',
            totalPaise: order.totalPaise,
            subtotalPaise: order.subtotalPaise,
            taxPaise: order.taxPaise,
            shippingPaise: order.shippingPaise,
            discountPaise: order.discountPaise,
            couponCode: null,
            taxMode: order.taxMode,
            shippingAddress: order.shippingAddress as unknown as CustomerAddressInput,
            billingAddress: order.billingAddress as unknown as CustomerAddressInput,
            timerPausedAt: order.timerPausedAt,
            verificationDeadlineAt: order.verificationDeadlineAt,
            cancellationRequestedAt: order.cancellationRequestedAt || null,
            cancellationRequestReason: order.cancellationRequestReason || null,
            courierAwb: payment?.courierAwb || null,
            rtoAwb: order.rtoAwb || null,
            giftWrap: Boolean((order as any).giftWrap),
            giftMessage: (order as any).giftMessage || null,
            hidePriceOnPackingSlip: Boolean((order as any).hidePriceOnPackingSlip),
            companyName: (order as any).companyName || null,
            gstin: (order as any).gstin || null,
            quoteId: (order as any).quoteId || null,
            paymentConfigVersionId: (order as any).paymentConfigVersionId || null,
            paymentInstructionSnapshot:
              ((order as any).paymentInstructionSnapshot as PaymentInstructionSnapshot | null) || null,
            isTestOrder: Boolean((order as any).isTestOrder),
            items: order.items.map((i) => ({
              id: i.id,
              variantId: i.variantId,
              title: i.title,
              sku: i.sku,
              quantity: i.quantity,
              unitPricePaise: i.unitPricePaise,
              totalPaise: i.totalPaise,
            })),
            payment: payment
              ? {
                  id: payment.id,
                  method: payment.method,
                  provider: payment.provider,
                  paymentReference: payment.paymentReference,
                  amountPaise: payment.amountPaise,
                  status: payment.status,
                  claimedUtr: payment.claimedUtr,
                  verifiedTransactionId: payment.verifiedTransactionId,
                  verifiedCreditKey: payment.verifiedCreditKey || null,
                  isDuplicateClaim: payment.isDuplicateClaim,
                  collisionFlag: payment.collisionFlag || null,
                  collisionResolutionStatus: payment.collisionResolutionStatus || null,
                  collisionResolvedByUserId: payment.collisionResolvedByUserId || null,
                  collisionResolvedAt: payment.collisionResolvedAt || null,
                  collisionResolutionReason: payment.collisionResolutionReason || null,
                  verifiedAt: payment.verifiedAt,
                  verifiedByUserId: payment.verifiedByUserId,
                  verificationNotes: payment.verificationNotes,
                  courierAwb: payment.courierAwb,
                  claimSubmittedAt: payment.claimSubmittedAt || null,
                  gatewayRefundId: (payment as any).refunds?.[0]?.gatewayRefundId || null,
                }
              : undefined,
            createdAt: order.createdAt,
            updatedAt: order.updatedAt,
          };
        });

        return { items, total };
      } catch (err: unknown) {
        // SECURITY REQUIREMENT: Never swallow database errors or silently return empty array
        const safeErrorMsg = err instanceof Error ? err.message : 'Unknown database error';
        console.error('[OrderService.listOrders] PostgreSQL query execution failed:', safeErrorMsg);
        throw new Error('Database error while retrieving orders');
      }
    }

    if (process.env.NODE_ENV === 'production') {
      throw new Error('Database connection is not available in production environment');
    }

    initializeSampleOrders();
    let ordersList = Array.from(memoryOrders.values());

    if (filters?.status) {
      ordersList = ordersList.filter((o) => o.status === filters.status);
    }
    if (filters?.paymentMethod) {
      ordersList = ordersList.filter((o) => o.paymentMethod === filters.paymentMethod);
    }
    if (filters?.search) {
      const q = filters.search.toLowerCase();
      ordersList = ordersList.filter(
        (o) =>
          o.orderNumber.toLowerCase().includes(q) ||
          o.shippingAddress.name.toLowerCase().includes(q) ||
          o.shippingAddress.phone.includes(q) ||
          (o.payment?.claimedUtr && o.payment.claimedUtr.toLowerCase().includes(q))
      );
    }

    ordersList.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const total = ordersList.length;
    const paginated = ordersList.slice((page - 1) * limit, page * limit);

    return { items: paginated.map((item) => this.sanitizeOrder(item) as OrderDto), total };
  }
}
