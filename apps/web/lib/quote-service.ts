import crypto from 'node:crypto';
import { prisma } from '@nava/db';
import { ValidationError, NotFoundError } from '@nava/shared';
import { isValidGstin } from './bulk-pricing';
import { SettingsService } from './settings-service';
import { OrderService, CustomerAddressInput } from './order-service';
import { buildWhatsAppLink } from './config';

export interface CreateQuoteItemInput {
  productId?: string;
  variantId?: string;
  title: string;
  size?: string;
  quantity: number;
  unitPricePaise: number;
}

export interface CreateQuoteInput {
  enquiryId?: string;
  enquiryNumber?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  companyName?: string;
  gstin?: string;
  city?: string;
  notes?: string;
  discountPaise?: number;
  shippingPaise?: number;
  validDays?: number;
  adminUserId?: string;
  items: CreateQuoteItemInput[];
}

export class QuoteService {
  static async createQuote(input: CreateQuoteInput) {
    const customerName = (input.customerName || '').trim();
    const customerPhone = (input.customerPhone || '').trim();
    if (!customerName || customerPhone.replace(/[^\d]/g, '').length < 10) {
      throw new ValidationError('Valid customer name and 10+ digit phone number are required.');
    }
    if (input.gstin && !isValidGstin(input.gstin)) {
      throw new ValidationError('Invalid 15-character GSTIN format (e.g. 29ABCDE1234F1Z5).');
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new ValidationError('Quote must include at least one item line.');
    }

    let subtotalPaise = 0;
    const normalizedItems = input.items.map((item) => {
      const qty = Math.round(Number(item.quantity));
      const unitPaise = Math.round(Number(item.unitPricePaise));
      if (!item.title?.trim()) {
        throw new ValidationError('Every quote line item must have a title.');
      }
      if (!Number.isInteger(qty) || qty <= 0 || qty > 5000) {
        throw new ValidationError('Quote line quantity must be between 1 and 5000.');
      }
      if (!Number.isInteger(unitPaise) || unitPaise <= 0) {
        throw new ValidationError('Quote unit price must be a positive integer in paise.');
      }
      const lineTotal = qty * unitPaise;
      subtotalPaise += lineTotal;
      return {
        productId: item.productId || null,
        variantId: item.variantId || null,
        title: item.title.trim(),
        size: item.size?.trim() || null,
        quantity: qty,
        unitPricePaise: unitPaise,
        totalPaise: lineTotal,
      };
    });

    const settings = await SettingsService.getSettings();
    const discountPaise = Math.max(0, Math.round(Number(input.discountPaise || 0)));
    const shippingPaise = Math.max(0, Math.round(Number(input.shippingPaise || 0)));
    const totalPaise = Math.max(100, subtotalPaise - discountPaise + shippingPaise);
    const validDays = Math.min(60, Math.max(1, Math.round(Number(input.validDays || settings.quoteValidityDays || 14))));
    const validUntil = new Date(Date.now() + validDays * 24 * 60 * 60 * 1000);

    const year = new Date().getFullYear();
    const quoteNumber = `QT-${year}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const accessToken = crypto.randomBytes(24).toString('hex');

    let resolvedEnquiryId = input.enquiryId || null;
    if (!resolvedEnquiryId && input.enquiryNumber) {
      const enq = await prisma.enquiry.findUnique({
        where: { enquiryNumber: input.enquiryNumber },
        select: { id: true },
      });
      resolvedEnquiryId = enq?.id || null;
    }

    const created = await prisma.$transaction(async (tx) => {
      const quote = await tx.quote.create({
        data: {
          quoteNumber,
          accessToken,
          enquiryId: resolvedEnquiryId,
          customerName,
          customerPhone,
          customerEmail: input.customerEmail?.trim() || null,
          companyName: input.companyName?.trim() || null,
          gstin: input.gstin ? input.gstin.trim().toUpperCase() : null,
          city: input.city?.trim() || null,
          status: 'SENT',
          notes: input.notes?.trim() || null,
          subtotalPaise,
          discountPaise,
          shippingPaise,
          totalPaise,
          validUntil,
          items: {
            create: normalizedItems,
          },
        },
        include: { items: true },
      });

      if (resolvedEnquiryId) {
        await tx.enquiry.update({
          where: { id: resolvedEnquiryId },
          data: { status: 'QUOTED' as any },
        });
      }

      await tx.auditLog.create({
        data: {
          userId: input.adminUserId || null,
          action: 'QUOTE_CREATED',
          entity: 'Quote',
          entityId: quote.id,
          newValues: {
            quoteNumber,
            enquiryId: resolvedEnquiryId,
            totalPaise,
            validUntil: validUntil.toISOString(),
          },
        },
      });

      return quote;
    });

    const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL || 'https://navacreations.com')
      .trim()
      .replace(/\/+$/, '');
    const shareUrl = `${baseUrl}/quote/${created.accessToken}`;
    const whatsappShareUrl = buildWhatsAppLink(
      `Namaskara ${customerName}! Here is your bespoke NAVA Creations quotation (${quoteNumber}) for ₹${(totalPaise / 100).toLocaleString('en-IN')}. Review & confirm here: ${shareUrl}`,
      customerPhone
    );

    return {
      quote: created,
      shareUrl,
      whatsappShareUrl,
    };
  }

  static async getQuoteByToken(token: string) {
    const clean = (token || '').trim();
    if (!/^[a-f0-9]{48}$/i.test(clean)) {
      return null;
    }

    const quote = await prisma.quote.findUnique({
      where: { accessToken: clean },
      include: { items: true },
    });

    if (!quote) return null;
    return quote;
  }

  static async acceptQuoteAndCreateOrder(
    token: string,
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
  ) {
    const quote = await this.getQuoteByToken(token);
    if (!quote) {
      throw new NotFoundError('Quotation not found.');
    }
    if (quote.status === 'ACCEPTED' && quote.acceptedOrderId) {
      const existing = await prisma.order.findUnique({
        where: { id: quote.acceptedOrderId },
        select: { orderNumber: true },
      });
      if (existing) {
        const order = await OrderService.getOrder(existing.orderNumber);
        return { order, alreadyAccepted: true };
      }
    }
    if (quote.status !== 'SENT') {
      throw new ValidationError(`Quotation ${quote.quoteNumber} cannot be accepted (status: ${quote.status}).`);
    }
    if (quote.validUntil.getTime() < Date.now()) {
      await prisma.quote.update({ where: { id: quote.id }, data: { status: 'EXPIRED' } });
      throw new ValidationError(`Quotation ${quote.quoteNumber} has expired. Please request an updated quote.`);
    }

    const settings = await SettingsService.getSettings();
    if (input.paymentMethod === 'NET_BANKING_DIRECT' && quote.totalPaise < settings.bankTransferThresholdPaise) {
      throw new ValidationError(
        `Direct NEFT / RTGS bank transfer is enabled for quotations of ₹${(settings.bankTransferThresholdPaise / 100).toLocaleString('en-IN')} or above.`
      );
    }

    // Build custom or catalog order items via OrderService.createQuoteOrder
    const order = await OrderService.createOrderFromQuote(quote, {
      shippingAddress: input.shippingAddress,
      paymentMethod: input.paymentMethod,
      giftWrap: Boolean(input.giftWrap),
      giftMessage: input.giftMessage,
      hidePriceOnPackingSlip: Boolean(input.hidePriceOnPackingSlip),
      companyName: input.companyName ?? quote.companyName ?? undefined,
      gstin: input.gstin ?? quote.gstin ?? undefined,
      userId: input.userId,
    });

    await prisma.$transaction(async (tx) => {
      await tx.quote.update({
        where: { id: quote.id },
        data: {
          status: 'ACCEPTED',
          acceptedAt: new Date(),
          acceptedOrderId: order.id,
        },
      });
      if (quote.enquiryId) {
        await tx.enquiry.update({
          where: { id: quote.enquiryId },
          data: { status: 'WON' as any },
        });
      }
    });

    return { order, alreadyAccepted: false };
  }
}
