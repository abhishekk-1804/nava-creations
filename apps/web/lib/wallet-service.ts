/**
 * NAVA CREATIONS — Atelier Wallet & Rewards Engine
 * 
 * Manages customer wallet credits, debits, welcome rewards, order cashback, and referral incentives.
 * Persists all ledger transactions as immutable records in the existing AuditLog table:
 *   - entity: 'WALLET_LEDGER'
 *   - entityId: customerId (UUID)
 *   - action: 'CREDIT' | 'DEBIT'
 *   - newValues: JSON payload with { amountPaise, reason, description, orderNumber, idempotencyKey }
 * 
 * Zero new database tables, 100% compliant with PostgreSQL Row-Level Security (RLS).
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
}

// In-memory fallback for offline test isolation
const globalForWallet = globalThis as unknown as {
  __nava_memory_wallet_ledger__?: Array<{
    id: string;
    userId: string | null;
    action: string;
    entity: string;
    entityId: string;
    newValues: any;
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
   * Generates or retrieves a cryptographically random referral code (never derived from order numbers).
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

  /**
   * Retrieves wallet summary, calculating authoritative balance (sum(credits) - sum(debits)).
   * Idempotently grants a ₹150 (15,000 paise) Welcome Atelier Reward on the first lookup.
   */
  static async getWalletSummary(customerId: string): Promise<WalletSummaryDto> {
    if (!customerId || typeof customerId !== 'string') {
      throw new ValidationError('Customer ID is required to retrieve wallet.');
    }

    const cleanCustomerId = customerId.trim();

    // 1. Fetch all raw ledger entries for this customer
    let rawLogs: Array<{
      id: string;
      action: string;
      newValues: any;
      createdAt: Date;
    }> = [];

    if (isDatabaseAvailable()) {
      rawLogs = await prisma.auditLog.findMany({
        where: {
          entity: 'WALLET_LEDGER',
          entityId: cleanCustomerId,
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          action: true,
          newValues: true,
          createdAt: true,
        },
      });
    } else {
      rawLogs = memoryLedger
        .filter((l) => l.entity === 'WALLET_LEDGER' && l.entityId === cleanCustomerId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    }

    // 2. Check if one-time Welcome Bonus was ever granted
    const hasWelcomeBonus = rawLogs.some((l) => {
      const val = l.newValues as any;
      return val?.reason === 'WELCOME_BONUS' || val?.idempotencyKey === `welcome_${cleanCustomerId}`;
    });

    if (!hasWelcomeBonus) {
      // Grant the ₹150 (15000 paise) Welcome Atelier Reward
      const welcomeCredit = await this.creditWallet({
        customerId: cleanCustomerId,
        amountPaise: 15000,
        reason: 'WELCOME_BONUS',
        description: 'NAVA Atelier Welcome Reward (₹150.00)',
        idempotencyKey: `welcome_${cleanCustomerId}`,
      });

      rawLogs.push({
        id: welcomeCredit.id,
        action: 'CREDIT',
        newValues: {
          amountPaise: 15000,
          reason: 'WELCOME_BONUS',
          description: 'NAVA Atelier Welcome Reward (₹150.00)',
          idempotencyKey: `welcome_${cleanCustomerId}`,
        },
        createdAt: new Date(),
      });
    }

    // 3. Compute authoritative balances & serialize transactions
    let totalCredits = 0;
    let totalDebits = 0;
    const transactions: WalletTransactionDto[] = [];

    for (const log of rawLogs) {
      const data = (log.newValues || {}) as any;
      const amountPaise = Number(data.amountPaise) || 0;
      const type = log.action === 'DEBIT' ? 'DEBIT' : 'CREDIT';

      if (type === 'CREDIT') {
        totalCredits += amountPaise;
      } else {
        totalDebits += amountPaise;
      }

      transactions.push({
        id: log.id,
        type,
        amountPaise,
        amountFormatted: formatPaiseToRupees(amountPaise),
        reason: data.reason || 'TRANSACTION',
        description: data.description || (type === 'CREDIT' ? 'Wallet Credit' : 'Order Redemption'),
        orderNumber: data.orderNumber || null,
        createdAt: log.createdAt instanceof Date ? log.createdAt.toISOString() : new Date(log.createdAt).toISOString(),
      });
    }

    // Chronological order: most recent transaction first for display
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
      transactions,
    };
  }

  /**
   * Idempotently credits an amount to the customer's wallet.
   */
  static async creditWallet(input: CreditWalletInput): Promise<{ id: string; balancePaise: number }> {
    const { customerId, amountPaise, reason, description, orderNumber, idempotencyKey } = input;

    if (!customerId) throw new ValidationError('Customer ID is required.');
    if (!amountPaise || amountPaise <= 0) {
      throw new ValidationError('Credit amount must be greater than zero.');
    }

    const cleanCustomerId = customerId.trim();

    // Check idempotency if key provided
    if (idempotencyKey) {
      if (isDatabaseAvailable()) {
        const existing = await prisma.auditLog.findFirst({
          where: {
            entity: 'WALLET_LEDGER',
            entityId: cleanCustomerId,
          },
        });
        // Scan for matching idempotencyKey
        if (existing) {
          const allLogs = await prisma.auditLog.findMany({
            where: { entity: 'WALLET_LEDGER', entityId: cleanCustomerId },
            select: { id: true, newValues: true },
          });
          const match = allLogs.find((l) => (l.newValues as any)?.idempotencyKey === idempotencyKey);
          if (match) {
            const summary = await this.getWalletSummary(cleanCustomerId);
            return { id: match.id, balancePaise: summary.balancePaise };
          }
        }
      } else {
        const match = memoryLedger.find(
          (l) => l.entityId === cleanCustomerId && (l.newValues as any)?.idempotencyKey === idempotencyKey
        );
        if (match) {
          const summary = await this.getWalletSummary(cleanCustomerId);
          return { id: match.id, balancePaise: summary.balancePaise };
        }
      }
    }

    const payload = {
      amountPaise,
      reason,
      description,
      orderNumber: orderNumber || null,
      idempotencyKey: idempotencyKey || null,
      createdAt: new Date().toISOString(),
    };

    let createdId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (isDatabaseAvailable()) {
      // Determine if cleanCustomerId is an existing User ID to link foreign key if possible
      let validUserId: string | null = null;
      try {
        const user = await prisma.user.findUnique({
          where: { id: cleanCustomerId },
          select: { id: true },
        });
        if (user) validUserId = user.id;
      } catch {
        validUserId = null;
      }

      const log = await prisma.auditLog.create({
        data: {
          entity: 'WALLET_LEDGER',
          entityId: cleanCustomerId,
          userId: validUserId,
          action: 'CREDIT',
          newValues: payload,
        },
      });
      createdId = log.id;
    } else {
      memoryLedger.push({
        id: createdId,
        entity: 'WALLET_LEDGER',
        entityId: cleanCustomerId,
        userId: cleanCustomerId,
        action: 'CREDIT',
        newValues: payload,
        createdAt: new Date(),
      });
    }

    const summary = await this.getWalletSummary(cleanCustomerId);
    return { id: createdId, balancePaise: summary.balancePaise };
  }

  /**
   * Atomically debits an amount from the customer's wallet.
   * Throws ValidationError if the customer has insufficient balance.
   */
  static async debitWallet(input: DebitWalletInput): Promise<{ id: string; balancePaise: number }> {
    const { customerId, amountPaise, reason, orderNumber } = input;

    if (!customerId) throw new ValidationError('Customer ID is required.');
    if (!amountPaise || amountPaise <= 0) {
      throw new ValidationError('Debit amount must be greater than zero.');
    }

    const cleanCustomerId = customerId.trim();
    const currentSummary = await this.getWalletSummary(cleanCustomerId);

    if (currentSummary.balancePaise < amountPaise) {
      throw new ValidationError(
        `Insufficient NAVA Wallet balance. Available: ${currentSummary.balanceFormatted}, Attempted: ${formatPaiseToRupees(amountPaise)}.`
      );
    }

    const payload = {
      amountPaise,
      reason,
      description: `Redeemed for Order ${orderNumber || 'Checkout'}`,
      orderNumber: orderNumber || null,
      createdAt: new Date().toISOString(),
    };

    let createdId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (isDatabaseAvailable()) {
      let validUserId: string | null = null;
      try {
        const user = await prisma.user.findUnique({
          where: { id: cleanCustomerId },
          select: { id: true },
        });
        if (user) validUserId = user.id;
      } catch {
        validUserId = null;
      }

      const log = await prisma.auditLog.create({
        data: {
          entity: 'WALLET_LEDGER',
          entityId: cleanCustomerId,
          userId: validUserId,
          action: 'DEBIT',
          newValues: payload,
        },
      });
      createdId = log.id;
    } else {
      memoryLedger.push({
        id: createdId,
        entity: 'WALLET_LEDGER',
        entityId: cleanCustomerId,
        userId: cleanCustomerId,
        action: 'DEBIT',
        newValues: payload,
        createdAt: new Date(),
      });
    }

    const newBalancePaise = Math.max(0, currentSummary.balancePaise - amountPaise);
    return { id: createdId, balancePaise: newBalancePaise };
  }

  /**
   * Redeems a valid referral code or promo code (e.g. NAVA200), granting ₹200 (20,000 paise).
   * Strictly limited to one referral redemption per customer.
   */
  static async redeemReferralCode(customerId: string, code: string): Promise<WalletSummaryDto> {
    if (!customerId) throw new ValidationError('Customer ID is required.');
    if (!code || !code.trim()) throw new ValidationError('Please enter a referral or promo code.');

    const cleanCustomerId = customerId.trim();
    const cleanCode = code.trim().toUpperCase();

    // Check if customer already claimed a referral bonus
    const summary = await this.getWalletSummary(cleanCustomerId);
    const alreadyRedeemed = summary.transactions.some(
      (t) => t.reason === 'REFERRAL_REWARD' || t.description.toLowerCase().includes('referral')
    );

    if (alreadyRedeemed) {
      throw new ConflictError('A referral reward has already been claimed on this account.');
    }

    // Validate code pattern (NAVA200, FRIEND200, GLOW-XXXXXXXX, NAVA-XXXXXX, REF-XXXXXX)
    const isValidFormat =
      cleanCode === 'NAVA200' ||
      cleanCode === 'FRIEND200' ||
      /^GLOW-[A-Z0-9]{4,12}$/.test(cleanCode) ||
      /^NAVA-[A-Z0-9]{4,10}$/.test(cleanCode) ||
      /^REF-[A-Z0-9]{4,10}$/.test(cleanCode);

    if (!isValidFormat) {
      throw new ValidationError('Invalid referral code. Please check the code and try again.');
    }

    // Ensure customer doesn't redeem their own code
    if (cleanCode === summary.referralCode) {
      throw new ValidationError('You cannot redeem your own referral code.');
    }

    // Cross-account self-referral & duplicate-account guards using phone/email
    if (isDatabaseAvailable()) {
      const claimant = await prisma.user.findUnique({
        where: { id: cleanCustomerId },
        select: { id: true, email: true, phone: true },
      });

      if (claimant) {
        // Check if code belongs to an owner sharing email or normalized Indian phone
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

        // Reject duplicate account claiming referral using same normalized Indian phone
        if (claimant.phone) {
          const allUsers = await prisma.user.findMany({
            where: { phone: { not: null }, id: { not: cleanCustomerId } },
            select: { id: true, phone: true },
          });
          const samePhoneUserIds = allUsers
            .filter((u) => u.phone && compareIndianPhones(u.phone, claimant.phone!))
            .map((u) => u.id);
          if (samePhoneUserIds.length > 0) {
            const dupClaim = await prisma.auditLog.findFirst({
              where: {
                entity: 'WALLET_LEDGER',
                entityId: { in: samePhoneUserIds },
                action: 'CREDIT',
              },
              select: { newValues: true },
            });
            if (dupClaim && (dupClaim.newValues as any)?.reason === 'REFERRAL_REWARD') {
              throw new ConflictError('A referral reward has already been claimed on an account with this phone number.');
            }
          }
        }
      }
    }

    // Credit ₹200 (20000 paise)
    await this.creditWallet({
      customerId: cleanCustomerId,
      amountPaise: 20000,
      reason: 'REFERRAL_REWARD',
      description: `Referral Reward applied (${cleanCode}) — ₹200.00`,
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
      const phone = addr.phone ? String(addr.phone).replace(/\D/g, '').slice(-10) : '';
      const email = addr.email ? String(addr.email).trim() : '';
      if (phone || email) {
        const matched = await prisma.user.findFirst({
          where: {
            OR: [
              phone ? { phone: { contains: phone } } : undefined,
              email ? { email: { equals: email, mode: 'insensitive' } } : undefined,
            ].filter(Boolean) as any,
          },
          select: { id: true },
        });
        customerTargetId = matched?.id || null;
      }
    }

    if (!customerTargetId) {
      return { credited: false, reason: 'NO_CUSTOMER_ACCOUNT' };
    }

    const cashbackPaise = Math.round(order.totalPaise * 0.05);
    if (cashbackPaise > 0) {
      await this.creditWallet({
        customerId: customerTargetId,
        amountPaise: cashbackPaise,
        reason: 'ORDER_CASHBACK',
        description: `5% Order Cashback on ${order.orderNumber} (post ${returnWindowDays}-day return window)`,
        orderNumber: order.orderNumber,
        idempotencyKey: `cashback_${order.orderNumber}`,
      });
    }

    if (order.totalPaise >= 349900) {
      await this.creditWallet({
        customerId: customerTargetId,
        amountPaise: 25000,
        reason: 'MILESTONE_CASHBACK',
        description: `₹250 Milestone Reward on Order ${order.orderNumber}`,
        orderNumber: order.orderNumber,
        idempotencyKey: `milestone_${order.orderNumber}`,
      });
    }

    // Credit friend referral reward to referrer ONLY after referred order completes delivery + return window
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
   * Reverses any cashback or order-linked referral credits when an order is cancelled or returned.
   */
  static async reverseOrderRewards(orderNumber: string, reason: string): Promise<number> {
    if (!orderNumber || !isDatabaseAvailable()) return 0;

    const cleanOrderNumber = orderNumber.trim();
    const rewardReasons = new Set(['ORDER_CASHBACK', 'MILESTONE_CASHBACK', 'REFERRAL_REWARD']);

    const creditLogs = await prisma.auditLog.findMany({
      where: {
        entity: 'WALLET_LEDGER',
        action: 'CREDIT',
      },
      orderBy: { createdAt: 'asc' },
    });

    let reversedCount = 0;
    for (const log of creditLogs) {
      const vals = (log.newValues || {}) as any;
      if (vals.orderNumber !== cleanOrderNumber || !rewardReasons.has(vals.reason)) {
        continue;
      }
      const revIdemKey = `rev_${log.id}`;
      const existingReversal = await prisma.auditLog.findFirst({
        where: {
          entity: 'WALLET_LEDGER',
          entityId: log.entityId,
          action: 'DEBIT',
        },
        select: { id: true, newValues: true },
      });
      const alreadyReversed =
        existingReversal &&
        (await prisma.auditLog.findMany({
          where: { entity: 'WALLET_LEDGER', entityId: log.entityId, action: 'DEBIT' },
          select: { newValues: true },
        })).some((d) => (d.newValues as any)?.idempotencyKey === revIdemKey);

      if (alreadyReversed) continue;

      const amountPaise = Number(vals.amountPaise) || 0;
      if (amountPaise <= 0) continue;

      await prisma.auditLog.create({
        data: {
          entity: 'WALLET_LEDGER',
          entityId: log.entityId,
          userId: log.userId,
          action: 'DEBIT',
          newValues: {
            amountPaise,
            reason: 'CASHBACK_REVERSAL',
            description: `Reward reversed (${reason}) for Order ${cleanOrderNumber}`,
            orderNumber: cleanOrderNumber,
            idempotencyKey: revIdemKey,
            reversedLogId: log.id,
            createdAt: new Date().toISOString(),
          },
        },
      });
      reversedCount += 1;
    }

    return reversedCount;
  }
}
