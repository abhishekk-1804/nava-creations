import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanupTestOrders } from './helpers/cleanup';

const BASE = 'http://127.0.0.1:3000';
const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-finish/step8');

async function saveShotSafely(
  page: import('@playwright/test').Page,
  destPath: string,
  options?: { animations?: 'disabled' | 'allow' }
) {
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}.png`;
  await page.screenshot({ path: tmpPath, animations: options?.animations });
  await fs.promises.unlink(destPath).catch(() => {});
  await fs.promises.rename(tmpPath, destPath);
}

async function adminLogin(page: import('@playwright/test').Page, contextOpts?: { ua?: string }) {
  if (contextOpts?.ua) {
    await page.setExtraHTTPHeaders({ 'user-agent': contextOpts.ua });
  }
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', 'admin@nava-creations.internal');
  await page.fill('input[type="password"]', 'Admin@Nava2026!');
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

test.describe('V5 Finish Step 8 — Browser Coverage for All Remaining V5 Workflows', () => {
  test.describe.configure({ mode: 'serial' });

  test('1. Products list filters, quick edit price/status, duplicate, archive (410) & restore (200)', async ({
    browser,
    request,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const cat = await prisma.category.findFirst({ where: { isActive: true } });
    const hex = crypto.randomBytes(3).toString('hex');
    const slug = `zz-test-step8-prod-${hex}`;
    const prodName = `zz-test-Step8 Product ${hex}`;
    let prodId = '';

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await adminLogin(page);

      const createRes = await page.request.post(`${BASE}/api/admin/catalog/products`, {
        data: {
          name: prodName,
          slug,
          pricePaise: 185000,
          categoryId: cat!.id,
          status: 'PUBLISHED',
          codEligibility: 'ALLOWED',
          images: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true }],
          variants: [
            {
              sku: `SKU-S8-${hex}`,
              title: 'Size 2.4',
              size: '2.4',
              pricePaise: 185000,
              mrpPaise: 185000,
              initialStock: 10,
            },
          ],
        },
      });
      expect(createRes.status()).toBe(201);
      prodId = (await createRes.json()).product.id;

      await page.goto(`${BASE}/admin/products`, { waitUntil: 'networkidle' });
      await page.fill('[data-testid="products-search-input"]', hex);
      await page.selectOption('[data-testid="products-status-filter"]', 'PUBLISHED');
      await page.selectOption('select[aria-label="Filter by photos"]', 'READY');
      await page.selectOption('select[aria-label="Filter by COD rule"]', 'ALLOWED');

      await expect(page.locator(`[data-testid="quick-edit-btn-${prodId}"]`)).toBeVisible({ timeout: 10000 });

      for (const [w, h] of [
        [1440, 900],
        [1280, 800],
        [390, 844],
      ] as const) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(350);
        const fitsWidth = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
        expect(fitsWidth).toBe(true);
        await saveShotSafely(page, path.join(SCREENSHOT_DIR, `products-list-${w}.png`), { animations: 'disabled' });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(350);

      // Quick Edit price -> ₹2,750
      await page.click(`[data-testid="quick-edit-btn-${prodId}"]`);
      const priceInput = page.locator('[data-testid="admin-products-table"] input[type="number"]');
      await priceInput.fill('2750');
      await page.click('[data-testid="admin-products-table"] button:has-text("Save")');
      await expect(page.locator('text=Product updated.')).toBeVisible({ timeout: 10000 });
      const productsTable = page.locator('[data-testid="admin-products-table"]').first();
      await expect(productsTable).toContainText('2,750');

      // Duplicate in UI
      await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/api/admin/catalog/products/${prodId}/duplicate`)),
        page.click(`[data-testid="duplicate-product-btn-${prodId}"]`),
      ]);
      await page.waitForLoadState('networkidle');
      await page.fill('[data-testid="products-search-input"]', hex);
      await expect(productsTable).toContainText('(Copy)');

      // Archive from ProductForm -> true HTTP 410 -> Restore -> true HTTP 200
      await page.goto(`${BASE}/admin/products/${prodId}`, { waitUntil: 'networkidle' });
      await page.click('[data-testid="product-advanced-details-toggle"]');
      await page.selectOption('[data-testid="product-form-status"]', 'ARCHIVED');
      await page.click('[data-testid="product-form-submit"]');
      await expect(page.locator('text=Product updated successfully!')).toBeVisible({ timeout: 10000 });

      const archRes = await request.get(`${BASE}/products/${slug}`);
      expect(archRes.status()).toBe(410);

      await page.selectOption('[data-testid="product-form-status"]', 'PUBLISHED');
      await page.click('[data-testid="product-form-submit"]');
      await expect(page.locator('text=Product updated successfully!')).toBeVisible({ timeout: 10000 });

      const liveRes = await request.get(`${BASE}/products/${slug}`);
      expect(liveRes.status()).toBe(200);
    } finally {
      const stale = await prisma.product.findMany({
        where: { slug: { startsWith: slug } },
        select: { id: true },
      });
      for (const s of stale) {
        await prisma.inventoryItem.deleteMany({ where: { variant: { productId: s.id } } }).catch(() => undefined);
        await prisma.product.delete({ where: { id: s.id } }).catch(() => undefined);
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Settings pincode allow & deny CSV upload updates live /checkout COD eligibility', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    await adminLogin(page);
    const beforeSettings = await (await page.request.get(`${BASE}/api/admin/settings`)).json();
    const prevBlocked = beforeSettings.settings?.codBlockedPincodes || [];
    const prevAllowed = beforeSettings.settings?.codAllowedPincodes || [];

    try {
      await page.goto(`${BASE}/admin/settings`, { waitUntil: 'networkidle' });
      await page.click('[data-testid="settings-tab-shipping"]');

      // Upload CSVs into Blocked & Allowed inputs
      const blockedSection = page.locator('[data-testid="settings-cod-blocked-pincodes"]').locator('..');
      await blockedSection.locator('input[type="file"]').setInputFiles({
        name: 'blocked-pins.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('pincode\n560099\n560088\n'),
      });

      const allowedSection = page.locator('[data-testid="settings-cod-allowed-pincodes"]').locator('..');
      await allowedSection.locator('input[type="file"]').setInputFiles({
        name: 'allowed-pins.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('pincode\n560038\n560001\n'),
      });

      await expect(page.locator('[data-testid="settings-cod-blocked-pincodes"]')).toHaveValue(/560099/);
      await expect(page.locator('[data-testid="settings-cod-allowed-pincodes"]')).toHaveValue(/560038/);

      // Save triggers high-risk re-auth panel
      await page.click('button:has-text("Save Configuration")');
      await expect(page.locator('[data-testid="high-risk-reauth-panel"]')).toBeVisible({ timeout: 5000 });
      await page.fill('[data-testid="high-risk-reauth-password"]', 'Admin@Nava2026!');
      await page.click('[data-testid="high-risk-confirm-save-btn"]');
      await expect(page.locator('text=Studio configuration updated successfully.')).toBeVisible({ timeout: 10000 });

      // Verify on real browser /checkout
      const buyerCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const buyerPage = await buyerCtx.newPage();
      await buyerPage.goto(`${BASE}/products/temple-nakshi-antique-gold-kada-pair`, { waitUntil: 'networkidle' });
      await buyerPage.locator('button:has-text("2.4")').first().click();
      await buyerPage.click('button:has-text("Add to Bag")');
      await expect(buyerPage.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

      await buyerPage.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
      await buyerPage.fill('input[name="postalCode"]', '560099');
      await expect(buyerPage.locator('[data-testid="cod-ineligible-reason"]')).toBeVisible({ timeout: 10000 });

      await buyerPage.fill('input[name="postalCode"]', '560038');
      await expect(buyerPage.locator('[data-testid="cod-ineligible-reason"]')).toHaveCount(0, { timeout: 10000 });
      await buyerCtx.close();
    } finally {
      await page.request
        .post(`${BASE}/api/admin/reauth`, { data: { password: 'Admin@Nava2026!' } })
        .catch(() => {});
      await page.request
        .patch(`${BASE}/api/admin/settings`, {
          data: { codBlockedPincodes: prevBlocked, codAllowedPincodes: prevAllowed },
        })
        .catch(() => {});
      await ctx.close();
    }
  });

  test('3. Orders status tabs, bulk mark packed, courier partner tracking template & dispatch modal', async ({
    browser,
    request,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    let tempOrderNum = '';

    // Create an isolated paid order in PAYMENT_CONFIRMED state so Bulk Mark Packed & Dispatch act safely on it
    const orderRes = await request.post(`${BASE}/api/orders`, {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'zz-test-Order Ops', phone: '+919845007788' },
        shippingAddress: {
          name: 'zz-test-Order Ops',
          phone: '+919845007788',
          addressLine1: '18 Indiranagar',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560038',
        },
        paymentMethod: 'COD',
      },
    });
    expect(orderRes.status()).toBe(201);
    tempOrderNum = (await orderRes.json()).order.orderNumber;

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await adminLogin(page);

      // Move isolated order into PAYMENT_CONFIRMED via Prisma so Bulk Mark Packed applies to it
      const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
      await prisma.order.update({
        where: { orderNumber: tempOrderNum },
        data: { status: 'PAYMENT_CONFIRMED', paymentState: 'confirmed', isTestOrder: false },
      });
      await prisma.$disconnect();

      await page.goto(`${BASE}/admin/orders`, { waitUntil: 'networkidle' });
      await page.click('[data-testid="orders-tab-payment_confirmed"]');
      await expect(page.locator(`text=${tempOrderNum}`).first()).toBeVisible({ timeout: 10000 });

      for (const [w, h] of [
        [1440, 900],
        [1280, 800],
        [390, 844],
      ] as const) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(350);
        const fitsWidth = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
        expect(fitsWidth).toBe(true);
        await saveShotSafely(page, path.join(SCREENSHOT_DIR, `orders-ops-${w}.png`), { animations: 'disabled' });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.waitForTimeout(350);

      // Bulk Mark Packed
      await page.click('[data-testid="orders-bulk-mark-packed-btn"]');
      await expect(page.locator('text=Processing / Packed.')).toBeVisible({ timeout: 10000 });

      // Switch to Packing tab & open Dispatch & AWB modal -> verify tracking preview & dispatch
      await page.click('[data-testid="orders-tab-processing"]');
      const row = page.locator('tr', { hasText: tempOrderNum }).first();
      await row.locator('button:has-text("Dispatch & AWB")').click();

      await page.selectOption('[data-testid="courier-partner-select"]', 'Delhivery Direct');
      await page.fill('[data-testid="courier-awb-input"]', 'DLV-STEP8-998877');
      await expect(page.locator('[data-testid="courier-tracking-preview"]')).toContainText(
        'https://www.delhivery.com/track/package/DLV-STEP8-998877'
      );

      await page.click('button:has-text("Mark as Dispatched")');
      await expect(page.locator(`text=Order ${tempOrderNum} dispatched!`)).toBeVisible({ timeout: 10000 });
    } finally {
      await cleanupTestOrders([tempOrderNum]);
      await ctx.close();
    }
  });

  test('4. New-device admin login emits Owner Bell alert & 2FA enforcement blocks unverified payment verification', async ({
    browser,
    request,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');
    const createdNotifTitles: string[] = [];
    let pendingOrderNum = '';

    const orderRes = await request.post(`${BASE}/api/orders`, {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'zz-test-2FA Check', phone: '+919845008899' },
        shippingAddress: {
          name: 'zz-test-2FA Check',
          phone: '+919845008899',
          addressLine1: '18 MG Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560001',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(orderRes.status()).toBe(201);
    pendingOrderNum = (await orderRes.json()).order.orderNumber;

    const ctx1 = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      userAgent: `NavaStep8DeviceA/${hex}`,
    });
    const ctx2 = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      userAgent: `NavaStep8DeviceB/${hex}`,
    });
    const adminPage = await ctx1.newPage();

    try {
      await adminLogin(adminPage);
      const page2 = await ctx2.newPage();
      await adminLogin(page2);
      createdNotifTitles.push('NAVA Studio Alert: Admin sign-in from new device or IP');

      await adminPage.reload({ waitUntil: 'domcontentloaded' });
      await expect(adminPage.locator('[data-testid="admin-notification-bell"]')).toBeVisible({ timeout: 10000 });
      await adminPage.click('[data-testid="admin-notification-bell"]');
      await expect(adminPage.locator('[data-testid="admin-notification-dropdown"]')).toContainText(
        'Admin sign-in from new device or IP',
        { timeout: 10000 }
      );
      await adminPage.keyboard.press('Escape');

      // Enable require2faForApprovers -> verify-payment fails with 403 TOTP_REQUIRED
      await Promise.all([
        adminPage.waitForResponse((r) => r.url().includes('/api/admin/settings') && r.request().method() === 'GET', { timeout: 10000 }),
        adminPage.goto(`${BASE}/admin/settings`, { waitUntil: 'domcontentloaded' }),
      ]);
      await adminPage.click('[data-testid="settings-tab-security"]');
      const toggle = adminPage.locator('[data-testid="require-2fa-approvers-toggle"]');
      await toggle.check();
      await adminPage.click('button:has-text("Save Configuration")');
      await expect(adminPage.locator('text=Studio configuration updated successfully.')).toBeVisible({ timeout: 10000 });

      const unverifiedApprove = await adminPage.request.post(
        `${BASE}/api/admin/orders/${pendingOrderNum}/verify-payment`,
        {
          data: {
            verifiedTransactionId: `BANK-2FA-${hex}`,
            amountPaise: 349900,
          },
        }
      );
      expect(unverifiedApprove.status()).toBe(403);
      const approveBody = await unverifiedApprove.json();
      expect(approveBody.code).toBe('TOTP_REQUIRED');
    } finally {
      await adminPage.request
        .patch(`${BASE}/api/admin/settings`, { data: { require2faForApprovers: false } })
        .catch(() => {});
      await cleanupTestOrders([pendingOrderNum]);
      await prisma.adminSession
        .deleteMany({ where: { userAgent: { contains: 'NavaStep8Device' } } })
        .catch(() => {});
      await prisma.adminNotification
        .deleteMany({
          where: {
            OR: [
              { title: { in: createdNotifTitles } },
              { message: { contains: `NavaStep8Device` } },
            ],
          },
        })
        .catch(() => {});
      await ctx1.close();
      await ctx2.close();
      await prisma.$disconnect();
    }
  });

  test('5. Settings margin warning & Paused store UI blocks checkout while enquiries remain open', async ({
    browser,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');
    const costSlug = `zz-test-step8-cost-${hex}`;
    let costProdId = '';

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const adminPage = await ctx.newPage();

    try {
      await adminLogin(adminPage);

      const cat = await prisma.category.findFirst({ where: { isActive: true } });
      const costCreateRes = await adminPage.request.post(`${BASE}/api/admin/catalog/products`, {
        data: {
          name: `zz-test-Step8 Cost ${hex}`,
          slug: costSlug,
          pricePaise: 200000,
          costPricePaise: 120000,
          categoryId: cat!.id,
          status: 'DRAFT',
          codEligibility: 'ALLOWED',
          variants: [
            {
              sku: `SKU-S8-COST-${hex}`,
              title: 'Size 2.4',
              size: '2.4',
              pricePaise: 200000,
              mrpPaise: 200000,
              costPricePaise: 120000,
              initialStock: 5,
            },
          ],
        },
      });
      expect(costCreateRes.status()).toBe(201);
      costProdId = (await costCreateRes.json()).product.id;

      const [settingsRes, prodLimitRes] = await Promise.all([
        adminPage.waitForResponse((r) => r.url().includes('/api/admin/settings') && r.request().method() === 'GET', { timeout: 10000 }),
        adminPage.waitForResponse((r) => r.url().includes('/api/admin/catalog/products'), { timeout: 10000 }),
        adminPage.goto(`${BASE}/admin/settings`, { waitUntil: 'domcontentloaded' }),
      ]);
      expect(settingsRes.status()).toBe(200);
      expect(prodLimitRes.status()).toBe(200);

      await adminPage.click('[data-testid="settings-tab-gifting"]');
      await adminPage.fill('#settings-bulk-t3-pct', '58');
      const marginWarning = adminPage.locator('[data-testid="bulk-margin-warning"]');
      await expect(marginWarning).toBeVisible({ timeout: 5000 });
      await marginWarning.scrollIntoViewIfNeeded();
      await saveShotSafely(adminPage, path.join(SCREENSHOT_DIR, 'settings-margin-warning-1440.png'));
      await adminPage.click('[data-testid="settings-reset-btn"]');

      // Switch to Store & Contact tab and pause the store via UI
      await adminPage.click('[data-testid="settings-tab-contact"]');
      await adminPage.selectOption('[data-testid="settings-store-status"]', 'PAUSED');
      await adminPage.click('button:has-text("Save Configuration")');
      await expect(adminPage.locator('text=Studio configuration updated successfully.')).toBeVisible({ timeout: 10000 });

      const buyerCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const buyerPage = await buyerCtx.newPage();
      await buyerPage.goto(`${BASE}/products/temple-nakshi-antique-gold-kada-pair`, { waitUntil: 'domcontentloaded' });
      await expect(buyerPage.locator('[data-testid="store-paused-banner"]')).toBeVisible({ timeout: 10000 });
      await buyerPage.locator('button:has-text("2.4")').first().click();
      await buyerPage.click('button:has-text("Add to Bag")');
      await expect(buyerPage.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

      await buyerPage.goto(`${BASE}/checkout`, { waitUntil: 'domcontentloaded' });
      await buyerPage.fill('input[name="name"]', 'zz-test-Paused Buyer');
      await buyerPage.fill('input[name="phone"]', '+919845099112');
      await buyerPage.fill('input[name="postalCode"]', '560038');
      await buyerPage.fill('input[name="addressLine1"]', '24 Indiranagar 100ft Rd');
      await buyerPage.fill('input[name="city"]', 'Bengaluru');
      await buyerPage.click('[data-testid="checkout-submit-btn"]');
      await expect(buyerPage.locator('[data-testid="checkout-form-error"]')).toBeVisible({ timeout: 10000 });

      // Enquiries still open while paused
      const enqRes = await buyerPage.request.post(`${BASE}/api/enquiries`, {
        data: {
          name: `zz-test-Step8 Paused Enq ${hex}`,
          phone: '+919845099112',
          eventType: 'Bridal Chuda',
          notes: 'Testing enquiry while store paused',
          clientTimestamp: Date.now() - 2500,
          isTest: true,
        },
      });
      expect(enqRes.status()).toBe(201);
      await buyerCtx.close();
    } finally {
      await adminPage.request
        .patch(`${BASE}/api/admin/settings`, { data: { storeStatus: 'OPEN' } })
        .catch(() => {});
      if (costProdId) {
        await prisma.inventoryItem.deleteMany({ where: { variant: { productId: costProdId } } }).catch(() => {});
        await prisma.product.delete({ where: { id: costProdId } }).catch(() => {});
      }
      await prisma.enquiry.deleteMany({ where: { name: { startsWith: 'zz-test-' } } }).catch(() => {});
      await ctx.close();
      await prisma.$disconnect();
    }
  });
});
