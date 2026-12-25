import crypto from 'node:crypto';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import { OwnerAlertsService } from '../lib/owner-alerts-service';
import { generateOrderReceiptPdf, type OrderDocumentSnapshot } from '../lib/order-pdf-generator';
import { cleanupTestOrders } from './helpers/cleanup';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadEnvTest, verifyTestDatabaseSafeguards } = require(path.resolve(__dirname, '../../../scripts/test-db-guard'));
verifyTestDatabaseSafeguards();
Object.assign(process.env, loadEnvTest());

const prisma = new PrismaClient();
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const CRON_SECRET = process.env.CRON_SECRET || '';

function makeMinimalSnapshot(buyerName: string, city: string): OrderDocumentSnapshot {
  return {
    schemaVersion: 1,
    documentType: 'ORDER_RECEIPT',
    documentNumber: 'RCPT-NAV-FONT01',
    orderNumber: 'NAV-FONT01',
    title: 'Order Receipt',
    subtitle: 'Handcrafted Atelier Order Receipt',
    footerNote: 'Thank you for choosing NAVA Creations.',
    isTaxInvoice: false,
    isInterState: false,
    financialYear: null,
    issuedAtIso: new Date('2026-12-25T04:00:00Z').toISOString(),
    issuedAtIst: '25 Dec 2026, 09:30 am IST',
    seller: {
      studioName: 'NAVA Creations',
      studioAddress: 'Bengaluru, Karnataka, India',
      studioCity: 'Bengaluru',
      studioState: 'Karnataka',
      originStateCode: '29',
      contactPhone: '+91 72046 28513',
      gstStatus: 'none',
      gstin: null,
      taxMode: 'UNREGISTERED',
      taxInvoiceCaConfirmed: false,
    },
    buyer: {
      name: buyerName,
      phone: '9845012345',
      email: null,
      addressLine1: '10 Residency Road',
      addressLine2: null,
      city,
      stateName: 'Karnataka',
      stateCode: '29',
      postalCode: '560025',
      companyName: null,
      gstin: null,
    },
    items: [
      {
        title: 'Kundan Bridal Bangle',
        sku: 'NAV-KDN-210',
        bangleSize: '2.10',
        hsnCode: null,
        quantity: 1,
        unitPricePaise: 349900,
        lineTotalPaise: 349900,
        discountPaise: 0,
        taxablePaise: 349900,
        taxRatePercent: 0,
        cgstPaise: 0,
        sgstPaise: 0,
        igstPaise: 0,
      },
    ],
    totals: {
      subtotalPaise: 349900,
      discountPaise: 0,
      shippingPaise: 0,
      codFeePaise: 0,
      taxableSubtotalPaise: 349900,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      grandTotalPaise: 349900,
    },
    payment: {
      method: 'UPI_MERCHANT_QR',
      methodLabel: 'UPI Payment',
      paymentStatus: 'VERIFIED',
      maskedPaymentRef: '••••••••1234',
      verifiedAtIst: '25 Dec 2026, 09:30 am IST',
    },
    fulfilment: { courierName: null, courierAwb: null },
    gifting: { giftWrap: false, giftMessage: null, hidePriceOnPackingSlip: false },
    creditNote: null,
  };
}

test.describe('V5 Pre-RC2 Hardening — Reconciliation Sweep, Phone Hydration, Telegram Redaction, Quiet Hours, Read-Time Expiry & Font Fallback', () => {
  const createdOrders: string[] = [];
  const createdEnquiryNums: string[] = [];
  const createdNotifIds: string[] = [];
  const createdNotifKeys: string[] = [];
  const createdDeliveryKeysPrefix: string[] = [];
  const stockToRestore: Array<{ variantId: string; availableQty: number }> = [];

  test.afterAll(async () => {
    await cleanupTestOrders(createdOrders);
    if (createdEnquiryNums.length > 0) {
      await prisma.enquiry.deleteMany({ where: { enquiryNumber: { in: createdEnquiryNums } } }).catch(() => {});
    }
    if (createdNotifIds.length > 0) {
      await prisma.adminNotification.deleteMany({ where: { id: { in: createdNotifIds } } }).catch(() => {});
    }
    if (createdNotifKeys.length > 0) {
      await prisma.adminNotification.deleteMany({ where: { eventKey: { in: createdNotifKeys } } }).catch(() => {});
    }
    for (const p of createdDeliveryKeysPrefix) {
      await prisma.notificationDelivery
        .deleteMany({ where: { idempotencyKey: { startsWith: p } } })
        .catch(() => {});
    }
    for (const s of stockToRestore) {
      await prisma.inventoryItem
        .update({ where: { variantId: s.variantId }, data: { availableQty: s.availableQty } })
        .catch(() => {});
    }
    await prisma.$disconnect();
  });

  test('1. Owner-alert reconciliation sweep catches >2m <24h missing alerts idempotently and skips <2m or >24h rows', async ({
    request,
  }) => {
    const suffix = `${Date.now()}`;
    const inv24 = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
    if (inv24) stockToRestore.push({ variantId: 'var-1-24', availableQty: inv24.availableQty });

    // Create UPI order + submit UTR
    const createRes = await request.post(`${BASE}/api/orders`, {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Sweep Tester', phone: `9845${suffix.slice(-6)}`, email: `sweep.${suffix}@example.in` },
        shippingAddress: {
          name: 'Sweep Tester',
          phone: `9845${suffix.slice(-6)}`,
          email: `sweep.${suffix}@example.in`,
          addressLine1: '20 Church Street',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560001',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(createRes.status()).toBe(201);
    const orderNum = (await createRes.json()).order.orderNumber as string;
    const apiCookie = (createRes.headers()['set-cookie'] || '').match(new RegExp(`nava_order_${orderNum}=([^;]+)`))?.[1] || '';
    createdOrders.push(orderNum);

    const rawUtr = `445566${suffix.slice(-6)}`;
    const utrRes = await request.post(`${BASE}/api/orders/${orderNum}/submit-utr`, {
      headers: { Cookie: `nava_order_${orderNum}=${apiCookie}` },
      data: { claimedUtr: rawUtr },
    });
    expect(utrRes.ok()).toBe(true);

    const dbOrder = await prisma.order.findUnique({ where: { orderNumber: orderNum }, include: { payments: true } });
    const payId = dbOrder!.payments[0]!.id;
    const expectedOrderKey = `OWNER:UTR_SUBMITTED:${dbOrder!.id}:${payId}:${rawUtr.slice(-4)}`;
    createdNotifKeys.push(expectedOrderKey);

    // Delete post-commit OWNER alert rows to simulate crash before live alert
    await prisma.notificationDelivery.deleteMany({
      where: { orderNumber: orderNum, recipientType: 'OWNER' },
    });
    await prisma.adminNotification.deleteMany({
      where: { eventKey: expectedOrderKey },
    });

    // Too fresh (< 2 min): claimSubmittedAt = 30s ago -> MUST NOT be swept
    await prisma.payment.update({
      where: { id: payId },
      data: { claimSubmittedAt: new Date(Date.now() - 30 * 1000) },
    });
    await OwnerAlertsService.reconcileMissingOwnerAlerts();
    expect(
      await prisma.notificationDelivery.count({
        where: { recipientType: 'OWNER', idempotencyKey: { startsWith: `owner:${expectedOrderKey}:` } },
      })
    ).toBe(0);

    // Too old (> 24h): claimSubmittedAt = 26h ago -> MUST NOT be swept
    await prisma.payment.update({
      where: { id: payId },
      data: { claimSubmittedAt: new Date(Date.now() - 26 * 60 * 60 * 1000) },
    });
    await OwnerAlertsService.reconcileMissingOwnerAlerts();
    expect(
      await prisma.notificationDelivery.count({
        where: { recipientType: 'OWNER', idempotencyKey: { startsWith: `owner:${expectedOrderKey}:` } },
      })
    ).toBe(0);

    // Eligible window (10m ago) + create matching eligible enquiry + too-fresh & too-old enquiries
    const enqEligibleNum = `ENQ-SWEEP-OK-${suffix.slice(-5)}`;
    const enqFreshNum = `ENQ-SWEEP-NEW-${suffix.slice(-5)}`;
    const enqOldNum = `ENQ-SWEEP-OLD-${suffix.slice(-5)}`;
    createdEnquiryNums.push(enqEligibleNum, enqFreshNum, enqOldNum);
    createdNotifKeys.push(`OWNER:NEW_ENQUIRY:${enqEligibleNum}`, `OWNER:NEW_ENQUIRY:${enqFreshNum}`, `OWNER:NEW_ENQUIRY:${enqOldNum}`);
    createdDeliveryKeysPrefix.push(
      `owner:OWNER:NEW_ENQUIRY:${enqEligibleNum}:`,
      `owner:OWNER:NEW_ENQUIRY:${enqFreshNum}:`,
      `owner:OWNER:NEW_ENQUIRY:${enqOldNum}:`
    );

    await prisma.enquiry.createMany({
      data: [
        {
          enquiryNumber: enqEligibleNum,
          name: 'Eligible Enquiry',
          phone: '9845000111',
          eventType: 'Bridal',
          notes: 'Need bridal set quote',
          city: 'Bengaluru',
          status: 'NEW',
          isTest: false,
          createdAt: new Date(Date.now() - 10 * 60 * 1000),
        },
        {
          enquiryNumber: enqFreshNum,
          name: 'Fresh Enquiry',
          phone: '9845000222',
          eventType: 'Bridal',
          notes: 'Fresh enquiry under 2 min',
          status: 'NEW',
          isTest: false,
          createdAt: new Date(Date.now() - 30 * 1000),
        },
        {
          enquiryNumber: enqOldNum,
          name: 'Old Enquiry',
          phone: '9845000333',
          eventType: 'Bridal',
          notes: 'Old enquiry over 24h',
          status: 'NEW',
          isTest: false,
          createdAt: new Date(Date.now() - 26 * 60 * 60 * 1000),
        },
      ],
    });
    await prisma.payment.update({
      where: { id: payId },
      data: { claimSubmittedAt: new Date(Date.now() - 10 * 60 * 1000) },
    });

    // Temporarily isolate any pre-existing NEW_ENQUIRY bell alerts from the last 15 min
    // (restored in finally) so the 5/15m bell anti-spam limiter does not fold enqEligibleNum
    // during full-suite runs while still enforcing the exact AdminNotification + Telegram checks.
    const priorRecentEnqNotifs = await prisma.adminNotification.findMany({
      where: {
        eventType: 'NEW_ENQUIRY',
        isTest: false,
        createdAt: { gte: new Date(Date.now() - 15 * 60 * 1000) },
      },
      select: { id: true },
    });
    const priorRecentEnqIds = priorRecentEnqNotifs.map((r) => r.id);
    try {
      if (priorRecentEnqIds.length > 0) {
        await prisma.adminNotification.updateMany({
          where: { id: { in: priorRecentEnqIds } },
          data: { isTest: true },
        });
      }

      // Call notification cron worker TWICE -> exactly 1 alert set per eligible item, 0 for fresh/old
      const r1 = await request.post(`${BASE}/api/cron/process-notifications`, {
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      });
      expect(r1.status()).toBe(200);
      const r2 = await request.post(`${BASE}/api/cron/process-notifications`, {
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      });
      expect(r2.status()).toBe(200);

      expect(
        await prisma.adminNotification.count({ where: { eventKey: expectedOrderKey } })
      ).toBe(1);
      expect(
        await prisma.notificationDelivery.count({
          where: { recipientType: 'OWNER', channel: 'TELEGRAM', idempotencyKey: { startsWith: `owner:${expectedOrderKey}:` } },
        })
      ).toBe(1);
      expect(
        await prisma.adminNotification.count({ where: { eventKey: `OWNER:NEW_ENQUIRY:${enqEligibleNum}` } })
      ).toBe(1);
      expect(
        await prisma.notificationDelivery.count({
          where: {
            recipientType: 'OWNER',
            channel: 'TELEGRAM',
            idempotencyKey: { startsWith: `owner:OWNER:NEW_ENQUIRY:${enqEligibleNum}:` },
          },
        })
      ).toBe(1);
      expect(
        await prisma.adminNotification.count({ where: { eventKey: `OWNER:NEW_ENQUIRY:${enqFreshNum}` } })
      ).toBe(0);
      expect(
        await prisma.adminNotification.count({ where: { eventKey: `OWNER:NEW_ENQUIRY:${enqOldNum}` } })
      ).toBe(0);
    } finally {
      if (priorRecentEnqIds.length > 0) {
        await prisma.adminNotification
          .updateMany({ where: { id: { in: priorRecentEnqIds } }, data: { isTest: false } })
          .catch(() => {});
      }
    }
  });

  test('2. Telegram token and raw API URL redaction across logger, DB columns, and /admin Delivery Health card', async ({
    browser,
    request,
  }) => {
    const fakeToken = '123456789:TEST_SECRET_TOKEN_XYZ_999';
    const rawUrl = `https://api.telegram.org/bot${fakeToken}/sendMessage`;
    const eventKey = `OWNER:REDACT_TEST:${crypto.randomBytes(4).toString('hex')}`;
    createdDeliveryKeysPrefix.push(`owner:${eventKey}:`);

    const capturedLogs: string[] = [];
    const tgRes = await OwnerAlertsService.sendTelegramOwnerAlert({
      event: 'UTR_SUBMITTED',
      eventKey,
      orderNumber: `NAV-REDACT-${eventKey.slice(-6)}`,
      html: '<b>[URGENT] Redaction Test</b>',
      plainPreview: '[URGENT] Redaction Test',
      bypassCapture: true,
      telegramConfigOverride: { configured: true, botToken: fakeToken, chatIds: ['987654321'] },
      fetchImpl: async () => {
        throw new Error(`network failure contacting ${rawUrl}`, {
          cause: new Error(`connect ECONNRESET ${rawUrl}`),
        });
      },
      logger: (line) => capturedLogs.push(line),
    });

    expect(tgRes.status).toBe('FAILED');
    expect(capturedLogs.join('\n')).not.toContain(fakeToken);
    expect(capturedLogs.join('\n')).not.toContain('TEST_SECRET_TOKEN_XYZ_999');
    expect(capturedLogs.join('\n')).not.toContain('api.telegram.org/bot');

    const dbRows = await prisma.notificationDelivery.findMany({
      where: { idempotencyKey: { startsWith: `owner:${eventKey}:` } },
    });
    expect(dbRows.length).toBe(1);
    const serialized = JSON.stringify(dbRows[0]);
    expect(serialized).not.toContain(fakeToken);
    expect(serialized).not.toContain('TEST_SECRET_TOKEN_XYZ_999');
    expect(serialized).not.toContain('api.telegram.org/bot');

    // Confirm /admin Delivery Health card shows no secret either
    const authRes = await request.post(`${BASE}/api/admin/auth`, {
      data: { secretKey: process.env.ADMIN_AUTH_SECRET || '' },
    });
    expect(authRes.status()).toBe(200);
    const adminCookie = (authRes.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1] || '';
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      await ctx.addCookies([{ name: 'nava_admin_session', value: adminCookie, url: BASE }]);
      const page = await ctx.newPage();
      await page.goto(`${BASE}/admin`, { waitUntil: 'load' });
      const cardText = await page.getByRole('main').getByTestId('dashboard-delivery-health-card').innerText();
      expect(cardText).not.toContain(fakeToken);
      expect(cardText).not.toContain('TEST_SECRET_TOKEN_XYZ_999');
      expect(cardText).not.toContain('api.telegram.org');
    } finally {
      await ctx.close();
    }
  });

  test('3. Quiet hours keep NORMAL alerts on the Admin Bell & Daily Summary while suppressing external push (injected clock)', async () => {
    const key = `OWNER:QUIET_TEST:${Date.now()}`;
    createdNotifKeys.push(key);
    createdDeliveryKeysPrefix.push(`owner:${key}:`);

    // 2026-12-25T18:00:00Z === 2026-12-25 23:30 IST (inside default 22:00–07:00 IST quiet hours)
    const quietNow = new Date('2026-12-25T18:00:00Z');
    const res = await OwnerAlertsService.sendOwnerAlert({
      event: 'NEW_ENQUIRY',
      eventKey: key,
      subject: 'Overnight Bridal Enquiry Check',
      message: 'Submitted during quiet hours.',
      linkUrl: '/admin/enquiries',
      now: quietNow,
    });
    expect(res.deliveryStatus).toBe('QUEUED_QUIET_HOURS');
    if (res.id) createdNotifIds.push(res.id);

    const bellRow = await prisma.adminNotification.findFirst({ where: { eventKey: key } });
    expect(bellRow).toBeTruthy();

    const deliveryRow = await prisma.notificationDelivery.findFirst({
      where: { idempotencyKey: { startsWith: `owner:${key}:` } },
    });
    expect(deliveryRow?.status).toBe('QUEUED_QUIET_HOURS');

    const summary = await OwnerAlertsService.buildDailySummary(new Date(Date.now() + 60_000));
    expect(summary.quietHoursHeldAlerts).toBeGreaterThanOrEqual(1);
    expect(summary.quietHoursAlertTitles.join(' ')).toContain('Overnight Bridal Enquiry Check');
  });

  test('4. Checkout phone draft/profile hydration never doubles typed digits, rejects >10 digits, and API enforces strict India phone', async ({
    browser,
    request,
  }) => {
    // Server API rejects doubled phone and invalid leading digit
    for (const badPhone of ['98110599719811059971', '5123456789']) {
      const badOrderRes = await request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ variantId: 'var-1-24', quantity: 1 }],
          customer: { name: 'Bad Phone Test', phone: badPhone },
          shippingAddress: {
            name: 'Bad Phone Test',
            phone: badPhone,
            addressLine1: '10 Residency Road',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560025',
          },
          paymentMethod: 'UPI_MERCHANT_QR',
        },
      });
      expect(badOrderRes.status()).toBe(422);
    }

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      // Seed checkout draft before navigating
      await ctx.addInitScript(() => {
        try {
          window.localStorage.setItem(
            'nava_checkout_draft_v1',
            JSON.stringify({ name: 'Draft Patron', phone: '9845099988', city: 'Bengaluru' })
          );
        } catch {}
      });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/products/ruby-jadau-bridal-chuda`);
      await page.click('button:has-text("Add to Bag")');
      await expect(page.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });
      await page.goto(`${BASE}/checkout`, { waitUntil: 'domcontentloaded' });

      const phoneInput = page.locator('#checkout-phone');
      await expect(phoneInput).toBeVisible();
      // Type valid number immediately -> dirty tracking ensures draft/profile hydration never doubles it
      await phoneInput.fill('9111111111');
      await page.waitForLoadState('networkidle');
      await expect(phoneInput).toHaveValue('9111111111');

      // Enter >10 digits -> clear inline error shown on blur
      await phoneInput.fill('98110599719811059971');
      await phoneInput.blur();
      await expect(page.getByText(/10-digit Indian mobile/i)).toBeVisible();
    } finally {
      await ctx.close();
    }
  });

  test('5. Read-time 10-minute hold expiry BEFORE cron runs & Late (Post-Hold) UTR accepted without auto-pay + unreadable regional font falls back cleanly', async ({
    request,
  }) => {
    const suffix = `${Date.now()}`;
    const inv24 = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
    if (inv24) stockToRestore.push({ variantId: 'var-1-24', availableQty: inv24.availableQty });

    const createRes = await request.post(`${BASE}/api/orders`, {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Expiry Test', phone: `9845${suffix.slice(-6)}`, email: `expiry.${suffix}@example.in` },
        shippingAddress: {
          name: 'Expiry Test',
          phone: `9845${suffix.slice(-6)}`,
          email: `expiry.${suffix}@example.in`,
          addressLine1: '55 Indiranagar 100ft Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560038',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(createRes.status()).toBe(201);
    const orderNum = (await createRes.json()).order.orderNumber as string;
    const apiCookie = (createRes.headers()['set-cookie'] || '').match(new RegExp(`nava_order_${orderNum}=([^;]+)`))?.[1] || '';
    createdOrders.push(orderNum);

    const dbOrder = await prisma.order.findUnique({ where: { orderNumber: orderNum } });
    // Backdate reservation expiry WITHOUT running release-reservations cron
    await prisma.inventoryReservation.updateMany({
      where: { orderId: dbOrder!.id },
      data: { expiresAt: new Date(Date.now() - 15 * 60 * 1000) },
    });

    const getOrderRes = await request.get(`${BASE}/api/orders/${orderNum}`, {
      headers: { Cookie: `nava_order_${orderNum}=${apiCookie}` },
    });
    expect(getOrderRes.status()).toBe(200);
    expect((await getOrderRes.json()).order.paymentState).toBe('expired');

    const statusRes = await request.get(`${BASE}/api/orders/${orderNum}/payment-status`, {
      headers: { Cookie: `nava_order_${orderNum}=${apiCookie}` },
    });
    expect(statusRes.status()).toBe(200);
    expect((await statusRes.json()).paymentState).toBe('expired');

    // Submit UTR after expiry -> accepted for admin review as Late (Post-Hold), NEVER auto-paid
    const lateUtr = `334455${suffix.slice(-6)}`;
    const utrRes = await request.post(`${BASE}/api/orders/${orderNum}/submit-utr`, {
      headers: { Cookie: `nava_order_${orderNum}=${apiCookie}` },
      data: { claimedUtr: lateUtr },
    });
    expect(utrRes.ok()).toBe(true);
    const freshOrder = await prisma.order.findUnique({
      where: { id: dbOrder!.id },
      include: { payments: true },
    });
    expect(freshOrder!.paymentState).toBe('under_review');
    expect(freshOrder!.payments[0]!.status).not.toBe('VERIFIED');
    const lateAudit = await prisma.auditLog.findFirst({
      where: { entityId: dbOrder!.id, action: 'LATE_PAYMENT_UNDER_REVIEW' },
    });
    expect(lateAudit).toBeTruthy();

    // Unreadable regional font -> Latin fallback produces valid %PDF- + redacted warning
    const warnings: string[] = [];
    const pdfBytes = await generateOrderReceiptPdf(
      makeMinimalSnapshot('ಕನ್ನಡ ಗ್ರಾಹಕರು Priya', 'ಬೆಂಗಳೂರು'),
      {
        regionalFontPaths: { kannada: path.resolve(__dirname, '../../../nonexistent-kannada-font.ttf') },
        logger: (line) => warnings.push(line),
      }
    );
    expect(Buffer.from(pdfBytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');
    expect(warnings.some((w) => w.includes('NotoSansKannada-Regular.ttf') && w.includes('falling back to Latin'))).toBe(true);
  });
});
