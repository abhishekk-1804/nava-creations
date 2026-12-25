import { prisma } from '@nava/db';
import {
  normalizeIndianBangleSize,
  getBangleReferenceSpec,
  type BangleMeasurementMethod,
  type BangleFitPreference,
} from '@nava/domain';
import { ValidationError, NotFoundError } from '@nava/shared';
import { normalizeIndianPhoneStrict } from '@nava/domain';
import { compareIndianPhones } from './format-utils';
import { getVerifiedUserContactChannels } from './customer-auth';
import { WalletService } from './wallet-service';

const INDIAN_PHONE_RE = /^(?:\+?91[\s-]?)?[6-9]\d{9}$/;
const PINCODE_RE = /^\d{6}$/;

export interface AddressInput {
  recipientName?: string | null;
  phone?: string | null;
  label?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  landmark?: string | null;
  city: string;
  stateName: string;
  stateCode?: string | null;
  postalCode: string;
  isDefault?: boolean;
}

export interface BangleSizeProfileInput {
  profileName: string;
  bangleSize: string;
  innerDiameterMm?: number | null;
  foldedHandCircumferenceCm?: number | null;
  measurementMethod?: BangleMeasurementMethod | string;
  fitPreference?: BangleFitPreference | string;
  notes?: string | null;
  isDefault?: boolean;
}

function cleanOptionalText(val?: string | null, maxLen = 200): string | null {
  const s = String(val ?? '').trim();
  return s ? s.slice(0, maxLen) : null;
}

function validateAddressPayload(input: AddressInput, requireContact = false) {
  const recipientName = cleanOptionalText(input.recipientName, 120);
  const rawPhone = cleanOptionalText(input.phone, 24);
  let normalizedPhone: string | null = null;
  if (rawPhone) {
    const phoneCheck = normalizeIndianPhoneStrict(rawPhone);
    if (!phoneCheck.ok) {
      throw new ValidationError(phoneCheck.reason);
    }
    normalizedPhone = phoneCheck.value;
  }
  const labelRaw = String(input.label || 'Home').trim();
  const label = ['Home', 'Work', 'Other'].includes(labelRaw) ? labelRaw : 'Home';
  const addressLine1 = String(input.addressLine1 || '').trim();
  const addressLine2 = cleanOptionalText(input.addressLine2, 200);
  const landmark = cleanOptionalText(input.landmark, 160);
  const city = String(input.city || '').trim();
  const stateName = String(input.stateName || '').trim();
  const stateCode = String(input.stateCode || '29').trim().slice(0, 4) || '29';
  const postalCode = String(input.postalCode || '').trim();

  if (requireContact && (!recipientName || recipientName.length < 2)) {
    throw new ValidationError('Recipient name is required (minimum 2 characters).');
  }
  if (rawPhone) {
    const digits = rawPhone.replace(/\D/g, '');
    if (!INDIAN_PHONE_RE.test(rawPhone.replace(/\s+/g, '')) && !(digits.length === 12 && digits.startsWith('91'))) {
      throw new ValidationError('Please enter a valid 10-digit Indian mobile number.');
    }
  } else if (requireContact) {
    throw new ValidationError('10-digit Indian mobile number is required.');
  }

  if (!addressLine1 || addressLine1.length < 4) {
    throw new ValidationError('Flat/House number and street address are required.');
  }
  if (!city || city.length < 2) {
    throw new ValidationError('City is required.');
  }
  if (!stateName || stateName.length < 2) {
    throw new ValidationError('State is required.');
  }
  if (!PINCODE_RE.test(postalCode)) {
    throw new ValidationError('Please enter a valid 6-digit Indian PIN code.');
  }

  return {
    recipientName,
    phone: normalizedPhone,
    label,
    addressLine1,
    addressLine2,
    landmark,
    city,
    stateName,
    stateCode,
    postalCode,
    isDefault: Boolean(input.isDefault),
  };
}

export class CustomerPortalService {
  static async listAddresses(userId: string) {
    return prisma.customerAddress.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  }

  static async createAddress(userId: string, input: AddressInput, requireContact = false) {
    const clean = validateAddressPayload(input, requireContact);
    return prisma.$transaction(async (tx) => {
      if (clean.isDefault) {
        await tx.customerAddress.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.customerAddress.create({
        data: {
          userId,
          ...clean,
        },
      });
    });
  }

  static async updateAddress(userId: string, addressId: string, input: Partial<AddressInput>) {
    const existing = await prisma.customerAddress.findUnique({ where: { id: addressId } });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundError('Address not found or unauthorized.');
    }
    const merged: AddressInput = {
      recipientName: input.recipientName !== undefined ? input.recipientName : existing.recipientName,
      phone: input.phone !== undefined ? input.phone : existing.phone,
      label: input.label !== undefined ? input.label : existing.label,
      addressLine1: input.addressLine1 ?? existing.addressLine1,
      addressLine2: input.addressLine2 !== undefined ? input.addressLine2 : existing.addressLine2,
      landmark: input.landmark !== undefined ? input.landmark : existing.landmark,
      city: input.city ?? existing.city,
      stateName: input.stateName ?? existing.stateName,
      stateCode: input.stateCode ?? existing.stateCode,
      postalCode: input.postalCode ?? existing.postalCode,
      isDefault: input.isDefault !== undefined ? input.isDefault : existing.isDefault,
    };
    const clean = validateAddressPayload(merged, false);
    return prisma.$transaction(async (tx) => {
      if (clean.isDefault) {
        await tx.customerAddress.updateMany({
          where: { userId, isDefault: true, id: { not: addressId } },
          data: { isDefault: false },
        });
      }
      return tx.customerAddress.update({
        where: { id: addressId },
        data: clean,
      });
    });
  }

  static async deleteAddress(userId: string, addressId: string) {
    const existing = await prisma.customerAddress.findUnique({ where: { id: addressId } });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundError('Address not found or unauthorized.');
    }
    await prisma.customerAddress.delete({ where: { id: addressId } });
    return { success: true };
  }

  static async listSizeProfiles(userId: string) {
    return prisma.bangleSizeProfile.findMany({
      where: { userId },
      orderBy: [{ isDefault: 'desc' }, { updatedAt: 'desc' }],
    });
  }

  private static validateSizeProfileInput(input: BangleSizeProfileInput) {
    const profileName = String(input.profileName || '').trim().slice(0, 60);
    if (profileName.length < 2) {
      throw new ValidationError('Profile label is required (for example "My Size" or "Mother").');
    }
    const bangleSize = normalizeIndianBangleSize(input.bangleSize);
    if (!bangleSize) {
      throw new ValidationError('Please choose a valid Indian bangle size from 2.2 to 2.14.');
    }
    const refSpec = getBangleReferenceSpec(bangleSize);
    const innerDiameterMm =
      typeof input.innerDiameterMm === 'number' && Number.isFinite(input.innerDiameterMm) && input.innerDiameterMm > 30 && input.innerDiameterMm < 110
        ? Math.round(input.innerDiameterMm * 10) / 10
        : refSpec?.innerDiameterMm ?? null;
    const foldedHandCircumferenceCm =
      typeof input.foldedHandCircumferenceCm === 'number' &&
      Number.isFinite(input.foldedHandCircumferenceCm) &&
      input.foldedHandCircumferenceCm > 10 &&
      input.foldedHandCircumferenceCm < 35
        ? Math.round(input.foldedHandCircumferenceCm * 10) / 10
        : null;

    const methodRaw = String(input.measurementMethod || 'EXISTING_BANGLE').toUpperCase();
    const measurementMethod: BangleMeasurementMethod =
      methodRaw === 'FOLDED_HAND' ? 'FOLDED_HAND' : 'EXISTING_BANGLE';

    const fitRaw = String(input.fitPreference || 'COMFORTABLE').toUpperCase();
    const fitPreference: BangleFitPreference =
      fitRaw === 'SNUG' ? 'SNUG' : fitRaw === 'LOOSE' ? 'LOOSE' : 'COMFORTABLE';

    return {
      profileName,
      bangleSize,
      innerDiameterMm,
      foldedHandCircumferenceCm,
      measurementMethod,
      fitPreference,
      notes: cleanOptionalText(input.notes, 240),
      isDefault: Boolean(input.isDefault),
    };
  }

  static async createSizeProfile(userId: string, input: BangleSizeProfileInput) {
    const clean = this.validateSizeProfileInput(input);
    const existingCount = await prisma.bangleSizeProfile.count({ where: { userId } });
    if (existingCount >= 12) {
      throw new ValidationError('Maximum of 12 saved bangle size profiles allowed per account.');
    }
    const shouldBeDefault = clean.isDefault || existingCount === 0;
    return prisma.$transaction(async (tx) => {
      if (shouldBeDefault) {
        await tx.bangleSizeProfile.updateMany({
          where: { userId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.bangleSizeProfile.create({
        data: {
          userId,
          ...clean,
          isDefault: shouldBeDefault,
        },
      });
    });
  }

  static async updateSizeProfile(userId: string, profileId: string, input: Partial<BangleSizeProfileInput>) {
    const existing = await prisma.bangleSizeProfile.findUnique({ where: { id: profileId } });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundError('Saved bangle size profile not found.');
    }
    const clean = this.validateSizeProfileInput({
      profileName: input.profileName ?? existing.profileName,
      bangleSize: input.bangleSize ?? existing.bangleSize,
      innerDiameterMm:
        input.innerDiameterMm !== undefined ? input.innerDiameterMm : existing.innerDiameterMm,
      foldedHandCircumferenceCm:
        input.foldedHandCircumferenceCm !== undefined
          ? input.foldedHandCircumferenceCm
          : existing.foldedHandCircumferenceCm,
      measurementMethod: input.measurementMethod ?? existing.measurementMethod,
      fitPreference: input.fitPreference ?? existing.fitPreference,
      notes: input.notes !== undefined ? input.notes : existing.notes,
      isDefault: input.isDefault !== undefined ? input.isDefault : existing.isDefault,
    });
    return prisma.$transaction(async (tx) => {
      if (clean.isDefault) {
        await tx.bangleSizeProfile.updateMany({
          where: { userId, isDefault: true, id: { not: profileId } },
          data: { isDefault: false },
        });
      }
      return tx.bangleSizeProfile.update({
        where: { id: profileId },
        data: clean,
      });
    });
  }

  static async deleteSizeProfile(userId: string, profileId: string) {
    const existing = await prisma.bangleSizeProfile.findUnique({ where: { id: profileId } });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundError('Saved bangle size profile not found.');
    }
    await prisma.bangleSizeProfile.delete({ where: { id: profileId } });
    return { success: true };
  }

  static async listWishlist(userId: string) {
    const rows = await prisma.wishlistItem.findMany({
      where: {
        userId,
        product: { status: 'PUBLISHED', isTest: false, archivedAt: null },
      },
      orderBy: { createdAt: 'desc' },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            slug: true,
            pricePaise: true,
            compareAtPricePaise: true,
            isMadeToOrder: true,
            images: {
              orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }],
              take: 1,
              select: { url: true, altText: true },
            },
            variants: {
              where: { isActive: true },
              orderBy: { size: 'asc' },
              include: { inventoryItem: true },
            },
          },
        },
        variant: {
          select: { id: true, size: true, title: true, sku: true, pricePaise: true },
        },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      productId: row.productId,
      variantId: row.variantId,
      preferredSize: row.preferredSize || row.variant?.size || null,
      createdAt: row.createdAt.toISOString(),
      product: {
        id: row.product.id,
        name: row.product.name,
        slug: row.product.slug,
        pricePaise: row.product.pricePaise,
        compareAtPricePaise: row.product.compareAtPricePaise,
        isMadeToOrder: row.product.isMadeToOrder,
        imageUrl: row.product.images[0]?.url || null,
        variants: row.product.variants.map((v) => ({
          id: v.id,
          size: v.size,
          title: v.title,
          sku: v.sku,
          pricePaise: v.pricePaise,
          availableStock: row.product.isMadeToOrder
            ? 20
            : Math.max(0, (v.inventoryItem?.availableQty ?? 0) - (v.inventoryItem?.reservedQty ?? 0)),
        })),
      },
    }));
  }

  static async upsertWishlistItem(
    userId: string,
    input: { productId: string; variantId?: string | null; preferredSize?: string | null }
  ) {
    const product = await prisma.product.findFirst({
      where: { id: input.productId, status: 'PUBLISHED', archivedAt: null },
      select: { id: true },
    });
    if (!product) {
      throw new NotFoundError('Product not found or unavailable.');
    }

    let validVariantId: string | null = null;
    let cleanSize = normalizeIndianBangleSize(input.preferredSize) || cleanOptionalText(input.preferredSize, 20);
    if (input.variantId) {
      const variant = await prisma.productVariant.findFirst({
        where: { id: input.variantId, productId: product.id, isActive: true },
        select: { id: true, size: true },
      });
      if (variant) {
        validVariantId = variant.id;
        cleanSize = cleanSize || variant.size || null;
      }
    }

    return prisma.wishlistItem.upsert({
      where: { userId_productId: { userId, productId: product.id } },
      update: {
        ...(validVariantId !== null ? { variantId: validVariantId } : {}),
        ...(cleanSize !== null ? { preferredSize: cleanSize } : {}),
      },
      create: {
        userId,
        productId: product.id,
        variantId: validVariantId,
        preferredSize: cleanSize,
      },
    });
  }

  static async mergeGuestWishlist(
    userId: string,
    items: Array<{ productId: string; variantId?: string | null; preferredSize?: string | null }>
  ) {
    for (const entry of items.slice(0, 30)) {
      if (!entry?.productId) continue;
      try {
        await this.upsertWishlistItem(userId, entry);
      } catch {
        // Skip nonexistent or unpublished products cleanly
      }
    }
    return this.listWishlist(userId);
  }

  static async removeWishlistItem(userId: string, idOrProductId: string) {
    const existing = await prisma.wishlistItem.findFirst({
      where: {
        userId,
        OR: [{ id: idOrProductId }, { productId: idOrProductId }],
      },
    });
    if (!existing || existing.userId !== userId) {
      throw new NotFoundError('Wishlist item not found.');
    }
    await prisma.wishlistItem.delete({ where: { id: existing.id } });
    return { success: true };
  }

  /**
   * Returns only enquiries created by this user OR verified-contact-matched to them.
   * Strictly omits studio `internalNotes` from customer API responses.
   */
  static async listCustomerEnquiries(userId: string) {
    const [user, verified] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId }, select: { email: true, phone: true } }),
      getVerifiedUserContactChannels(userId),
    ]);

    const verifiedEmail = verified.emailVerified && user?.email ? user.email.trim().toLowerCase() : null;
    const verifiedPhone = verified.phoneVerified && user?.phone ? user.phone.trim() : null;

    const candidates = await prisma.enquiry.findMany({
      where: {
        isTest: false,
        OR: [
          { userId },
          ...(verifiedEmail ? [{ email: { equals: verifiedEmail, mode: 'insensitive' as const } }] : []),
          ...(verifiedPhone ? [{ phone: { not: '' } }] : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: {
        quotes: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            accessToken: true,
            status: true,
            totalPaise: true,
            validUntil: true,
          },
        },
      },
    });

    return candidates
      .filter((enq) => {
        if (enq.userId === userId) return true;
        if (verifiedEmail && enq.email && enq.email.trim().toLowerCase() === verifiedEmail) return true;
        if (verifiedPhone && compareIndianPhones(enq.phone, verifiedPhone)) return true;
        return false;
      })
      .map((enq) => ({
        id: enq.id,
        enquiryNumber: enq.enquiryNumber,
        enquiryCategory: enq.enquiryCategory,
        eventType: enq.eventType,
        eventDate: enq.eventDate,
        bangleSize: enq.bangleSize,
        quantityEstimate: enq.quantityEstimate,
        budgetRange: enq.budgetRange,
        city: enq.city,
        notes: enq.notes,
        status: enq.status,
        createdAt: enq.createdAt.toISOString(),
        latestQuote: enq.quotes[0]
          ? {
              id: enq.quotes[0].id,
              token: enq.quotes[0].accessToken,
              status: enq.quotes[0].status,
              totalPaise: enq.quotes[0].totalPaise,
              validUntil: enq.quotes[0].validUntil.toISOString(),
            }
          : null,
      }));
  }

  static async getAccountOverview(userId: string) {
    const [orderCount, addressCount, sizeProfileCount, wishlistCount, activeOrder, wallet] =
      await Promise.all([
        prisma.order.count({ where: { userId } }),
        prisma.customerAddress.count({ where: { userId } }),
        prisma.bangleSizeProfile.count({ where: { userId } }),
        prisma.wishlistItem.count({
          where: { userId, product: { status: 'PUBLISHED', isTest: false, archivedAt: null } },
        }),
        prisma.order.findFirst({
          where: {
            userId,
            status: {
              notIn: ['DELIVERED', 'CANCELLED', 'CLOSED', 'RTO_DELIVERED'],
            },
          },
          orderBy: { createdAt: 'desc' },
          include: {
            items: {
              take: 3,
              include: {
                variant: {
                  select: {
                    size: true,
                    product: {
                      select: {
                        slug: true,
                        images: { orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }], take: 1, select: { url: true } },
                      },
                    },
                  },
                },
              },
            },
            payments: { orderBy: { createdAt: 'desc' }, take: 1 },
          },
        }),
        WalletService.getWalletSummary(userId),
      ]);

    return {
      counts: {
        orders: orderCount,
        addresses: addressCount,
        sizeProfiles: sizeProfileCount,
        wishlist: wishlistCount,
      },
      wallet: {
        balancePaise: wallet.balancePaise,
        balanceFormatted: wallet.balanceFormatted,
        referralCode: wallet.referralCode,
      },
      activeOrder: activeOrder
        ? {
            id: activeOrder.id,
            orderNumber: activeOrder.orderNumber,
            status: activeOrder.status,
            paymentState: activeOrder.paymentState,
            paymentMethod: activeOrder.paymentMethod,
            totalPaise: activeOrder.totalPaise,
            createdAt: activeOrder.createdAt.toISOString(),
            courierAwb: activeOrder.payments[0]?.courierAwb || null,
            items: activeOrder.items.map((item) => ({
              title: item.title,
              size: item.variant?.size || null,
              quantity: item.quantity,
              imageUrl: item.variant?.product?.images[0]?.url || null,
            })),
          }
        : null,
    };
  }
}
