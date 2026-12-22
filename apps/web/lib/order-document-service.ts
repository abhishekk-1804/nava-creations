import { prisma, type Prisma } from '@nava/db';
import { Money, TaxEngine, type TaxRateRule } from '@nava/domain';
import { GSTIN_REGEX } from './bulk-pricing';
import { formatIndianDateTime } from './format-utils';
import { isPaymentVerified } from './orders/state';
import { SettingsService, type StudioSettingsDto } from './settings-service';
import type {
  GiftSlipData,
  OrderDocumentLineSnapshot,
  OrderDocumentSnapshot,
} from './order-pdf-generator';

const COD_DISPATCHED_STATUSES = new Set([
  'SHIPPED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'RETURN_REQUESTED',
  'RETURNED',
  'CLOSED',
]);

export function getIndianFinancialYear(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value ?? date.getUTCFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value ?? date.getUTCMonth() + 1);
  if (month >= 4) {
    return `${year}-${String((year + 1) % 100).padStart(2, '0')}`;
  }
  return `${year - 1}-${String(year % 100).padStart(2, '0')}`;
}

export function formatTaxInvoiceNumber(financialYear: string, sequence: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(financialYear);
  const fyShort = m && m[1] && m[2] ? `${m[1].slice(2)}${m[2]}` : financialYear.replace(/[^0-9]/g, '').slice(0, 4);
  const padded = String(Math.max(1, Math.floor(sequence))).padStart(5, '0');
  // Guaranteed <= 16 characters (e.g., "NV2627/00001" = 12 chars)
  return `NV${fyShort}/${padded}`.slice(0, 16);
}

export function formatCreditNoteNumber(financialYear: string, sequence: number): string {
  const m = /^(\d{4})-(\d{2})$/.exec(financialYear);
  const fyShort = m && m[1] && m[2] ? `${m[1].slice(2)}${m[2]}` : financialYear.replace(/[^0-9]/g, '').slice(0, 4);
  const padded = String(Math.max(1, Math.floor(sequence))).padStart(5, '0');
  return `CN${fyShort}/${padded}`.slice(0, 16);
}

export function maskReceiptPaymentRef(ref?: string | null): string | null {
  if (!ref || typeof ref !== 'string') return null;
  const clean = ref.trim();
  if (!clean) return null;
  if (clean.length <= 4) return clean;
  return `••••••••${clean.slice(-4)}`;
}

export function isTaxInvoiceEligible(
  settings: Pick<StudioSettingsDto, 'gstStatus' | 'taxInvoiceCaConfirmed' | 'studioGstin'>
): boolean {
  const gstin = String(settings.studioGstin || '').trim().toUpperCase();
  return (
    settings.gstStatus === 'regular' &&
    settings.taxInvoiceCaConfirmed === true &&
    Boolean(gstin && GSTIN_REGEX.test(gstin))
  );
}

export function isOrderEligibleForOfficialReceipt(order: {
  status: string;
  paymentState?: string | null;
  paymentMethod: string;
  payment?: { status?: string | null } | null;
  payments?: Array<{ status?: string | null }>;
}): boolean {
  const latestPaymentStatus = order.payment?.status ?? order.payments?.[0]?.status ?? null;
  const isCod = order.paymentMethod === 'COD';
  if (isCod) {
    if (order.status === 'CANCELLED') return false;
    return COD_DISPATCHED_STATUSES.has(order.status) || latestPaymentStatus === 'COLLECTED';
  }
  return isPaymentVerified({
    status: order.status,
    paymentState: order.paymentState,
    paymentMethod: order.paymentMethod,
    payment: latestPaymentStatus ? { status: latestPaymentStatus } : null,
  });
}

function getPaymentMethodLabel(method: string): string {
  if (method === 'COD') return 'Cash on Delivery';
  if (method === 'NET_BANKING_DIRECT') return 'Direct Bank Transfer';
  return 'UPI';
}

function extractBangleSize(variantSize?: string | null, title?: string | null): string | null {
  if (variantSize && variantSize.trim()) {
    // Strictly preserve string representation (e.g., "2.10" MUST stay "2.10")
    return variantSize.trim();
  }
  if (title) {
    const match = /\bSize\s+(2\.(?:2|4|6|8|10|12|14))\b/i.exec(title);
    if (match?.[1]) return match[1];
  }
  return null;
}

export interface SnapshotOrderInput {
  id: string;
  orderNumber: string;
  status: string;
  paymentState?: string | null;
  paymentMethod: string;
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  taxPaise: number;
  totalPaise: number;
  shippingAddress: Record<string, unknown>;
  billingAddress?: Record<string, unknown> | null;
  companyName?: string | null;
  gstin?: string | null;
  giftWrap?: boolean;
  giftMessage?: string | null;
  hidePriceOnPackingSlip?: boolean;
  createdAt: Date;
  items: Array<{
    sku: string;
    title: string;
    quantity: number;
    unitPricePaise: number;
    totalPaise: number;
    hsnCode?: string | null;
    variant?: { size?: string | null } | null;
  }>;
  payments?: Array<{
    status: string;
    claimedUtr?: string | null;
    verifiedTransactionId?: string | null;
    verifiedAt?: Date | null;
    courierAwb?: string | null;
  }>;
}

export function buildOrderDocumentSnapshot(params: {
  order: SnapshotOrderInput;
  settings: StudioSettingsDto;
  documentNumber: string;
  financialYear: string | null;
  issuedAt?: Date;
  courierName?: string | null;
  courierAwb?: string | null;
}): OrderDocumentSnapshot {
  const { order, settings, documentNumber, financialYear } = params;
  const issuedAt = params.issuedAt ?? new Date();
  const issuedAtIso = issuedAt.toISOString();
  const issuedAtIst = `${formatIndianDateTime(issuedAt)} IST`;

  const taxInvoice = isTaxInvoiceEligible(settings);
  const taxMode: 'UNREGISTERED' | 'COMPOSITION_SCHEME' | 'REGULAR_GST_REGISTERED' = taxInvoice
    ? 'REGULAR_GST_REGISTERED'
    : settings.gstStatus === 'composition'
    ? 'COMPOSITION_SCHEME'
    : 'UNREGISTERED';

  const ship = order.shippingAddress || {};
  const bill = (order.billingAddress && Object.keys(order.billingAddress).length > 0
    ? order.billingAddress
    : ship) as Record<string, unknown>;
  const originStateCode = String(settings.originStateCode || '29').trim() || '29';
  const destinationStateCode = String(ship.stateCode || bill.stateCode || originStateCode).trim() || originStateCode;
  const isInterState = originStateCode !== destinationStateCode;

  const grossSubtotal = order.items.reduce((sum, item) => sum + Math.max(0, item.totalPaise), 0);
  const totalDiscount = Math.max(0, order.discountPaise || 0);
  const discountToAllocate = Math.min(totalDiscount, grossSubtotal);
  let remainingDiscount = discountToAllocate;

  const lineNetAndDiscounts = order.items.map((item, idx) => {
    const gross = Math.max(0, item.totalPaise);
    let lineDisc = 0;
    if (grossSubtotal > 0 && discountToAllocate > 0) {
      if (idx === order.items.length - 1) {
        lineDisc = remainingDiscount;
      } else {
        lineDisc = Math.min(gross, Math.floor((discountToAllocate * gross) / grossSubtotal));
        remainingDiscount -= lineDisc;
      }
    }
    return {
      gross,
      discount: lineDisc,
      net: Math.max(0, gross - lineDisc),
    };
  });

  const dynamicRates = new Map<string, TaxRateRule>();
  for (const item of order.items) {
    const hsn = (item.hsnCode || '7117').trim() || '7117';
    if (!dynamicRates.has(hsn)) {
      // Standard Indian GST rate for imitation/fashion jewellery (HSN 7117): 3%
      dynamicRates.set(hsn, { hsnCode: hsn, ratePercent: 3, description: 'Jewellery' });
    }
  }

  const taxEngine = new TaxEngine();
  const taxResult = taxEngine.calculateTax({
    storeTaxMode: taxMode,
    originStateCode,
    destinationStateCode,
    priceTaxInclusivity: 'INCLUSIVE',
    shippingFee: Money.fromPaise(Math.max(0, order.shippingPaise || 0)),
    dynamicRates,
    items: order.items.map((item, idx) => ({
      skuId: item.sku,
      hsnCode: (item.hsnCode || '7117').trim() || '7117',
      // Pass net post-discount line amount with qty=1 to avoid proportional rounding drift
      unitPrice: Money.fromPaise(lineNetAndDiscounts[idx]?.net ?? 0),
      quantity: 1,
    })),
  });

  const lineSnapshots: OrderDocumentLineSnapshot[] = order.items.map((item, idx) => {
    const breakdown = taxResult.itemBreakdowns[idx];
    const bangleSize = extractBangleSize(item.variant?.size ?? null, item.title);
    return {
      title: item.title,
      sku: item.sku,
      bangleSize,
      hsnCode: taxInvoice ? (item.hsnCode || '7117').trim() || '7117' : null,
      quantity: item.quantity,
      unitPricePaise: item.unitPricePaise,
      lineTotalPaise: item.totalPaise,
      discountPaise: lineNetAndDiscounts[idx]?.discount ?? 0,
      taxablePaise: breakdown ? breakdown.taxableAmount.paise : item.totalPaise,
      taxRatePercent: breakdown ? breakdown.taxRatePercent : 0,
      cgstPaise: breakdown ? breakdown.breakdown.cgst.paise : 0,
      sgstPaise: breakdown ? breakdown.breakdown.sgst.paise : 0,
      igstPaise: breakdown ? breakdown.breakdown.igst.paise : 0,
    };
  });

  const baseSum = Math.max(0, order.subtotalPaise) - Math.max(0, order.discountPaise) + Math.max(0, order.shippingPaise);
  const codFeePaise = order.paymentMethod === 'COD' && order.totalPaise > baseSum ? order.totalPaise - baseSum : 0;

  const latestPayment = order.payments?.[0];
  const rawRef = latestPayment?.verifiedTransactionId || latestPayment?.claimedUtr || null;
  const effectiveTitle = taxInvoice
    ? 'Tax Invoice'
    : (settings.receiptLegalTitle || 'Order Receipt').trim() || 'Order Receipt';
  const subtitle = taxInvoice
    ? 'GST Tax Invoice • Handcrafted Jewellery Atelier'
    : settings.gstStatus === 'composition'
    ? 'Handcrafted Atelier Order Receipt • Composition Scheme'
    : 'Handcrafted Atelier Order Receipt';
  const cleanGstin = taxInvoice ? String(settings.studioGstin || '').trim().toUpperCase() : null;

  return {
    schemaVersion: 1,
    documentType: taxInvoice ? 'TAX_INVOICE' : 'ORDER_RECEIPT',
    documentNumber,
    orderNumber: order.orderNumber,
    title: effectiveTitle,
    subtitle,
    footerNote:
      (settings.receiptFooterNote || '').trim() ||
      'Thank you for choosing handcrafted artistry from NAVA Creations Bengaluru.',
    isTaxInvoice: taxInvoice,
    isInterState,
    financialYear,
    issuedAtIso,
    issuedAtIst,
    seller: {
      studioName: settings.studioName || 'NAVA CREATIONS',
      studioAddress: settings.studioAddress || `${settings.studioCity || 'Bengaluru'}, ${settings.studioState || 'Karnataka'}, India`,
      studioCity: settings.studioCity || 'Bengaluru',
      studioState: settings.studioState || 'Karnataka',
      originStateCode,
      contactPhone: settings.whatsappDisplay || settings.supportPhone || '',
      gstStatus: settings.gstStatus,
      gstin: cleanGstin,
      taxMode,
      taxInvoiceCaConfirmed: Boolean(settings.taxInvoiceCaConfirmed),
    },
    buyer: {
      name: String(ship.name || bill.name || 'Customer'),
      phone: String(ship.phone || bill.phone || ''),
      email: ship.email ? String(ship.email) : bill.email ? String(bill.email) : null,
      addressLine1: String(ship.addressLine1 || bill.addressLine1 || ''),
      addressLine2: ship.addressLine2 ? String(ship.addressLine2) : null,
      city: String(ship.city || bill.city || ''),
      stateName: String(ship.stateName || bill.stateName || ''),
      stateCode: destinationStateCode,
      postalCode: String(ship.postalCode || bill.postalCode || ''),
      companyName: order.companyName || null,
      gstin: order.gstin || null,
    },
    items: lineSnapshots,
    totals: {
      subtotalPaise: order.subtotalPaise,
      discountPaise: order.discountPaise,
      shippingPaise: order.shippingPaise,
      codFeePaise,
      taxableSubtotalPaise: taxResult.taxableSubtotal.paise,
      cgstPaise: taxResult.overallBreakdown.cgst.paise,
      sgstPaise: taxResult.overallBreakdown.sgst.paise,
      igstPaise: taxResult.overallBreakdown.igst.paise,
      totalTaxPaise: taxResult.totalTax.paise,
      grandTotalPaise: order.totalPaise,
    },
    payment: {
      method: order.paymentMethod,
      methodLabel: getPaymentMethodLabel(order.paymentMethod),
      paymentStatus: latestPayment?.status || order.status,
      maskedPaymentRef: maskReceiptPaymentRef(rawRef),
      verifiedAtIst: latestPayment?.verifiedAt ? `${formatIndianDateTime(latestPayment.verifiedAt)} IST` : null,
    },
    fulfilment: {
      courierName: params.courierName || (latestPayment?.courierAwb ? 'BlueDart Express' : null),
      courierAwb: params.courierAwb || latestPayment?.courierAwb || null,
    },
    gifting: {
      giftWrap: Boolean(order.giftWrap),
      giftMessage: order.giftMessage || null,
      hidePriceOnPackingSlip: Boolean(order.hidePriceOnPackingSlip),
    },
    creditNote: null,
  };
}

export function buildCreditNoteSnapshot(params: {
  parentSnapshot: OrderDocumentSnapshot;
  documentNumber: string;
  financialYear: string | null;
  reason: string;
  creditAmountPaise: number;
  issuedAt?: Date;
}): OrderDocumentSnapshot {
  const issuedAt = params.issuedAt ?? new Date();
  return {
    ...params.parentSnapshot,
    documentType: 'CREDIT_NOTE',
    documentNumber: params.documentNumber,
    title: 'Credit Note',
    subtitle: `Adjustment / Cancellation against ${params.parentSnapshot.documentNumber}`,
    financialYear: params.financialYear,
    issuedAtIso: issuedAt.toISOString(),
    issuedAtIst: `${formatIndianDateTime(issuedAt)} IST`,
    creditNote: {
      originalDocumentNumber: params.parentSnapshot.documentNumber,
      originalDocumentType:
        params.parentSnapshot.documentType === 'TAX_INVOICE' ? 'TAX_INVOICE' : 'ORDER_RECEIPT',
      reason: params.reason.trim() || 'Order cancelled / refunded',
      creditAmountPaise: Math.max(0, Math.round(params.creditAmountPaise)),
    },
  };
}

export function buildGiftSlipData(
  order: SnapshotOrderInput,
  settings: Pick<StudioSettingsDto, 'studioName' | 'studioCity' | 'studioState' | 'whatsappDisplay' | 'supportPhone'>
): GiftSlipData {
  const ship = order.shippingAddress || {};
  return {
    orderNumber: order.orderNumber,
    studioName: settings.studioName || 'NAVA CREATIONS',
    studioCity: settings.studioCity || 'Bengaluru',
    studioState: settings.studioState || 'Karnataka',
    contactPhone: settings.whatsappDisplay || settings.supportPhone || '',
    recipientName: String(ship.name || 'Valued Guest'),
    recipientCity: String(ship.city || ''),
    recipientState: String(ship.stateName || ''),
    giftMessage: order.giftMessage || null,
    issuedAtIst: `${formatIndianDateTime(new Date())} IST`,
    items: order.items.map((item) => ({
      title: item.title,
      bangleSize: extractBangleSize(item.variant?.size ?? null, item.title),
      quantity: item.quantity,
    })),
  };
}

async function allocateSequentialNumber(
  tx: Prisma.TransactionClient,
  financialYear: string,
  prefix: 'NV' | 'CN'
): Promise<string> {
  const rows = await tx.$queryRaw<Array<{ last_number: number }>>`
    INSERT INTO "invoice_sequences" ("financial_year", "last_number", "updated_at")
    VALUES (${financialYear}, 1, NOW())
    ON CONFLICT ("financial_year")
    DO UPDATE SET "last_number" = "invoice_sequences"."last_number" + 1, "updated_at" = NOW()
    RETURNING "last_number"
  `;
  const seq = Number(rows[0]?.last_number ?? 1);
  return prefix === 'NV'
    ? formatTaxInvoiceNumber(financialYear, seq)
    : formatCreditNoteNumber(financialYear, seq);
}

export class OrderDocumentService {
  static async getIssuedDocumentForOrder(orderIdOrNumber: string) {
    return prisma.orderDocument.findFirst({
      where: {
        OR: [{ orderId: orderIdOrNumber }, { orderNumber: orderIdOrNumber }],
        documentType: { in: ['ORDER_RECEIPT', 'TAX_INVOICE'] },
      },
      orderBy: { issuedAt: 'asc' },
    });
  }

  static async listDocumentsForOrder(orderIdOrNumber: string) {
    return prisma.orderDocument.findMany({
      where: {
        OR: [{ orderId: orderIdOrNumber }, { orderNumber: orderIdOrNumber }],
      },
      orderBy: { issuedAt: 'asc' },
    });
  }

  /**
   * Idempotently issues an immutable ORDER_RECEIPT or TAX_INVOICE snapshot for an eligible order.
   * NEVER mutates or overwrites an already-issued document row.
   */
  static async issueOrderDocumentIfEligible(
    orderIdOrNumber: string,
    opts?: {
      issuedByUserId?: string | null;
      courierName?: string | null;
      courierAwb?: string | null;
    }
  ) {
    const order = await prisma.order.findFirst({
      where: { OR: [{ id: orderIdOrNumber }, { orderNumber: orderIdOrNumber }] },
      include: {
        items: {
          include: {
            variant: { select: { size: true } },
          },
        },
        payments: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
    if (!order) return null;

    if (!isOrderEligibleForOfficialReceipt(order)) {
      return null;
    }

    const idempotencyKey = `ISSUED:${order.id}`;
    const existing = await prisma.orderDocument.findUnique({ where: { idempotencyKey } });
    if (existing) {
      return existing;
    }

    const settings = await SettingsService.getSettings();
    const taxInvoice = isTaxInvoiceEligible(settings);
    const now = new Date();
    const financialYear = taxInvoice ? getIndianFinancialYear(now) : null;

    try {
      return await prisma.$transaction(async (tx) => {
        const recheck = await tx.orderDocument.findUnique({ where: { idempotencyKey } });
        if (recheck) return recheck;

        const documentNumber =
          taxInvoice && financialYear
            ? await allocateSequentialNumber(tx, financialYear, 'NV')
            : `RCPT-${order.orderNumber}`;

        const snapshot = buildOrderDocumentSnapshot({
          order: {
            ...order,
            shippingAddress: (order.shippingAddress || {}) as Record<string, unknown>,
            billingAddress: (order.billingAddress || {}) as Record<string, unknown>,
          },
          settings,
          documentNumber,
          financialYear,
          issuedAt: now,
          courierName: opts?.courierName ?? null,
          courierAwb: opts?.courierAwb ?? order.payments[0]?.courierAwb ?? null,
        });

        const created = await tx.orderDocument.create({
          data: {
            orderId: order.id,
            orderNumber: order.orderNumber,
            documentType: taxInvoice ? 'TAX_INVOICE' : 'ORDER_RECEIPT',
            documentNumber,
            financialYear,
            status: 'ISSUED',
            idempotencyKey,
            snapshotJson: snapshot as unknown as Prisma.InputJsonValue,
            issuedByUserId:
              opts?.issuedByUserId &&
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                opts.issuedByUserId
              )
                ? opts.issuedByUserId
                : null,
            issuedAt: now,
          },
        });
        return created;
      });
    } catch (err: unknown) {
      // Handle concurrent P2002 race safely by returning the already-created immutable row
      if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
        return prisma.orderDocument.findUnique({ where: { idempotencyKey } });
      }
      throw err;
    }
  }

  /**
   * Issues a linked immutable CREDIT_NOTE when a previously invoiced order is cancelled or refunded.
   * Preserves the parent ORDER_RECEIPT / TAX_INVOICE row completely untouched.
   */
  static async issueCreditNoteForOrder(
    orderIdOrNumber: string,
    opts: {
      reason: string;
      creditAmountPaise?: number;
      reasonKey?: string;
      issuedByUserId?: string | null;
    }
  ) {
    const parent = await this.getIssuedDocumentForOrder(orderIdOrNumber);
    if (!parent) return null;

    const parentSnapshot = parent.snapshotJson as unknown as OrderDocumentSnapshot;
    const creditAmount =
      typeof opts.creditAmountPaise === 'number' && opts.creditAmountPaise > 0
        ? Math.round(opts.creditAmountPaise)
        : parentSnapshot.totals.grandTotalPaise;
    const suffix = (opts.reasonKey || 'CANCELLED').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'CANCELLED';
    const idempotencyKey = `CN:${parent.id}:${suffix}`;

    const existing = await prisma.orderDocument.findUnique({ where: { idempotencyKey } });
    if (existing) return existing;

    const now = new Date();
    const isGstCreditNote = parent.documentType === 'TAX_INVOICE';
    const financialYear = isGstCreditNote ? getIndianFinancialYear(now) : null;

    try {
      return await prisma.$transaction(async (tx) => {
        const recheck = await tx.orderDocument.findUnique({ where: { idempotencyKey } });
        if (recheck) return recheck;

        const docNum =
          isGstCreditNote && financialYear
            ? await allocateSequentialNumber(tx, financialYear, 'CN')
            : suffix === 'CANCELLED'
            ? `CN-${parent.orderNumber}`
            : `CN-${parent.orderNumber}-${suffix.slice(0, 8)}`;

        const snapshot = buildCreditNoteSnapshot({
          parentSnapshot,
          documentNumber: docNum,
          financialYear,
          reason: opts.reason,
          creditAmountPaise: creditAmount,
          issuedAt: now,
        });

        return tx.orderDocument.create({
          data: {
            orderId: parent.orderId,
            orderNumber: parent.orderNumber,
            documentType: 'CREDIT_NOTE',
            documentNumber: docNum,
            financialYear,
            status: 'ISSUED',
            parentDocumentId: parent.id,
            idempotencyKey,
            snapshotJson: snapshot as unknown as Prisma.InputJsonValue,
            reason: opts.reason.trim().slice(0, 300),
            issuedByUserId:
              opts.issuedByUserId &&
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                opts.issuedByUserId
              )
                ? opts.issuedByUserId
                : null,
            issuedAt: now,
          },
        });
      });
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
        return prisma.orderDocument.findUnique({ where: { idempotencyKey } });
      }
      throw err;
    }
  }

  static async getGiftSlipData(orderIdOrNumber: string): Promise<GiftSlipData | null> {
    const order = await prisma.order.findFirst({
      where: { OR: [{ id: orderIdOrNumber }, { orderNumber: orderIdOrNumber }] },
      include: {
        items: {
          include: {
            variant: { select: { size: true } },
          },
        },
      },
    });
    if (!order) return null;
    const settings = await SettingsService.getSettings();
    return buildGiftSlipData(
      {
        ...order,
        shippingAddress: (order.shippingAddress || {}) as Record<string, unknown>,
        billingAddress: (order.billingAddress || {}) as Record<string, unknown>,
      },
      settings
    );
  }
}
