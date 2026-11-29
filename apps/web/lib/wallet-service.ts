/**
 * NAVA CREATIONS — Atelier Wallet & Rewards Engine
 *
 * Manages customer wallet credits, debits, welcome rewards, order cashback, and referral incentives.
 * Authoritative persistence: PostgreSQL `wallet_ledger` table with unique `idempotency_key`
 * and per-customer advisory locking (`pg_advisory_xact_lock`) inside transactions so
 * concurrent credits are idempotent and concurrent debits can never take balance below zero.
 */

import crypto from 'node:crypto';
import { prisma } from '@nava/db';
import { ValidationError, ConflictError } from '@nava/shared';
import { isDatabaseAvailable } from './catalog-service';
import { formatPaiseToRupees, compareIndianPhones } from './format-utils';
import { SettingsService } from './settings-service';

export interface WalletTransactionDto {
  id: string;
  type: 'CREDIT' | 'DEBIT';
  amountPaise: number;
  amountFormatted: string;
  reason: string;
  description: string;
  orderNumber?: string | null;
  createdAt: string;
}

export interface WalletSummaryDto {
  customerId: string;
  balancePaise: number;
  balanceFormatted: string;
  totalEarnedPaise: number;
  totalEarnedFormatted: string;
  totalSpentPaise: number;
  totalSpentFormatted: string;
  referralCode: string;
  referralUrl: string;
  transactions: WalletTransactionDto[];
}

export interface CreditWalletInput {
  customerId: string;
  amountPaise: number;
  reason: 'WELCOME_BONUS' | 'ORDER_CASHBACK' | 'MILESTONE_CASHBACK' | 'REFERRAL_REWARD' | 'ORDER_CANCELLATION_REFUND' | 'MANUAL_CREDIT' | string;
  description: string;
  orderNumber?: string;
  idempotencyKey?: string;
}

export interface DebitWalletInput {
  customerId: string;
  amountPaise: number;
  reason: 'ORDER_REDEMPTION' | 'MANUAL_DEBIT' | string;
  orderNumber?: string;
  idempotencyKey?: string;
}

type PrismaTx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

// In-memory fallback for offline test isolation
const globalForWallet = globalThis as unknown as {
  __nava_memory_wallet_ledger__?: Array<{
    id: string;
    customerId: string;
    userId: string | null;
    amountPaise: number;
    direction: 'CREDIT' | 'DEBIT';
    reason: string;
    description: string;
    orderReference: string | null;
    idempotencyKey: string;
    createdAt: Date;
  }>;
};

if (!globalForWallet.__nava_memory_wallet_ledger__) {
  globalForWallet.__nava_memory_wallet_ledger__ = [];
}

const memoryLedger = globalForWallet.__nava_memory_wallet_ledger__;

export class WalletService {
  /**
   * Returns the configured canonical storefront base URL for shareable referral links.
   * Reads NEXT_PUBLIC_SITE_URL (never returns localhost).
   */
  static getPublicReferralBaseUrl(): string {
    const candidate = (
      process.env.NEXT_PUBLIC_SITE_URL ||
      process.env.NEXT_PUBLIC_APP_URL ||
      'https://navacreations.com'
    )
      .trim()
      .replace(/\/+$/, '');
    if (!candidate || /localhost|127\.0\.0\.1/i.test(candidate)) {
      return 'https://navacreations.com';
    }
    return candidate;
  }

  /**
   * Generates a cryptographically random referral code (never derived from order numbers).
   */
  static getReferralCode(_customerId: string): string {
    return `GLOW-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  }

  static async getOrCreateCustomerReferralCode(customerId: string): Promise<string> {
    const cleanId = customerId.trim();
    if (!cleanId) return this.getReferralCode(cleanId);

    if (isDatabaseAvailable()) {
      const existing = await prisma.auditLog.findFirst({
        where: { entity: 'REFERRAL_CODE_OWNER', entityId: cleanId },
        orderBy: { createdAt: 'desc' },
      });
      const existingCode = (existing?.newValues as any)?.code;
      if (existingCode && typeof existingCode === 'string') {
        return existingCode;
      }

      const generated = `GLOW-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      let validUserId: string | null = null;
      try {
        const u = await prisma.user.findUnique({ where: { id: cleanId }, select: { id: true } });
        if (u) validUserId = u.id;
      } catch {}

      await prisma.auditLog.create({
        data: {
          entity: 'REFERRAL_CODE_OWNER',
          entityId: cleanId,
          userId: validUserId,
          action: 'ASSIGNED',
          newValues: { code: generated, assignedAt: new Date().toISOString() },
        },
      });
      return generated;
    }

    return this.getReferralCode(cleanId);
  }

  private static async resolveUserId(tx: PrismaTx | typeof prisma, customerId: string): Promise<string | null> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(customerId)) {
      return null;
    }
    try {
      const u = await tx.user.findUnique({ where: { id: customerId }, select: { id: true } });
      return u ? u.id : null;
    } catch {
      return null;
    }
  }

  private static async computeBalanceInTx(tx: PrismaTx | typeof prisma, customerId: string): Promise<number> {
    const rows = await tx.walletLedger.findMany({
      where: { customerId },
      select: { direction: true, amountPaise: true },
    });
    let credits = 0;
    let debits = 0;
    for (const row of rows) {
      if (row.direction === 'DEBIT') {
        debits += row.amountPaise;
      } else {
        credits += row.amountPaise;
      }
    }
    return Math.max(0, credits - debits);
  }

  /**
   * Retrieves wallet summary, calculating authoritative balance (sum(credits) - sum(debits))
   * from the `wallet_ledger` table. Idempotently grants ₹150 Welcome Bonus on first lookup.
   */
  static async getWalletSummary(customerId: string): Promise<WalletSummaryDto> {
    if (!customerId || typeof customerId !== 'string') {
      throw new ValidationError('Customer ID is required to retrieve wallet.');
    }

    const cleanCustomerId = customerId.trim();

    let rows: Array<{
      id: string;
      direction: string;
      amountPaise: number;
      reason: string;
      description: string;
      orderReference: string | null;
      idempotencyKey: string;
      createdAt: Date;
    }> = [];

    if (isDatabaseAvailable()) {
      rows = await prisma.walletLedger.findMany({
        where: { customerId: cleanCustomerId },
        orderBy: { createdAt: 'asc' },
      });

      const hasWelcomeBonus = rows.some(
        (r) => r.reason === 'WELCOME_BONUS' || r.idempotencyKey === `welcome_${cleanCustomerId}`
      );

      if (!hasWelcomeBonus) {
        await this.creditWallet({
          customerId: cleanCustomerId,
          amountPaise: 15000,
          reason: 'WELCOME_BONUS',
          description: 'NAVA Atelier Welcome Reward (₹150.00)',
          idempotencyKey: `welcome_${cleanCustomerId}`,
        });
        rows = await prisma.walletLedger.findMany({
          where: { customerId: cleanCustomerId },
          orderBy: { createdAt: 'asc' },
        });
      }
    } else {
      rows = memoryLedger
        .filter((l) => l.customerId === cleanCustomerId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

      const hasWelcomeBonus = rows.some(
        (r) => r.reason === 'WELCOME_BONUS' || r.idempotencyKey === `welcome_${cleanCustomerId}`
      );

      if (!hasWelcomeBonus) {
        await this.creditWallet({
          customerId: cleanCustomerId,
          amountPaise: 15000,
          reason: 'WELCOME_BONUS',
          description: 'NAVA Atelier Welcome Reward (₹150.00)',
          idempotencyKey: `welcome_${cleanCustomerId}`,
        });
        rows = memoryLedger
          .filter((l) => l.customerId === cleanCustomerId)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      }
    }

    let totalCredits = 0;
    let totalDebits = 0;
    const transactions: WalletTransactionDto[] = [];

    for (const row of rows) {
      const amountPaise = Number(row.amountPaise) || 0;
      const type = row.direction === 'DEBIT' ? 'DEBIT' : 'CREDIT';

      if (type === 'CREDIT') {
        totalCredits += amountPaise;
      } else {
        totalDebits += amountPaise;
      }

      transactions.push({
        id: row.id,
        type,
        amountPaise,
        amountFormatted: formatPaiseToRupees(amountPaise),
        reason: row.reason || 'TRANSACTION',
        description: row.description || (type === 'CREDIT' ? 'Wallet Credit' : 'Order Redemption'),
        orderNumber: row.orderReference || null,
        createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : new Date(row.createdAt).toISOString(),
      });
    }

    transactions.reverse();
    const balancePaise = Math.max(0, totalCredits - totalDebits);
    const resolvedReferralCode = await this.getOrCreateCustomerReferralCode(cleanCustomerId);

    return {
      customerId: cleanCustomerId,
      balancePaise,
      balanceFormatted: formatPaiseToRupees(balancePaise),
      totalEarnedPaise: totalCredits,
      totalEarnedFormatted: formatPaiseToRupees(totalCredits),
      totalSpentPaise: totalDebits,
      totalSpentFormatted: formatPaiseToRupees(totalDebits),
      referralCode: resolvedReferralCode,
      referralUrl: `${this.getPublicReferralBaseUrl()}/shop?ref=${resolvedReferralCode}`,
      transactions,
    };
  }

  /**
   * Transactionally and idempotently credits an amount to the customer's wallet_ledger.
   */
  static async creditWallet(input: CreditWalletInput): Promise<{ id: string; balancePaise: number }> {
    const { customerId, amountPaise, reason, description, orderNumber, idempotencyKey } = input;

    if (!customerId || !customerId.trim()) throw new ValidationError('Customer ID is required.');
    if (!amountPaise || !Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new ValidationError('Credit amount must be greater than zero.');
    }

    const cleanCustomerId = customerId.trim();
    const cleanIdemKey = idempotencyKey?.trim() || `credit_${cleanCustomerId}_${crypto.randomUUID()}`;

    if (isDatabaseAvailable()) {
      try {
        return await prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `wallet_${cleanCustomerId}`);

          const existing = await tx.walletLedger.findUnique({
            where: { idempotencyKey: cleanIdemKey },
            select: { id: true },
          });
          if (existing) {
            const bal = await this.computeBalanceInTx(tx, cleanCustomerId);
            return { id: existing.id, balancePaise: bal };
          }

          const validUserId = await this.resolveUserId(tx, cleanCustomerId);
          const created = await tx.walletLedger.create({
            data: {
              customerId: cleanCustomerId,
              userId: validUserId,
              amountPaise,
              direction: 'CREDIT',
              reason,
              description,
              orderReference: orderNumber || null,
              idempotencyKey: cleanIdemKey,
            },
          });
          const bal = await this.computeBalanceInTx(tx, cleanCustomerId);
          return { id: created.id, balancePaise: bal };
        });
      } catch (err: any) {
        if (err?.code === 'P2002') {
          const existing = await prisma.walletLedger.findUnique({
            where: { idempotencyKey: cleanIdemKey },
            select: { id: true },
          });
          const bal = await this.computeBalanceInTx(prisma, cleanCustomerId);
          return { id: existing?.id || cleanIdemKey, balancePaise: bal };
        }
        throw err;
      }
    }

    const existingMem = memoryLedger.find((l) => l.idempotencyKey === cleanIdemKey);
    if (existingMem) {
      const bal = memoryLedger
        .filter((l) => l.customerId === cleanCustomerId)
        .reduce((acc, l) => acc + (l.direction === 'CREDIT' ? l.amountPaise : -l.amountPaise), 0);
      return { id: existingMem.id, balancePaise: Math.max(0, bal) };
    }

    const createdId = `wl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    memoryLedger.push({
      id: createdId,
      customerId: cleanCustomerId,
      userId: cleanCustomerId,
      amountPaise,
      direction: 'CREDIT',
      reason,
      description,
      orderReference: orderNumber || null,
      idempotencyKey: cleanIdemKey,
      createdAt: new Date(),
    });
    const bal = memoryLedger
      .filter((l) => l.customerId === cleanCustomerId)
      .reduce((acc, l) => acc + (l.direction === 'CREDIT' ? l.amountPaise : -l.amountPaise), 0);
    return { id: createdId, balancePaise: Math.max(0, bal) };
  }

  /**
   * Executes a serialized, race-safe wallet debit inside an existing Prisma transaction.
   * Ensures balance can NEVER drop below zero even under simultaneous concurrent debits.
   */
  static async debitWalletInTx(
    tx: PrismaTx,
    input: DebitWalletInput
  ): Promise<{ id: string; balancePaise: number }> {
    const cleanCustomerId = input.customerId.trim();
    if (!cleanCustomerId) throw new ValidationError('Customer ID is required.');
    if (!input.amountPaise || !Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
      throw new ValidationError('Debit amount must be greater than zero.');
    }

    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `wallet_${cleanCustomerId}`);

    const cleanIdemKey = input.idempotencyKey?.trim() || `debit_${cleanCustomerId}_${crypto.randomUUID()}`;
    const existingDebit = await tx.walletLedger.findUnique({
      where: { idempotencyKey: cleanIdemKey },
      select: { id: true },
    });
    if (existingDebit) {
      const bal = await this.computeBalanceInTx(tx, cleanCustomerId);
      return { id: existingDebit.id, balancePaise: bal };
    }

    // Grant one-time welcome bonus inside tx if customer has no welcome ledger entry yet
    const welcomeKey = `welcome_${cleanCustomerId}`;
    const existingWelcome = await tx.walletLedger.findUnique({
      where: { idempotencyKey: welcomeKey },
      select: { id: true },
    });
    if (!existingWelcome) {
      const validUserId = await this.resolveUserId(tx, cleanCustomerId);
      await tx.walletLedger.create({
        data: {
          customerId: cleanCustomerId,
          userId: validUserId,
          amountPaise: 15000,
          direction: 'CREDIT',
          reason: 'WELCOME_BONUS',
          description: 'NAVA Atelier Welcome Reward (₹150.00)',
          idempotencyKey: welcomeKey,
        },
      });
    }

    const currentBalance = await this.computeBalanceInTx(tx, cleanCustomerId);
    if (currentBalance < input.amountPaise) {
      throw new ValidationError(
        `Insufficient NAVA Wallet balance. Available: ${formatPaiseToRupees(currentBalance)}, Attempted: ${formatPaiseToRupees(input.amountPaise)}.`
      );
    }

    const validUserId = await this.resolveUserId(tx, cleanCustomerId);
    const created = await tx.walletLedger.create({
      data: {
        customerId: cleanCustomerId,
        userId: validUserId,
        amountPaise: input.amountPaise,
        direction: 'DEBIT',
        reason: input.reason,
        description: `Redeemed for Order ${input.orderNumber || 'Checkout'}`,
        orderReference: input.orderNumber || null,
        idempotencyKey: cleanIdemKey,
      },
    });

    return { id: created.id, balancePaise: currentBalance - input.amountPaise };
  }

  /**
   * Atomically debits an amount from the customer's wallet inside a transaction.
   * Throws ValidationError if the customer has insufficient balance (never goes below zero).
   */
  static async debitWallet(input: DebitWalletInput): Promise<{ id: string; balancePaise: number }> {
    const { customerId, amountPaise, reason, orderNumber } = input;

    if (!customerId || !customerId.trim()) throw new ValidationError('Customer ID is required.');
    if (!amountPaise || !Number.isInteger(amountPaise) || amountPaise <= 0) {
      throw new ValidationError('Debit amount must be greater than zero.');
    }

    if (isDatabaseAvailable()) {
      return await prisma.$transaction(async (tx) => this.debitWalletInTx(tx, input));
    }

    const cleanCustomerId = customerId.trim();
    const cleanIdemKey = input.idempotencyKey?.trim() || `debit_${cleanCustomerId}_${crypto.randomUUID()}`;
    const currentSummary = await this.getWalletSummary(cleanCustomerId);
    if (currentSummary.balancePaise < amountPaise) {
      throw new ValidationError(
        `Insufficient NAVA Wallet balance. Available: ${currentSummary.balanceFormatted}, Attempted: ${formatPaiseToRupees(amountPaise)}.`
      );
    }

    const createdId = `wl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    memoryLedger.push({
      id: createdId,
      customerId: cleanCustomerId,
      userId: cleanCustomerId,
      amountPaise,
      direction: 'DEBIT',
      reason,
      description: `Redeemed for Order ${orderNumber || 'Checkout'}`,
      orderReference: orderNumber || null,
      idempotencyKey: cleanIdemKey,
      createdAt: new Date(),
    });
    return { id: createdId, balancePaise: Math.max(0, currentSummary.balancePaise - amountPaise) };
  }

  /**
   * Redeems a valid referral code or promo code, granting ₹200 (20,000 paise).
   */
  static async redeemReferralCode(customerId: string, code: string): Promise<WalletSummaryDto> {
    if (!customerId) throw new ValidationError('Customer ID is required.');
    if (!code || !code.trim()) throw new ValidationError('Please enter a referral or promo code.');

    const cleanCustomerId = customerId.trim();
    const cleanCode = code.trim().toUpperCase();

    const summary = await this.getWalletSummary(cleanCustomerId);
    const alreadyRedeemed = summary.transactions.some(
      (t) => t.reason === 'REFERRAL_REWARD' || t.description.toLowerCase().includes('referral')
    );

    if (alreadyRedeemed) {
      throw new ConflictError('A referral reward has already been claimed on this account.');
    }

    const isValidFormat =
      cleanCode === 'NAVA200' ||
      cleanCode === 'FRIEND200' ||
      /^GLOW-[A-Z0-9]{4,12}$/.test(cleanCode) ||
      /^NAVA-[A-Z0-9]{4,10}$/.test(cleanCode) ||
      /^REF-[A-Z0-9]{4,10}$/.test(cleanCode);

    if (!isValidFormat) {
      throw new ValidationError('Invalid referral code. Please check the code and try again.');
    }

    if (cleanCode === summary.referralCode) {
      throw new ValidationError('You cannot redeem your own referral code.');
    }

    if (isDatabaseAvailable()) {
      const claimant = await prisma.user.findUnique({
        where: { id: cleanCustomerId },
        select: { id: true, email: true, phone: true },
      });

      if (claimant) {
        const ownerLogs = await prisma.auditLog.findMany({
          where: { entity: 'REFERRAL_CODE_OWNER', action: 'ASSIGNED' },
          select: { entityId: true, newValues: true },
        });
        const matchedOwnerLog = ownerLogs.find(
          (l) => String((l.newValues as any)?.code || '').toUpperCase() === cleanCode
        );
        if (matchedOwnerLog) {
          if (matchedOwnerLog.entityId === cleanCustomerId) {
            throw new ValidationError('You cannot redeem your own referral code.');
          }
          const ownerUser = await prisma.user.findUnique({
            where: { id: matchedOwnerLog.entityId },
            select: { email: true, phone: true },
          });
          if (
            ownerUser &&
            ((claimant.email && ownerUser.email && claimant.email.toLowerCase() === ownerUser.email.toLowerCase()) ||
              (claimant.phone && ownerUser.phone && compareIndianPhones(claimant.phone, ownerUser.phone)))
          ) {
            throw new ValidationError('Self-referral across matching email or phone accounts is not permitted.');
          }
        }

        if (claimant.phone) {
          const allUsers = await prisma.user.findMany({
            where: { phone: { not: null }, id: { not: cleanCustomerId } },
            select: { id: true, phone: true },
          });
          const samePhoneUserIds = allUsers
            .filter((u) => u.phone && compareIndianPhones(u.phone, claimant.phone!))
            .map((u) => u.id);
          if (samePhoneUserIds.length > 0) {
            const dupClaim = await prisma.walletLedger.findFirst({
              where: {
                customerId: { in: samePhoneUserIds },
                direction: 'CREDIT',
                reason: 'REFERRAL_REWARD',
              },
              select: { id: true },
            });
            if (dupClaim) {
              throw new ConflictError('A referral reward has already been claimed on an account with this phone number.');
            }
          }
        }
      }
    }

    const settings = await SettingsService.getSettings();
    const rewardPaise = settings.referralFriendRewardPaise ?? 20000;

    await this.creditWallet({
      customerId: cleanCustomerId,
      amountPaise: rewardPaise,
      reason: 'REFERRAL_REWARD',
      description: `Referral Reward applied (${cleanCode}) — ${formatPaiseToRupees(rewardPaise)}`,
      idempotencyKey: `ref_claimed_${cleanCustomerId}`,
    });

    return await this.getWalletSummary(cleanCustomerId);
  }

  /**
   * Credits order cashback (5% + ₹250 milestone >= ₹3,499) and any friend referral payout
   * ONLY after the order reaches DELIVERED AND the configurable return window has elapsed.
   */
  static async creditOrderCashbackIfEligible(orderNumber: string): Promise<{
    credited: boolean;
    reason?: string;
    cashbackPaise?: number;
  }> {
    if (!isDatabaseAvailable()) {
      return { credited: false, reason: 'DATABASE_UNAVAILABLE' };
    }

    const order = await prisma.order.findUnique({
      where: { orderNumber },
      include: { payments: true },
    });

    if (!order) {
      return { credited: false, reason: 'ORDER_NOT_FOUND' };
    }

    if (order.status !== 'DELIVERED') {
      return { credited: false, reason: 'NOT_DELIVERED' };
    }

    const hasRefundOrReturn = await prisma.returnRequest.findFirst({
      where: { orderId: order.id },
    });
    if (hasRefundOrReturn || order.paymentState === 'refund_pending' || order.paymentState === 'refunded') {
      return { credited: false, reason: 'RETURN_OR_REFUND_ACTIVE' };
    }

    const settings = await SettingsService.getSettings();
    const returnWindowDays = settings.returnWindowDays ?? 7;

    const deliveredLog = await prisma.auditLog.findFirst({
      where: { entity: 'Order', entityId: order.id, action: 'ORDER_DELIVERED' },
      orderBy: { createdAt: 'desc' },
    });
    const deliveredAtMs = (deliveredLog?.newValues as any)?.deliveredAt
      ? new Date((deliveredLog!.newValues as any).deliveredAt).getTime()
      : order.updatedAt.getTime();
    const eligibleAtMs = deliveredAtMs + returnWindowDays * 24 * 60 * 60 * 1000;

    if (Date.now() < eligibleAtMs) {
      return { credited: false, reason: 'RETURN_WINDOW_ACTIVE' };
    }

    let customerTargetId = order.userId;
    if (!customerTargetId) {
      const addr = (order.shippingAddress || {}) as any;
      const phone = addr.phone ? String(addr.phone).trim() : '';
      const phoneTail = phone.replace(/\D/g, '').slice(-10);
      const email = addr.email ? String(addr.email).trim().toLowerCase() : '';
      if (phoneTail || email) {
        const candidates = await prisma.user.findMany({
          where: {
            OR: [
              phoneTail ? { phone: { contains: phoneTail } } : undefined,
              email ? { email: { equals: email, mode: 'insensitive' } } : undefined,
            ].filter(Boolean) as any,
          },
          select: { id: true, email: true, phone: true },
          take: 10,
        });
        const { getVerifiedUserContactChannels } = await import('./customer-auth');
        for (const cand of candidates) {
          const verified = await getVerifiedUserContactChannels(cand.id);
          const emailOk = Boolean(
            verified.emailVerified && email && cand.email && cand.email.trim().toLowerCase() === email
          );
          const phoneOk = Boolean(
            verified.phoneVerified && phone && cand.phone && compareIndianPhones(phone, cand.phone)
          );
          if (emailOk || phoneOk) {
            customerTargetId = cand.id;
            break;
          }
        }
      }
    }

    if (!customerTargetId) {
      return { credited: false, reason: 'NO_CUSTOMER_ACCOUNT' };
    }

    const cashbackRatePct = settings.cashbackRatePct ?? 5;
    const cashbackMinOrderPaise = settings.cashbackMinOrderPaise ?? 349900;
    const cashbackBonusPaise = settings.cashbackMaxPerOrderPaise ?? 25000;

    const cashbackPaise = Math.round(order.totalPaise * (cashbackRatePct / 100));
    if (cashbackPaise > 0) {
      await this.creditWallet({
        customerId: customerTargetId,
        amountPaise: cashbackPaise,
        reason: 'ORDER_CASHBACK',
        description: `${cashbackRatePct}% Order Cashback on ${order.orderNumber} (post ${returnWindowDays}-day return window)`,
        orderNumber: order.orderNumber,
        idempotencyKey: `cashback_${order.orderNumber}`,
      });
    }

    if (cashbackBonusPaise > 0 && order.totalPaise >= cashbackMinOrderPaise) {
      await this.creditWallet({
        customerId: customerTargetId,
        amountPaise: cashbackBonusPaise,
        reason: 'MILESTONE_CASHBACK',
        description: `₹${Math.round(cashbackBonusPaise / 100)} Milestone Reward on Order ${order.orderNumber}`,
        orderNumber: order.orderNumber,
        idempotencyKey: `milestone_${order.orderNumber}`,
      });
    }

    const referralAttribution = await prisma.auditLog.findFirst({
      where: { entity: 'ORDER_REFERRAL_ATTRIBUTION', entityId: order.orderNumber },
    });
    const referrerUserId = (referralAttribution?.newValues as any)?.referrerUserId;
    if (referrerUserId && referrerUserId !== customerTargetId) {
      await this.creditWallet({
        customerId: referrerUserId,
        amountPaise: 20000,
        reason: 'REFERRAL_REWARD',
        description: `Referral reward earned after ${order.orderNumber} cleared return window`,
        orderNumber: order.orderNumber,
        idempotencyKey: `ref_referrer_${order.orderNumber}`,
      });
    }

    return { credited: true, cashbackPaise };
  }

  /**
   * Cron sweep: awards cashback & referral bonuses on DELIVERED orders past the return window.
   */
  static async processMatureOrderRewards(): Promise<{
    cashbacksCredited: number;
    referralsCredited: number;
  }> {
    if (!isDatabaseAvailable()) {
      return { cashbacksCredited: 0, referralsCredited: 0 };
    }

    const deliveredOrders = await prisma.order.findMany({
      where: { status: 'DELIVERED' },
      select: { orderNumber: true },
      take: 100,
      orderBy: { updatedAt: 'asc' },
    });

    let cashbacksCredited = 0;
    const referralsCredited = 0;

    for (const o of deliveredOrders) {
      const res = await this.creditOrderCashbackIfEligible(o.orderNumber);
      if (res.credited) {
        cashbacksCredited += 1;
      }
    }

    return { cashbacksCredited, referralsCredited };
  }

  /**
   * Idempotently reverses any cashback or order-linked referral credits when an order is cancelled or refunded.
   * Uses `rev_<creditLedgerId>` unique idempotencyKey + transaction lock so simultaneous/duplicate calls reverse once only.
   */
  static async reverseOrderRewards(orderNumber: string, reason: string): Promise<number> {
    if (!orderNumber || !isDatabaseAvailable()) return 0;

    const cleanOrderNumber = orderNumber.trim();
    const rewardReasons = ['ORDER_CASHBACK', 'MILESTONE_CASHBACK', 'REFERRAL_REWARD'];

    const creditRows = await prisma.walletLedger.findMany({
      where: {
        orderReference: cleanOrderNumber,
        direction: 'CREDIT',
        reason: { in: rewardReasons },
      },
      orderBy: { createdAt: 'asc' },
    });

    let reversedCount = 0;
    for (const credit of creditRows) {
      const revIdemKey = `rev_${credit.id}`;
      try {
        const applied = await prisma.$transaction(async (tx) => {
          await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `wallet_${credit.customerId}`);

          const existingReversal = await tx.walletLedger.findUnique({
            where: { idempotencyKey: revIdemKey },
            select: { id: true },
          });
          if (existingReversal) return false;

          await tx.walletLedger.create({
            data: {
              customerId: credit.customerId,
              userId: credit.userId,
              amountPaise: credit.amountPaise,
              direction: 'DEBIT',
              reason: 'CASHBACK_REVERSAL',
              description: `Reward reversed (${reason}) for Order ${cleanOrderNumber}`,
              orderReference: cleanOrderNumber,
              idempotencyKey: revIdemKey,
            },
          });
          return true;
        });
        if (applied) reversedCount += 1;
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err;
      }
    }

    return reversedCount;
  }
}
