import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';

const BASE = 'http://127.0.0.1:3000';

async function adminLogin(page: import('@playwright/test').Page) {
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', 'admin@nava-creations.internal');
  await page.fill('input[type="password"]', 'Admin@Nava2026!');
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

test.describe('Stage 7 — Campaigns Hub, Advanced Promo Engine, Simulator, Concurrency & Banner Studio', () => {
  test('1. Campaigns Hub CRUD + UTM Link + Zero-Consumption Coupon Simulator', async ({ browser }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(2).toString('hex').toUpperCase();
    const campSlug = `zz-camp-${hex.toLowerCase()}`;
    const couponCode = `ZZ_SIM_${hex}`;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await adminLogin(page);
      await page.goto(`${BASE}/admin/promotions`, { waitUntil: 'networkidle' });

      // Switch to Campaigns Hub & create a campaign
      await page.getByTestId('tab-promotions-campaigns').first().click();
      await page.getByTestId('open-create-campaign-btn').first().click();
      const cModal = page.getByTestId('campaign-editor-modal').first();
      await cModal.getByTestId('campaign-name-input').fill(`ZZ Bridal Campaign ${hex}`);
      await cModal.getByTestId('campaign-slug-input').fill(campSlug);
      await cModal.getByTestId('save-campaign-submit-btn').click();
      await expect(cModal).toBeHidden({ timeout: 10000 });

      // Enable Show test data so ZZ_ items appear cleanly
      await page.getByTestId('tab-promotions-coupons').first().click();
      const showTest = page.getByTestId('toggle-show-test-data').first();
      await showTest.check();

      // Verify campaign shows under Campaigns Hub with UTM link
      await page.getByTestId('tab-promotions-campaigns').first().click();
      const campCard = page.getByTestId(`campaign-card-${campSlug}`).first();
      await expect(campCard).toBeVisible({ timeout: 10000 });
      await expect(campCard).toContainText(`utm_campaign=${campSlug}`);

      // Create UPI-only coupon linked to campaign via API using authenticated context
      const campRow = await prisma.campaign.findUnique({ where: { slug: campSlug } });
      expect(campRow).toBeTruthy();

      const createRes = await page.request.post(`${BASE}/api/admin/promotions`, {
        data: {
          code: couponCode,
          description: 'ZZ Test UPI Incentive',
          type: 'FLAT_AMOUNT',
          promoKind: 'PREPAID_UPI_INCENTIVE',
          value: 20000,
          minOrderPaise: 150000,
          eligiblePaymentMethods: ['UPI_MERCHANT_QR'],
          campaignId: campRow!.id,
          isTest: true,
        },
      });
      expect(createRes.status()).toBe(201);

      // Run Simulator in UI against COD (rejected) and UPI (eligible) — usageCount stays 0
      await page.getByTestId('tab-promotions-simulator').first().click();
      const simPanel = page.getByTestId('coupon-simulator-panel').first();
      await simPanel.getByTestId('sim-code-input').fill(couponCode);
      await simPanel.getByTestId('sim-subtotal-input').fill('2500');
      await simPanel.getByTestId('sim-payment-method-select').selectOption('COD');
      await simPanel.getByTestId('run-simulation-btn').click();
      await expect(simPanel.getByTestId('sim-result-box')).toContainText('Rejected', { timeout: 10000 });
      await expect(simPanel.getByTestId('sim-result-box')).toContainText('UPI Prepaid');

      await simPanel.getByTestId('sim-payment-method-select').selectOption('UPI_MERCHANT_QR');
      await simPanel.getByTestId('run-simulation-btn').click();
      await expect(simPanel.getByTestId('sim-result-box')).toContainText('Eligible', { timeout: 10000 });
      await expect(simPanel.getByTestId('sim-result-box')).toContainText('-₹200');

      const dbCoupon = await prisma.coupon.findUnique({ where: { code: couponCode } });
      expect(dbCoupon?.usageCount).toBe(0);
    } finally {
      await prisma.coupon.deleteMany({ where: { code: couponCode } });
      await prisma.campaign.deleteMany({ where: { slug: campSlug } });
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Concurrent coupon redemption race (1/1 limit) + cancel release + COGS margin guardrail override', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(2).toString('hex').toUpperCase();
    const raceCode = `ZZ_RACE_${hex}`;
    const marginCode = `ZZ_MARGIN_${hex}`;
    const createdOrderIds: string[] = [];
    let tempProductId = '';
    let origInv: { variantId: string; availableQty: number; reservedQty: number } | null = null;

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    try {
      await adminLogin(page);

      // Find an in-stock published variant (min qty >= 2), excluding seeded cart-validation fixture var-1-26
      const inv = await prisma.inventoryItem.findFirst({
        where: {
          variantId: { not: 'var-1-26' },
          availableQty: { gte: 4 },
          variant: { product: { status: 'PUBLISHED', isTest: false } },
        },
        include: { variant: { include: { product: true } } },
      });
      expect(inv).toBeTruthy();
      origInv = { variantId: inv!.variantId, availableQty: inv!.availableQty, reservedQty: inv!.reservedQty };

      // Seed a single-use coupon (usageLimit: 1)
      const raceCoupon = await prisma.coupon.create({
        data: {
          code: raceCode,
          description: 'ZZ Concurrency Guard Test',
          type: 'FLAT_AMOUNT',
          promoKind: 'FLAT_AMOUNT',
          value: 10000,
          minOrderPaise: 50000,
          usageLimit: 1,
          usageCount: 0,
          isActive: true,
          isTest: true,
        },
      });

      // Fire 2 concurrent checkout orders using the exact same single-use coupon
      const buildOrderPayload = (idemKey: string) => ({
        items: [{ variantId: inv!.variantId, quantity: 1 }],
        paymentMethod: 'COD',
        couponCode: raceCode,
        idempotencyKey: idemKey,
        shippingAddress: {
          name: 'Race Tester',
          phone: '+919876543219',
          email: 'race-tester@example.com',
          addressLine1: '100 Brigade Road',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001',
        },
      });

      const [r1, r2] = await Promise.all([
        page.request.post(`${BASE}/api/orders`, { data: buildOrderPayload(`race-1-${hex}`) }),
        page.request.post(`${BASE}/api/orders`, { data: buildOrderPayload(`race-2-${hex}`) }),
      ]);

      const statuses = [r1.status(), r2.status()].sort((a, b) => a - b);
      expect(statuses[0]).toBe(201);
      expect([400, 422]).toContain(statuses[1]);

      const winBody = r1.status() === 201 ? await r1.json() : await r2.json();
      const winningOrderNumber: string = winBody.order.orderNumber;
      const winningOrderRow = await prisma.order.findUnique({ where: { orderNumber: winningOrderNumber } });
      expect(winningOrderRow).toBeTruthy();
      createdOrderIds.push(winningOrderRow!.id);

      const postRaceCoupon = await prisma.coupon.findUnique({ where: { id: raceCoupon.id } });
      expect(postRaceCoupon?.usageCount).toBe(1);

      const redemptions = await prisma.couponRedemption.findMany({
        where: { couponId: raceCoupon.id, orderId: winningOrderRow!.id },
      });
      expect(redemptions.length).toBe(1);
      expect(redemptions[0]?.status).toBe('APPLIED');

      // Cancel the winning COD order via admin PATCH status API and verify redemption releases + usageCount returns to 0
      const cancelRes = await page.request.patch(`${BASE}/api/admin/orders/${winningOrderNumber}`, {
        data: { status: 'CANCELLED', reason: 'ZZ Concurrency reversal check' },
      });
      expect(cancelRes.status()).toBe(200);

      const releasedRedemption = await prisma.couponRedemption.findFirst({
        where: { couponId: raceCoupon.id, orderId: winningOrderRow!.id },
      });
      expect(releasedRedemption?.status).toBe('RELEASED');

      const postCancelCoupon = await prisma.coupon.findUnique({ where: { id: raceCoupon.id } });
      expect(postCancelCoupon?.usageCount).toBe(0);

      // COGS margin floor guardrail test
      const cat = await prisma.category.findFirst();
      expect(cat).toBeTruthy();
      const tempProd = await prisma.product.create({
        data: {
          name: `ZZ Margin Test Piece ${hex}`,
          slug: `zz-margin-test-${hex.toLowerCase()}`,
          description: 'Temporary margin floor check product',
          categoryId: cat!.id,
          pricePaise: 200000,
          costPricePaise: 140000, // 30% base margin
          status: 'PUBLISHED',
          isTest: false,
        },
      });
      tempProductId = tempProd.id;

      // 25% discount reduces net revenue to ₹1,500 vs ₹1,400 COGS = 6.67% margin (< 15% floor)
      const blockedMargin = await page.request.post(`${BASE}/api/admin/promotions`, {
        data: {
          code: marginCode,
          description: 'ZZ Margin Breach Attempt',
          type: 'PERCENTAGE',
          value: 25,
          minOrderPaise: 0,
          eligibleProductIds: [tempProductId],
          marginFloorPct: 15,
          isTest: true,
        },
      });
      expect(blockedMargin.status()).toBe(422);
      const blockedErr = await blockedMargin.json();
      expect(blockedErr.message).toContain('Margin guardrail breached');

      // Now pass explicit SUPER_ADMIN override reason -> succeeds + writes PROMOTION_MARGIN_OVERRIDE audit
      const overrideRes = await page.request.post(`${BASE}/api/admin/promotions`, {
        data: {
          code: marginCode,
          description: 'ZZ Approved Margin Override',
          type: 'PERCENTAGE',
          value: 25,
          minOrderPaise: 0,
          eligibleProductIds: [tempProductId],
          marginFloorPct: 15,
          marginOverrideReason: 'Approved bridal showcase clearance by studio owner',
          isTest: true,
        },
      });
      expect(overrideRes.status()).toBe(201);
      const overrideJson = await overrideRes.json();
      const auditRow = await prisma.auditLog.findFirst({
        where: { action: 'PROMOTION_MARGIN_OVERRIDE', entityId: overrideJson.coupon.id },
      });
      expect(auditRow).toBeTruthy();
    } finally {
      if (createdOrderIds.length > 0) {
        await prisma.inventoryReservationItem.deleteMany({ where: { reservation: { orderId: { in: createdOrderIds } } } });
        await prisma.inventoryReservation.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await prisma.couponRedemption.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await prisma.orderItem.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
      }
      await prisma.coupon.deleteMany({ where: { code: { in: [raceCode, marginCode] } } });
      if (tempProductId) {
        await prisma.product.delete({ where: { id: tempProductId } }).catch(() => {});
      }
      if (origInv) {
        await prisma.inventoryItem
          .update({
            where: { variantId: origInv.variantId },
            data: { availableQty: origInv.availableQty, reservedQty: origInv.reservedQty },
          })
          .catch(() => {});
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('3. Content Studio Promotional Banner saves, renders live preview & publishes to homepage cleanly', async ({
    browser,
  }) => {
    const hex = crypto.randomBytes(2).toString('hex').toUpperCase();
    const headline = `Handcrafted Festive Edit ${hex} — Insured Delivery`;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    try {
      await adminLogin(page);
      await page.goto(`${BASE}/admin/content`, { waitUntil: 'networkidle' });

      const studioCard = page.getByTestId('promo-banner-studio-card').first();
      await expect(studioCard).toBeVisible({ timeout: 10000 });

      await page.getByTestId('promo-banner-enabled').first().check();
      await page.getByTestId('promo-banner-title-input').first().fill(headline);

      // Verify live preview updates immediately
      await expect(page.getByTestId('content-live-preview').first()).toContainText(headline);

      // Save & Publish
      await page.getByTestId('content-save-btn').first().click();
      await expect(page.locator('body')).toContainText('Storefront content saved', { timeout: 10000 });

      // Check homepage renders spotlight banner
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('storefront-promo-banner').first()).toContainText(headline);
    } finally {
      // Restore promotional banner to disabled baseline so storefront stays clean
      await page.request
        .patch(`${BASE}/api/admin/content`, {
          data: {
            promoBannerEnabled: false,
            promoBannerTitle:
              'Handcrafted Bridal Chuda & Kundan Sets — Custom Fitted to Size 2.2–2.10',
          },
        })
        .catch(() => {});
      await ctx.close();
    }
  });
});
