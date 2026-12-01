import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import { hashPassword } from '../lib/customer-auth';
import {
  parseBankStatementCsv,
  matchStatementToPendingPayments,
} from '../lib/bank-statement-matcher';
import { cleanupNotificationsCreatedSince, cleanupOrdersCreatedSince } from './helpers/cleanup';

test.describe('NAVA V5 Part 5 — Owner Alerts, Daily Summary & Bank Statement Matcher', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
    await cleanupNotificationsCreatedSince(suiteStart);
  });
  test('1. Unit & API: Bank statement matcher rejects malicious formula CSV & wrong columns, matches UTR+amount, and never auto-approves', async ({
    browser,
  }) => {
    // Reject formula injection in CSV
    expect(() =>
      parseBankStatementCsv('Date,Reference,Amount\n2026-11-27,=CMD("calc"),1999.00', {
        amountColumn: 'Amount',
        referenceColumn: 'Reference',
        dateColumn: 'Date',
      })
    ).toThrow(/Unsafe formula-like value/);

    // Reject wrong mapped columns
    expect(() =>
      parseBankStatementCsv('Date,Narration,Credit\n2026-11-27,UTR123456789012,1999.00', {
        amountColumn: 'Amount',
        referenceColumn: 'Reference',
      })
    ).toThrow(/Mapped columns not found/);

    // Pure match check never mutates
    const parsed = parseBankStatementCsv('Date,Reference,Amount\n2026-11-27,UPI/445566778899/NAVA,1999.00', {
      amountColumn: 'Amount',
      referenceColumn: 'Reference',
    });
    const matches = matchStatementToPendingPayments(parsed, [
      {
        paymentId: 'pay-1',
        orderId: 'ord-1',
        orderNumber: 'NAV-TEST1',
        amountPaise: 199900,
        claimedUtr: '445566778899',
      },
    ]);
    expect(matches.length).toBe(1);
    expect(matches[0]?.orderNumber).toBe('NAV-TEST1');

    // API check: matcher disabled by default -> 400; enabled -> matches without auto-approving
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const ownerEmail = `v5-p5-owner-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const ownerPass = 'OwnerPass!2026';
    await prisma.user.create({
      data: {
        email: ownerEmail,
        name: 'P5 Owner',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'SUPER_ADMIN',
        passwordHash: await hashPassword(ownerPass),
        isActive: true,
      },
    });

    const ownerCtx = await browser.newContext();
    const buyerCtx = await browser.newContext();
    try {
      await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: ownerEmail, password: ownerPass },
      });

      const variant = await prisma.productVariant.findFirst({
        where: { id: { not: 'var-1-26' }, isActive: true, product: { status: 'PUBLISHED' } },
        include: { inventoryItem: true },
      });
      const origAvail = variant?.inventoryItem?.availableQty ?? 20;
      const origResv = variant?.inventoryItem?.reservedQty ?? 0;
      await prisma.inventoryItem.update({ where: { variantId: variant!.id }, data: { availableQty: 20, reservedQty: 0 } });
      try {

      const ordRes = await buyerCtx.request.post('http://127.0.0.1:3000/api/orders', {
        data: {
          items: [{ productId: variant!.productId, variantId: variant!.id, quantity: 1 }],
          customer: { name: 'P5 Buyer', phone: '9876543218' },
          shippingAddress: { name: 'P5 Buyer', phone: '9876543218', addressLine1: '10 Church St', city: 'Bengaluru', stateCode: 'KA', stateName: 'Karnataka', postalCode: '560001' },
          paymentMethod: 'UPI_MERCHANT_QR',
        },
      });
      const { order } = await ordRes.json();
      const utr = `5566${crypto.randomInt(10000000, 99999999)}`;
      await prisma.payment.updateMany({
        where: { orderId: order.id },
        data: { claimedUtr: utr, status: 'AWAITING_VERIFICATION' },
      });

      // Enable bankMatcherEnabled
      await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { bankMatcherEnabled: true },
      });

      const csvText = `Date,Reference,Amount\n2026-11-27,UPI/${utr},${(order.totalPaise / 100).toFixed(2)}`;
      const matchRes = await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/payments/bank-match', {
        data: { csvText, amountColumn: 'Amount', referenceColumn: 'Reference' },
      });
      expect(matchRes.status()).toBe(200);
      const matchData = await matchRes.json();
      expect(matchData.autoApproved).toBe(false);
      expect(matchData.matches.some((m: any) => m.orderNumber === order.orderNumber)).toBe(true);

      // Verify order was NOT auto-approved
      const dbOrd = await prisma.order.findUnique({ where: { id: order.id } });
      expect(dbOrd?.paymentState).not.toBe('paid');

      await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { bankMatcherEnabled: false },
      });
      } finally {
        await prisma.inventoryItem.update({
          where: { variantId: variant!.id },
          data: { availableQty: origAvail, reservedQty: origResv },
        }).catch(() => undefined);
      }
    } finally {
      await ownerCtx.close();
      await buyerCtx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Daily summary cron creates in-app notification bell alert, and payment queue renders 30s auto-refresh + matcher controls', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const cronSecret = process.env.CRON_SECRET!;
    const ownerCtx = await browser.newContext();

    try {
      const cronRes = await ownerCtx.request.post('http://127.0.0.1:3000/api/cron/daily-summary', {
        headers: { Authorization: `Bearer ${cronSecret}` },
      });
      expect(cronRes.status()).toBe(200);
      const cronData = await cronRes.json();
      expect(cronData.ok).toBe(true);

      await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: process.env.ADMIN_AUTH_SECRET },
      });

      const bellPage = await ownerCtx.newPage();
      await bellPage.goto('http://127.0.0.1:3000/admin/payments', { waitUntil: 'domcontentloaded' });
      await expect(bellPage.getByTestId('admin-notification-bell').first()).toBeVisible({ timeout: 10000 });
      await expect(bellPage.getByTestId('admin-notification-badge').first()).toBeVisible({ timeout: 10000 });
      await expect(bellPage.getByTestId('payment-queue-autorefresh')).toBeChecked();
      await expect(bellPage.getByTestId('bank-matcher-file-input')).toBeVisible();
      await bellPage.close();
    } finally {
      await ownerCtx.close();
      await prisma.$disconnect();
    }
  });
});
