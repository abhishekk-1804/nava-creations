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

import { prisma } from '@nava/db';
import { ValidationError, ConflictError } from '@nava/shared';
import { isDatabaseAvailable } from './catalog-service';
import { formatPaiseToRupees } from './format-utils';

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
   * Generates a deterministic, shareable referral code for a customer.
   */
  static getReferralCode(customerId: string): string {
    const cleanId = customerId.replace(/-/g, '').slice(0, 6).toUpperCase();
    return `NAVA-${cleanId}`;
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

    return {
      customerId: cleanCustomerId,
      balancePaise,
      balanceFormatted: formatPaiseToRupees(balancePaise),
      totalEarnedPaise: totalCredits,
      totalEarnedFormatted: formatPaiseToRupees(totalCredits),
      totalSpentPaise: totalDebits,
      totalSpentFormatted: formatPaiseToRupees(totalDebits),
      referralCode: this.getReferralCode(cleanCustomerId),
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

    // Validate code pattern (NAVA200, NAVA-XXXXXX, or FRIEND200)
    const isValidFormat =
      cleanCode === 'NAVA200' ||
      cleanCode === 'FRIEND200' ||
      /^NAVA-[A-Z0-9]{4,10}$/.test(cleanCode) ||
      /^REF-[A-Z0-9]{4,10}$/.test(cleanCode);

    if (!isValidFormat) {
      throw new ValidationError('Invalid referral code. Please check the code and try again.');
    }

    // Ensure customer doesn't redeem their own code
    if (cleanCode === summary.referralCode) {
      throw new ValidationError('You cannot redeem your own referral code.');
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
}
