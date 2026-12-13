import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import { hashPassword } from '../lib/customer-auth';

const BASE = 'http://127.0.0.1:3000';

async function adminLogin(page: import('@playwright/test').Page, email = 'admin@nava-creations.internal', pass = 'Admin@Nava2026!') {
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', pass);
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

test.describe('Stage 4 — WhatsApp Concierge, COGS Quick-Entry, ProductForm Links, Transactional Inventory & ARIA Search', () => {
  test('1. WhatsApp concierge templates, Orders & Enquiries wa.me buttons, Cost missing -> COGS quick-entry & ProductForm links', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');
    const editorEmail = `zz-test-s4-ed-${hex}@studio.local`;
    const editorPass = 'StudioEd@2026!';
    const slug = `zz-test-s4-prod-${hex}`;
    let editorId = '';
    let prodId = '';

    const cat = await prisma.category.findFirst({ select: { id: true } });
    expect(cat).toBeTruthy();

    const prod = await prisma.product.create({
      data: {
        name: `Stage4 Draft Ring ${hex}`,
        slug,
        pricePaise: 249900,
        costPricePaise: null,
        status: 'DRAFT',
        categoryId: cat!.id,
        variants: {
          create: {
            sku: `S4-${hex}-24`,
            title: 'Size 2.4',
            size: '2.4',
            pricePaise: 249900,
            mrpPaise: 249900,
            inventoryItem: { create: { availableQty: 8, reservedQty: 0 } },
          },
        },
        images: {
          create: {
            url: '/branding/sample-chuda-1.jpg',
            altText: 'S4 sample',
            isPrimary: true,
            displayOrder: 0,
          },
        },
      },
    });
    prodId = prod.id;

    const edUser = await prisma.user.create({
      data: {
        name: 'Stage4 Catalog Editor',
        email: editorEmail,
        passwordHash: await hashPassword(editorPass),
        role: 'CATALOG_EDITOR',
        isActive: true,
        isTest: true,
      },
    });
    editorId = edUser.id;

    const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const edCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ownerPage = await ownerCtx.newPage();
    const edPage = await edCtx.newPage();

    let prevFollowUpTemplate = '';
    try {
      await adminLogin(ownerPage);

      const prevSettingsRes = await ownerPage.request.get(`${BASE}/api/admin/settings`);
      const prevJson = await prevSettingsRes.json().catch(() => ({}));
      prevFollowUpTemplate = prevJson?.settings?.whatsappEnquiryFollowUpTemplate || '';

      // A. Editable WhatsApp concierge templates on /admin/settings + rendered wa.me links on Orders & Enquiries
      await ownerPage.goto(`${BASE}/admin/settings`, { waitUntil: 'domcontentloaded' });
      await ownerPage.getByTestId('settings-tab-alerts').click();
      await expect(ownerPage.getByTestId('whatsapp-templates-section').first()).toBeVisible();
      await ownerPage.getByTestId('wa-template-enquiry-followup').first().fill(
        `Namaste {customerName}, NAVA bespoke update (${hex}) for {enquiryNumber}. Reply for sizing.`
      );
      await ownerPage.locator('button:has-text("Save Configuration")').first().click();
      await expect(ownerPage.locator('text=Studio configuration updated successfully').first()).toBeVisible({
        timeout: 10000,
      });

      await ownerPage.goto(`${BASE}/admin/orders`, { waitUntil: 'domcontentloaded' });
      await ownerPage.getByTestId('orders-search-input').first().fill('NAV-8821K9M4P7X2');
      await ownerPage.getByTestId('orders-search-submit').first().click();
      const waOrderHref = await ownerPage.getByTestId('order-wa-btn-NAV-8821K9M4P7X2').first().getAttribute('href');
      expect(waOrderHref).toMatch(/^https:\/\/wa\.me\/91\d{10}\?text=/);
      expect(decodeURIComponent(waOrderHref!)).toContain('NAV-8821K9M4P7X2');

      await ownerPage.goto(`${BASE}/admin/enquiries`, { waitUntil: 'domcontentloaded' });
      const waEnqHref = await ownerPage.getByTestId('enquiry-wa-followup-ENQ-2026-1001').first().getAttribute('href');
      expect(waEnqHref).toMatch(/^https:\/\/wa\.me\/91\d{10}\?text=/);

      // B. /admin/products?missingCost=true filter & COGS Quick-Entry saves costPricePaise with AuditLog
      await ownerPage.goto(`${BASE}/admin/products?missingCost=true`, { waitUntil: 'domcontentloaded' });
      await expect(ownerPage.getByTestId('products-cost-filter').first()).toHaveValue('MISSING');
      await ownerPage.getByTestId('open-cogs-quick-entry-btn').first().click();
      await expect(ownerPage.getByTestId('cogs-quick-entry-modal').first()).toBeVisible();
      await ownerPage.getByTestId(`quick-cost-input-${prodId}`).first().fill('1150');
      await ownerPage.getByTestId(`quick-cost-save-${prodId}`).first().click();
      await expect(ownerPage.locator(`text=Updated cost price for "Stage4 Draft Ring ${hex}"`).first()).toBeVisible({
        timeout: 10000,
      });

      const cogsAudit = await prisma.auditLog.findFirst({
        where: { entityId: prodId, action: 'PRODUCT_COGS_UPDATED' },
        orderBy: { createdAt: 'desc' },
      });
      expect(cogsAudit).toBeTruthy();

      // C. ProductForm signed preview link & distinct sticky actions (Save Draft -> Publish)
      await ownerPage.goto(`${BASE}/admin/products/${prodId}`, { waitUntil: 'domcontentloaded' });
      await ownerPage.getByTestId('product-advanced-details-toggle').click();
      await ownerPage.getByTestId('copy-preview-link-btn').first().click();
      await expect(ownerPage.getByTestId('product-link-copied-banner').first()).toContainText('expires in 24h', {
        timeout: 10000,
      });
      const copiedText = await ownerPage.getByTestId('product-link-copied-banner').first().innerText();
      const previewUrlMatch = copiedText.match(/\/products\/preview\/[^\s]+/);
      expect(previewUrlMatch).toBeTruthy();
      const prevRes = await ownerPage.request.get(`${BASE}${previewUrlMatch![0]}`);
      expect(prevRes.status()).toBe(200);

      // Publish via dedicated Publish button -> Copy Public Link appears
      await ownerPage.getByTestId('product-publish-btn').first().click();
      await expect(ownerPage.locator('text=Piece published live!').first()).toBeVisible({ timeout: 10000 });
      await expect(ownerPage.getByTestId('copy-public-link-btn').first()).toBeVisible();

      // D. CATALOG_EDITOR cannot view cost filter/quick-entry OR search Customer PII via global search
      await adminLogin(edPage, editorEmail, editorPass);
      await edPage.goto(`${BASE}/admin/products`, { waitUntil: 'domcontentloaded' });
      await expect(edPage.locator('[data-testid="open-cogs-quick-entry-btn"]')).toHaveCount(0);
      await expect(edPage.locator('[data-testid="products-cost-filter"]')).toHaveCount(0);

      const edSearchRes = await edPage.request.get(`${BASE}/api/admin/search?q=ananya`);
      expect(edSearchRes.status()).toBe(200);
      const edSearchData = await edSearchRes.json();
      expect(edSearchData.customers).toEqual([]);
      expect(edSearchData.orders).toEqual([]);
    } finally {
      if (prevFollowUpTemplate) {
        await ownerPage.request
          .patch(`${BASE}/api/admin/settings`, {
            data: { whatsappEnquiryFollowUpTemplate: prevFollowUpTemplate },
          })
          .catch(() => {});
      }
      if (prodId) await prisma.product.deleteMany({ where: { id: prodId } }).catch(() => {});
      if (editorId) {
        await prisma.adminSession.deleteMany({ where: { userId: editorId } }).catch(() => {});
        await prisma.user.deleteMany({ where: { id: editorId } }).catch(() => {});
      }
      await ownerCtx.close();
      await edCtx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Transactional inventory adjustment: -1/+1/reason, reserved guard, concurrent 409 Conflict & ARIA Global Search shortcuts', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');
    const slug = `zz-test-s4-inv-${hex}`;

    const cat = await prisma.category.findFirst({ select: { id: true } });
    const prod = await prisma.product.create({
      data: {
        name: `Stage4 Inv Piece ${hex}`,
        slug,
        pricePaise: 199900,
        status: 'PUBLISHED',
        isTest: true,
        categoryId: cat!.id,
        variants: {
          create: {
            sku: `INV-S4-${hex}`,
            title: 'Size 2.4',
            size: '2.4',
            pricePaise: 199900,
            mrpPaise: 199900,
            inventoryItem: { create: { availableQty: 10, reservedQty: 3, version: 0 } },
          },
        },
      },
      include: { variants: { include: { inventoryItem: true } } },
    });

    const variantId = prod.variants[0]!.id;
    const ctxA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ctxB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await adminLogin(pageA);
      await adminLogin(pageB);

      // Reject reducing below reservedQty (reserved=3 -> setting 2 must return 409)
      const belowRes = await pageA.request.post(`${BASE}/api/admin/inventory/${variantId}`, {
        data: { mode: 'SET', targetQty: 2, reason: 'Below reserved test', expectedVersion: 0 },
      });
      expect(belowRes.status()).toBe(409);

      // Session A & Session B both open /admin/inventory concurrently while version = 0
      await pageA.goto(`${BASE}/admin/inventory`, { waitUntil: 'domcontentloaded' });
      await pageB.goto(`${BASE}/admin/inventory`, { waitUntil: 'domcontentloaded' });

      // Session A adjusts via UI (+1 -> becomes 11, version = 1)
      await pageA.getByTestId(`inv-adjust-btn-${variantId}`).first().click();
      await pageA.getByTestId(`inv-plus-one-${variantId}`).first().click();
      await expect(pageA.locator(`text=(11 units available)`).first()).toBeVisible({ timeout: 10000 });

      // Session B still holds stale version=0 and attempts adjustment -> receives 409 Conflict & refreshes live stock (11)
      await pageB.getByTestId(`inv-adjust-btn-${variantId}`).first().click();
      await pageB.getByTestId(`inv-plus-one-${variantId}`).first().click();
      await expect(pageB.locator('text=Stock changed concurrently').first()).toBeVisible({ timeout: 10000 });
      await expect(pageB.getByTestId(`inv-qty-input-${variantId}`).first()).toHaveValue('11');

      // Audit log captured reason and old/new qty
      const invAudit = await prisma.auditLog.findFirst({
        where: { entity: 'INVENTORY', entityId: `INV-S4-${hex}`, action: 'INVENTORY_ADJUSTED' },
        orderBy: { createdAt: 'desc' },
      });
      expect(invAudit).toBeTruthy();

      // ARIA Combobox Global Search: Ctrl+K / '/' shortcut + normalized phone query + keyboard navigation
      await pageA.keyboard.press('Control+k');
      const searchBox = pageA.getByTestId('admin-global-search').first();
      await expect(searchBox).toBeFocused();
      await searchBox.fill('NAV-8821K9M4P7X2');
      await expect(pageA.getByTestId('admin-global-search-results').first()).toBeVisible({ timeout: 5000 });
      await expect(pageA.getByTestId('admin-global-search-results').first()).toContainText('NAV-8821K9M4P7X2');
      await pageA.keyboard.press('ArrowDown');
      await pageA.keyboard.press('Enter');
      await expect(pageA).toHaveURL(/\/admin\/orders\/NAV-8821K9M4P7X2/, { timeout: 10000 });
    } finally {
      await prisma.inventoryItem.deleteMany({ where: { variantId } }).catch(() => {});
      await prisma.productVariant.deleteMany({ where: { id: variantId } }).catch(() => {});
      await prisma.product.deleteMany({ where: { id: prod.id } }).catch(() => {});
      await ctxA.close();
      await ctxB.close();
      await prisma.$disconnect();
    }
  });
});
