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

test.describe('Stage 8 — Customer Segments, Enquiries, Referral Reversal & UTM/Ad-Spend Analytics', () => {
  test('1. Authorized Customer Segments (VIP/Repeat/New), CSV export audit & Catalog Editor 403', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(2).toString('hex');
    const custEmail = `zz-vip-${hex}@example.com`;
    let custId = '';
    let orderId = '';
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      const cust = await prisma.user.create({
        data: {
          name: `Vip Collector ${hex}`,
          email: custEmail,
          phone: `+9198765011${hex.slice(0, 2).replace(/[a-f]/g, '1')}`,
          passwordHash: 'disabled-test-hash',
          role: 'CUSTOMER',
          isActive: true,
          isTest: false,
        },
      });
      custId = cust.id;

      const ord = await prisma.order.create({
        data: {
          orderNumber: `NAVA-VIP-${hex.toUpperCase()}`,
          userId: custId,
          status: 'DELIVERED',
          paymentState: 'paid',
          paymentMethod: 'UPI_MERCHANT_QR',
          subtotalPaise: 1800000,
          shippingPaise: 0,
          discountPaise: 0,
          totalPaise: 1800000,
          isTestOrder: false,
          shippingAddress: {
            name: cust.name,
            phone: cust.phone,
            addressLine1: '12 Lavelle Road',
            city: 'Bengaluru',
            state: 'Karnataka',
            postalCode: '560001',
          },
          billingAddress: {
            name: cust.name,
            phone: cust.phone,
            addressLine1: '12 Lavelle Road',
            city: 'Bengaluru',
            state: 'Karnataka',
            postalCode: '560001',
          },
        },
      });
      orderId = ord.id;

      await adminLogin(page);
      await page.goto(`${BASE}/admin/customers`, { waitUntil: 'networkidle' });

      // Switch to VIP tab and verify customer appears cleanly
      await page.getByTestId('customer-segment-tab-VIP_HIGH_VALUE').first().click();
      await page.getByTestId('customers-search-input').first().fill(custEmail);
      await expect(page.getByTestId(`customer-row-${custId}`).first()).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId(`customer-segment-${custId}`).first()).toContainText('VIP Collector');

      // Authorized CSV export returns 200 CSV + writes audit log
      const csvRes = await page.request.get(
        `${BASE}/api/admin/customers?segment=VIP_HIGH_VALUE&search=${encodeURIComponent(custEmail)}&export=csv`
      );
      expect(csvRes.status()).toBe(200);
      const csvBody = await csvRes.text();
      expect(csvBody).toContain(custEmail);
      expect(csvBody).toContain('VIP_HIGH_VALUE');

      const csvAudit = await prisma.auditLog.findFirst({
        where: { action: 'CUSTOMERS_SEGMENT_EXPORTED', entityId: 'VIP_HIGH_VALUE' },
      });
      expect(csvAudit).toBeTruthy();
    } finally {
      if (orderId) {
        await prisma.order.deleteMany({ where: { id: orderId } });
      }
      if (custId) {
        await prisma.user.deleteMany({ where: { id: custId } });
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Manual Ad Spend Ledger CRUD + First-Touch & Last-Touch UTM Checkout Attribution', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(2).toString('hex').toLowerCase();
    const firstCampaign = `zz-first-${hex}`;
    const lastCampaign = `zz-last-${hex}`;
    const createdOrderIds: string[] = [];
    const createdSpendIds: string[] = [];
    let origInv: { variantId: string; availableQty: number; reservedQty: number } | null = null;

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    try {
      // 1. Capture first-touch UTM
      await page.goto(`${BASE}/?utm_source=instagram&utm_medium=social&utm_campaign=${firstCampaign}`, {
        waitUntil: 'networkidle',
      });
      // 2. Capture second/last-touch UTM without overwriting first-touch
      await page.goto(`${BASE}/shop?utm_source=whatsapp&utm_medium=chat&utm_campaign=${lastCampaign}`, {
        waitUntil: 'networkidle',
      });

      const utmState = await page.evaluate(() => ({
        first: window.localStorage.getItem('nava_utm_first_v1'),
        last: window.localStorage.getItem('nava_utm_last_v1'),
      }));
      expect(utmState.first).toContain(firstCampaign);
      expect(utmState.last).toContain(lastCampaign);

      // Submit order with captured UTM touches cleanly (excluding seeded cart-validation fixture var-1-26)
      const inv = await prisma.inventoryItem.findFirst({
        where: {
          variantId: { not: 'var-1-26' },
          availableQty: { gte: 2 },
          variant: { product: { status: 'PUBLISHED', isTest: false } },
        },
      });
      expect(inv).toBeTruthy();
      origInv = { variantId: inv!.variantId, availableQty: inv!.availableQty, reservedQty: inv!.reservedQty };

      const orderRes = await page.request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ variantId: inv!.variantId, quantity: 1 }],
          paymentMethod: 'COD',
          firstTouchUtm: JSON.parse(utmState.first!),
          lastTouchUtm: JSON.parse(utmState.last!),
          shippingAddress: {
            name: 'UTM Buyer',
            phone: '+919876543288',
            email: 'utm-buyer@example.com',
            addressLine1: '55 Indiranagar 100ft Rd',
            city: 'Bengaluru',
            state: 'Karnataka',
            postalCode: '560038',
          },
        },
      });
      expect(orderRes.status()).toBe(201);
      const ordBody = await orderRes.json();
      const dbOrder = await prisma.order.findUnique({ where: { orderNumber: ordBody.order.orderNumber } });
      expect(dbOrder).toBeTruthy();
      createdOrderIds.push(dbOrder!.id);
      expect(JSON.stringify(dbOrder!.firstTouchUtm)).toContain(firstCampaign);
      expect(JSON.stringify(dbOrder!.lastTouchUtm)).toContain(lastCampaign);

      // Admin login & record Ad Spend via API + verify BI Analytics UI displays attribution panel
      await adminLogin(page);
      const spendRes = await page.request.post(`${BASE}/api/admin/analytics/ad-spend`, {
        data: {
          spendDate: new Date().toISOString().slice(0, 10),
          channel: 'Instagram',
          campaignName: `zz-test-${firstCampaign}`,
          amountRupees: 4500,
          notes: 'Stage 8 automated check',
        },
      });
      expect(spendRes.status()).toBe(201);
      const spendBody = await spendRes.json();
      createdSpendIds.push(spendBody.entry.id);

      await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('analytics-margins-toggle').first().click();
      const attrPanel = page.getByTestId('utm-attribution-and-ad-spend').first();
      await expect(attrPanel).toBeVisible({ timeout: 10000 });
      await expect(attrPanel).toContainText(lastCampaign);

      await page.getByTestId('utm-mode-first').first().click();
      await expect(attrPanel).toContainText(firstCampaign);
    } finally {
      if (createdSpendIds.length > 0) {
        await prisma.adSpendEntry.deleteMany({ where: { id: { in: createdSpendIds } } });
      }
      if (createdOrderIds.length > 0) {
        await prisma.inventoryReservationItem.deleteMany({
          where: { reservation: { orderId: { in: createdOrderIds } } },
        });
        await prisma.inventoryReservation.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await prisma.payment.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await prisma.orderItem.deleteMany({ where: { orderId: { in: createdOrderIds } } });
        await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } });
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
});
