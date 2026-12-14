import { test, expect, type Page } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { hashPassword } from '../lib/customer-auth';

const BASE = 'http://127.0.0.1:3000';
const ADMIN_EMAIL = 'admin@nava-creations.internal';
const ADMIN_PASS = 'Admin@Nava2026!';
const SHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-admin-simple');

async function createSampleBanglePng(): Promise<Buffer> {
  return sharp({
    create: { width: 120, height: 120, channels: 3, background: { r: 138, g: 24, b: 44 } },
  })
    .png()
    .toBuffer();
}

async function saveShotSafely(page: Page, destPath: string) {
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}.png`;
  await page.screenshot({ path: tmpPath, fullPage: false });
  await fs.promises.unlink(destPath).catch(() => {});
  await fs.promises.rename(tmpPath, destPath);
}

async function loginAdmin(page: Page, email = ADMIN_EMAIL, password = ADMIN_PASS) {
  await page.goto(`${BASE}/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

test.describe('NAVA V5 Priority 2 — Admin UX Simplification & Atomic UPI Sync', () => {
  test('1. Tabbed settings UPI change via labeled modal syncs live /checkout, isolates snapshots, handles wrong password & 409 conflict', async ({
    browser,
  }) => {
    test.setTimeout(120000);
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(2).toString('hex');
    const newVpa = `nava.sync.${hex}@okaxis`;
    let order1Number = '';
    let order2Number = '';
    let origVpa = '';
    let origPackagingPaise = 6500;
    let createdVersionId = '';

    const variant = await prisma.productVariant.findFirst({
      where: {
        id: { not: 'var-1-26' },
        isActive: true,
        product: { status: 'PUBLISHED', isTest: false, slug: 'temple-nakshi-antique-gold-kada-pair' },
        inventoryItem: { availableQty: { gte: 2 } },
      },
      include: { inventoryItem: true },
    });
    expect(variant).toBeTruthy();
    const origAvail = variant!.inventoryItem!.availableQty;
    const origResv = variant!.inventoryItem!.reservedQty;

    const prevActiveVersion = await prisma.paymentConfigVersion.findFirst({
      where: { verificationStatus: 'ACTIVE' },
      orderBy: { versionNumber: 'desc' },
    });

    const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ownerPage = await ownerCtx.newPage();
    const buyer1Ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    try {
      await loginAdmin(ownerPage);

      const initialSettingsRes = await ownerPage.request.get(`${BASE}/api/admin/settings`);
      expect(initialSettingsRes.status()).toBe(200);
      const initialSettingsData = await initialSettingsRes.json();
      origVpa = initialSettingsData.settings.upiVpa;
      origPackagingPaise = initialSettingsData.settings.assumptionPackagingPaise ?? 6500;

      // 1. Place Order 1 in buyer1Ctx under the current (old) active UPI ID so buyer1Ctx holds Order 1's scoped cookie
      const order1Res = await buyer1Ctx.request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ variantId: variant!.id, quantity: 1 }],
          paymentMethod: 'UPI_MERCHANT_QR',
          shippingAddress: {
            name: 'zz-test-Snapshot Buyer One',
            phone: '+919845090101',
            email: 'zz-snapshot1@example.invalid',
            addressLine1: '10 Residency Road',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560001',
          },
        },
      });
      expect(order1Res.status()).toBe(201);
      const order1Json = await order1Res.json();
      order1Number = order1Json.order.orderNumber;

      // 2. Open /admin/settings -> default tab is Payments & UPI, no "All Sections" tab, only 1 Save button & 1 UPI input
      await ownerPage.goto(`${BASE}/admin/settings`, { waitUntil: 'domcontentloaded' });
      await expect(ownerPage.getByTestId('admin-upi-vpa-input')).toBeVisible({ timeout: 15000 });
      await expect(ownerPage.getByTestId('settings-tab-payments')).toHaveAttribute('aria-selected', 'true');
      await expect(ownerPage.getByTestId('settings-tab-all')).toHaveCount(0);
      await expect(ownerPage.getByTestId('admin-upi-vpa-input')).toHaveCount(1);
      await expect(ownerPage.locator('button[type="submit"]')).toHaveCount(1);
      await expect(ownerPage.getByTestId('settings-upi-mode-select')).toBeVisible();

      // Verify clean screenshot of Payments & UPI (synthetic/redacted-safe studio view) at 1440, 1280, 390
      await saveShotSafely(ownerPage, path.join(SHOT_DIR, 'settings-payments-1440.png'));
      await ownerPage.setViewportSize({ width: 1280, height: 800 });
      expect(
        await ownerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      ).toBe(true);
      await saveShotSafely(ownerPage, path.join(SHOT_DIR, 'settings-payments-1280.png'));
      await ownerPage.setViewportSize({ width: 390, height: 844 });
      await ownerPage.waitForTimeout(150);
      expect(
        await ownerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
      ).toBe(true);
      await saveShotSafely(ownerPage, path.join(SHOT_DIR, 'settings-payments-390.png'));
      await ownerPage.setViewportSize({ width: 1440, height: 900 });

      // 3. Edit UPI ID -> Save opens labeled modal -> Wrong password fails inline and preserves edited UPI input
      await ownerPage.getByTestId('admin-upi-vpa-input').fill(newVpa);
      await expect(ownerPage.getByTestId('settings-unsaved-badge')).toBeVisible();
      await ownerPage.getByTestId('settings-save-btn').click();

      const modal = ownerPage.getByTestId('high-risk-reauth-panel');
      await expect(modal).toBeVisible();
      await expect(modal.locator('label[for="high-risk-reauth-password"]')).toContainText('Admin Password');
      await expect(modal.locator('label[for="high-risk-typed-confirm"]')).toContainText('Confirm Exact New UPI ID');
      await expect(modal.locator('label[for="high-risk-reason-input"]')).toContainText('Reason for Change');

      await ownerPage.getByTestId('high-risk-reauth-password').fill('WrongPassword99!');
      await ownerPage.getByTestId('high-risk-typed-confirm').fill(newVpa);
      await ownerPage.getByTestId('high-risk-reason-input').fill('Testing invalid password path');
      await ownerPage.getByTestId('high-risk-confirm-save-btn').click();
      await expect(ownerPage.getByTestId('high-risk-modal-error')).toBeVisible({ timeout: 10000 });
      await expect(ownerPage.getByTestId('admin-upi-vpa-input')).toHaveValue(newVpa);

      // 4. Simulate concurrent update from another admin tab -> modal gets 409 Conflict with Reload recovery
      const bumpRes = await ownerPage.request.patch(`${BASE}/api/admin/settings`, {
        data: { assumptionPackagingPaise: origPackagingPaise + 100 },
      });
      expect(bumpRes.status()).toBe(200);

      await ownerPage.getByTestId('high-risk-reauth-password').fill(ADMIN_PASS);
      await ownerPage.getByTestId('high-risk-confirm-save-btn').click();
      await expect(ownerPage.getByTestId('high-risk-reload-btn')).toBeVisible({ timeout: 10000 });
      await ownerPage.getByTestId('high-risk-reload-btn').click();
      await expect(modal).toBeHidden({ timeout: 5000 });

      // 5. Re-apply new UPI ID after reload and save atomically
      await ownerPage.getByTestId('admin-upi-vpa-input').fill(newVpa);
      await ownerPage.getByTestId('settings-save-btn').click();
      await expect(modal).toBeVisible();
      await ownerPage.getByTestId('high-risk-reauth-password').fill(ADMIN_PASS);
      await ownerPage.getByTestId('high-risk-typed-confirm').fill(newVpa);
      await ownerPage.getByTestId('high-risk-reason-input').fill('Atomic UPI handle verification test');
      await ownerPage.getByTestId('high-risk-confirm-save-btn').click();

      await expect(ownerPage.locator('text=Studio configuration updated successfully.')).toBeVisible({
        timeout: 15000,
      });
      await expect(ownerPage.getByTestId('settings-unsaved-badge')).toHaveCount(0);

      // Collapsible Version History shows newly created immutable version
      await ownerPage.getByTestId('settings-payment-history-toggle').click();
      await expect(ownerPage.getByTestId('payment-version-history-panel')).toContainText(newVpa);

      const createdVer = await prisma.paymentConfigVersion.findFirst({
        where: { upiVpa: newVpa },
        orderBy: { versionNumber: 'desc' },
      });
      expect(createdVer).toBeTruthy();
      expect(createdVer!.verificationStatus).toBe('ACTIVE');
      createdVersionId = createdVer!.id;

      // 6. Fresh server read on /checkout shows the new UPI ID immediately, and placing Order 2 locks newVpa while Order 1 keeps origVpa
      const freshSettingsRes = await ownerPage.request.get(`${BASE}/api/settings`, {
        headers: { 'Cache-Control': 'no-cache' },
      });
      expect(freshSettingsRes.status()).toBe(200);
      const freshSettings = await freshSettingsRes.json();
      expect(freshSettings.settings.upiVpa).toBe(newVpa);

      const buyerCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      const buyerPage = await buyerCtx.newPage();
      try {
        await buyerPage.goto(`${BASE}/products/temple-nakshi-antique-gold-kada-pair`, { waitUntil: 'networkidle' });
        await buyerPage.locator('button:has-text("2.4")').first().click();
        await buyerPage.click('button:has-text("Add to Bag")');
        await expect(buyerPage.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

        await buyerPage.goto(`${BASE}/checkout`, { waitUntil: 'networkidle' });
        await expect(buyerPage.locator('h1:has-text("Complete Your Order")')).toBeVisible({ timeout: 10000 });
        await expect(buyerPage.locator('main')).toContainText(newVpa);

        // Place Order 2 through checkout form
        await buyerPage.fill('input[name="name"]', 'zz-test-Snapshot Buyer Two');
        await buyerPage.fill('input[name="phone"]', '+919845090102');
        await buyerPage.fill('input[name="postalCode"]', '560001');
        await buyerPage.fill('input[name="addressLine1"]', '22 Church Street');
        await buyerPage.fill('input[name="city"]', 'Bengaluru');
        await buyerPage.click('[data-testid="checkout-submit-btn"]');
        await expect(buyerPage).toHaveURL(/\/orders\/NAV-[A-Z0-9]+/, { timeout: 20000 });
        const order2Url = new URL(buyerPage.url());
        order2Number = order2Url.pathname.split('/').pop() || '';
        expect(order2Number).toBeTruthy();

        await expect(buyerPage.locator('main')).toContainText(newVpa);

        // Verify Order 1 historical page STILL preserves origVpa via buyer1Ctx scoped cookie, and DB snapshots differ
        const buyer1Page = await buyer1Ctx.newPage();
        await buyer1Page.goto(`${BASE}/orders/${order1Number}`, {
          waitUntil: 'domcontentloaded',
        });
        await expect(buyer1Page.locator('main')).toContainText(origVpa, { timeout: 15000 });
        await expect(buyer1Page.locator('main')).not.toContainText(newVpa);

        const [o1Row, o2Row] = await Promise.all([
          prisma.order.findUnique({ where: { orderNumber: order1Number }, select: { paymentInstructionSnapshot: true } }),
          prisma.order.findUnique({ where: { orderNumber: order2Number }, select: { paymentInstructionSnapshot: true } }),
        ]);
        expect(JSON.stringify(o1Row?.paymentInstructionSnapshot || {})).toContain(origVpa);
        expect(JSON.stringify(o2Row?.paymentInstructionSnapshot || {})).toContain(newVpa);
      } finally {
        await buyerCtx.close();
      }
    } finally {
      await buyer1Ctx.close().catch(() => {});
      for (const num of [order1Number, order2Number]) {
        if (!num) continue;
        const o = await prisma.order.findUnique({ where: { orderNumber: num } }).catch(() => null);
        if (o) {
          await prisma.payment.deleteMany({ where: { orderId: o.id } }).catch(() => {});
          await prisma.orderItem.deleteMany({ where: { orderId: o.id } }).catch(() => {});
          await prisma.inventoryReservationItem.deleteMany({ where: { reservation: { orderId: o.id } } }).catch(() => {});
          await prisma.inventoryReservation.deleteMany({ where: { orderId: o.id } }).catch(() => {});
          await prisma.order.deleteMany({ where: { id: o.id } }).catch(() => {});
        }
      }
      await prisma.inventoryItem
        .update({
          where: { variantId: variant!.id },
          data: { availableQty: origAvail, reservedQty: origResv },
        })
        .catch(() => {});

      if (origVpa) {
        await ownerPage.request
          .post(`${BASE}/api/admin/reauth`, { data: { password: ADMIN_PASS } })
          .catch(() => {});
        await ownerPage.request
          .patch(`${BASE}/api/admin/settings`, {
            data: {
              upiVpa: origVpa,
              assumptionPackagingPaise: origPackagingPaise,
              isMerchantConfirmed: true,
              activateImmediately: true,
              reason: 'Restore baseline UPI configuration after Priority 2 E2E test',
            },
          })
          .catch(() => {});
      }
      if (createdVersionId) {
        await prisma.paymentConfigVersion.deleteMany({ where: { id: createdVersionId } }).catch(() => {});
      }
      if (prevActiveVersion) {
        await prisma.paymentConfigVersion
          .updateMany({ where: { verificationStatus: 'ACTIVE', id: { not: prevActiveVersion.id } }, data: { verificationStatus: 'RETIRED' } })
          .catch(() => {});
        await prisma.paymentConfigVersion
          .update({ where: { id: prevActiveVersion.id }, data: { verificationStatus: 'ACTIVE' } })
          .catch(() => {});
      }
      await ownerCtx.close();
      await prisma.$disconnect();
    }
  });

  test('2. ProductForm keeps daily tasks simple, preserves collapsed state, auto-expands invalid hidden fields, and creates/edits cleanly', async ({
    browser,
  }) => {
    test.setTimeout(90000);
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');
    const prodName = `zz-test-ux-chuda-${hex}`;
    const validSlug = `zz-test-ux-chuda-${hex}`;
    let createdProductId = '';

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await loginAdmin(page);
      await page.goto(`${BASE}/admin/products/new`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('product-form-name')).toBeVisible({ timeout: 15000 });

      // Advanced Details closed by default while 4 core sections are visible
      const advToggle = page.getByTestId('product-advanced-details-toggle');
      const advPanel = page.getByTestId('product-advanced-details-panel');
      await expect(advToggle).toBeVisible();
      await expect(advToggle).toHaveAttribute('aria-expanded', 'false');
      await expect(advPanel).toBeHidden();
      await expect(page.getByTestId('product-form-name')).toBeVisible();
      await expect(page.getByTestId('product-form-category')).toBeVisible();
      await expect(page.getByTestId('product-form-price')).toBeVisible();
      await expect(page.getByTestId('variant-row-0')).toBeVisible();

      // Responsive 1440 / 1280 / 390 overflow & clean ProductForm screenshots
      await saveShotSafely(page, path.join(SHOT_DIR, 'product-form-simple-1440.png'));
      await page.setViewportSize({ width: 1280, height: 800 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await saveShotSafely(page, path.join(SHOT_DIR, 'product-form-simple-1280.png'));
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await saveShotSafely(page, path.join(SHOT_DIR, 'product-form-simple-390.png'));
      await page.setViewportSize({ width: 1440, height: 900 });

      // Fill basic name & price
      await page.getByTestId('product-form-name').fill(prodName);
      await page.getByTestId('product-form-price').fill('3499');

      // Expand Advanced Details -> fill Short Summary (to verify state survival) + invalid hidden slug -> collapse
      await advToggle.click();
      await expect(advToggle).toHaveAttribute('aria-expanded', 'true');
      await page.getByTestId('product-form-short-description').fill('Handcrafted studio test summary');
      await page.getByTestId('admin-product-slug').fill('Invalid Slug With Spaces');
      await advToggle.click();
      await expect(advToggle).toHaveAttribute('aria-expanded', 'false');
      await expect(advPanel).toBeHidden();

      // Submit while Advanced Details is closed -> auto-expands and focuses invalid hidden slug field
      await page.getByTestId('product-form-submit').click();
      await expect(advToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(advPanel).toBeVisible();
      await expect(page.getByTestId('admin-product-slug')).toBeFocused();
      await expect(page.getByTestId('product-form-short-description')).toHaveValue('Handcrafted studio test summary');

      // Fix slug, verify value survives collapse & reopen, then collapse and create piece cleanly
      await page.getByTestId('admin-product-slug').fill(validSlug);
      await advToggle.click();
      await expect(advToggle).toHaveAttribute('aria-expanded', 'false');
      await advToggle.click();
      await expect(page.getByTestId('product-form-short-description')).toHaveValue('Handcrafted studio test summary');
      await expect(page.getByTestId('admin-product-slug')).toHaveValue(validSlug);
      await advToggle.click();

      await page.getByTestId('product-form-submit').click();
      await expect(page).toHaveURL(/\/admin\/products\/(?!new$)[a-z0-9-]+$/i, { timeout: 15000 });
      await expect(page.getByRole('heading', { name: /Edit Jewellery Piece/i })).toBeVisible({ timeout: 15000 });
      createdProductId = page.url().split('/').pop() || '';
      expect(createdProductId).toBeTruthy();

      // Verify edit route uses the exact same shared form (wait for /new transition unmount, then confirm Advanced Details starts collapsed)
      await expect(page.getByTestId('product-advanced-details-toggle')).toHaveCount(1, { timeout: 15000 });
      await expect(page.getByTestId('product-advanced-details-toggle')).toHaveAttribute('aria-expanded', 'false', {
        timeout: 15000,
      });
      await expect(page.getByTestId('product-photo-upload-input')).toBeAttached({ timeout: 10000 });
      await expect(page.getByText('Upload Photo (JPEG / PNG / WebP)')).toBeVisible();
      const pngBuffer = await createSampleBanglePng();
      await page.setInputFiles('[data-testid="product-photo-upload-input"]', {
        name: 'ux-test-bangle.png',
        mimeType: 'image/png',
        buffer: pngBuffer,
      });
      await expect(page.getByTestId('product-photo-card-0')).toBeVisible({ timeout: 15000 });

      await page.getByTestId('product-form-price').fill('3799');
      await page.getByTestId('product-form-submit').click();
      await expect(page.locator('text=Product updated successfully!')).toBeVisible({ timeout: 10000 });
    } finally {
      if (createdProductId) {
        await prisma.product.deleteMany({ where: { id: createdProductId } }).catch(() => {});
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('3. Dashboard prioritizes daily operations, collapses Analytics & Margins by default, enforces RBAC, and avoids overflow', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(2).toString('hex');
    const editorEmail = `zz-test-editor-${hex}@nava-creations.internal`;
    const editorPass = 'EditorPass@2026!';
    const editorHash = await hashPassword(editorPass);
    const editor = await prisma.user.create({
      data: {
        email: editorEmail,
        name: `zz-test-Editor ${hex}`,
        role: 'CATALOG_EDITOR',
        passwordHash: editorHash,
      },
    });

    const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ownerPage = await ownerCtx.newPage();
    const editorCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const editorPage = await editorCtx.newPage();

    try {
      await loginAdmin(ownerPage);
      await ownerPage.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded' });
      await expect(ownerPage.getByTestId('dashboard-needs-attention')).toBeVisible({ timeout: 15000 });
      await expect(ownerPage.getByTestId('dashboard-quick-actions')).toBeVisible();
      await expect(ownerPage.getByTestId('dashboard-quick-actions')).toContainText('Orders Queue');
      await expect(ownerPage.getByTestId('dashboard-recent-activity')).toBeVisible();

      const analyticsToggle = ownerPage.getByTestId('analytics-margins-toggle');
      await expect(analyticsToggle).toHaveAttribute('aria-expanded', 'false');
      await expect(ownerPage.getByTestId('unit-economics-waterfall-section')).toHaveCount(0);

      // Save dashboard top command-centre screenshots at 1440, 1280, 390
      await saveShotSafely(ownerPage, path.join(SHOT_DIR, 'dashboard-command-1440.png'));
      await ownerPage.setViewportSize({ width: 1280, height: 800 });
      expect(await ownerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await saveShotSafely(ownerPage, path.join(SHOT_DIR, 'dashboard-command-1280.png'));
      await ownerPage.setViewportSize({ width: 390, height: 844 });
      await ownerPage.waitForTimeout(150);
      expect(await ownerPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await saveShotSafely(ownerPage, path.join(SHOT_DIR, 'dashboard-command-390.png'));
      await ownerPage.setViewportSize({ width: 1440, height: 900 });

      // Expand Analytics & Margins via keyboard Enter and confirm analytics modules mount
      await analyticsToggle.focus();
      await ownerPage.keyboard.press('Enter');
      await expect(analyticsToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(ownerPage.getByTestId('unit-economics-waterfall-section')).toBeVisible();
      await expect(ownerPage.getByTestId('what-if-margin-simulator')).toBeVisible();
      await expect(ownerPage.getByTestId('conversion-funnel-card')).toBeVisible();

      // Verify CATALOG_EDITOR cannot mutate Settings API or view Payment Review / Today's Snapshot / Analytics on Dashboard
      await loginAdmin(editorPage, editorEmail, editorPass);
      const settingsPatchRes = await editorPage.request.patch(`${BASE}/api/admin/settings`, {
        data: { bulkMinQty: 12, upiVpa: 'blocked@okaxis' },
      });
      expect(settingsPatchRes.status()).toBe(403);
      await expect(editorPage.getByTestId('attention-payments-card')).toHaveCount(0);
      await expect(editorPage.getByTestId('dashboard-today-snapshot')).toHaveCount(0);
      await expect(editorPage.getByTestId('analytics-margins-toggle')).toHaveCount(0);
    } finally {
      await prisma.adminSession.deleteMany({ where: { userId: editor.id } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: editor.id } }).catch(() => {});
      await ownerCtx.close();
      await editorCtx.close();
      await prisma.$disconnect();
    }
  });
});
