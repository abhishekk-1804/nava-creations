import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import sharp from 'sharp';

const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET!;
const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-finish/step4');

async function adminLogin(ctx: import('@playwright/test').BrowserContext) {
  const res = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
    data: { token: ADMIN_SECRET },
  });
  expect(res.status()).toBe(200);
}

async function assertNoMainOverflow(page: import('@playwright/test').Page) {
  const metrics = await page.evaluate(() => {
    const main = document.querySelector('main');
    return {
      htmlOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      mainOverflow: main ? main.scrollWidth > main.clientWidth : false,
      htmlScrollW: document.documentElement.scrollWidth,
      htmlClientW: document.documentElement.clientWidth,
    };
  });
  expect(metrics.htmlOverflow).toBe(false);
  expect(metrics.mainOverflow).toBe(false);
}

test.describe('V5 Finish Step 4 — Enquiries, Promotions, Collections, Categories & Settings Copy', () => {
  test('1. Enquiries CRM (ACCEPTED/LOST, 1 primary CTA, quote countdown, owner/follow-up/notes) + screenshots at 1440/1280/390', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120000);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const suffix = crypto.randomBytes(3).toString('hex');
    const enqName = `zz-test-Step4Bride-${suffix}`;
    let createdEnquiryNumber = '';

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      const enqRes = await request.post('http://127.0.0.1:3000/api/enquiries', {
        data: {
          name: enqName,
          phone: '+919845011223',
          eventType: 'Bridal Chuda',
          eventDate: '20 Dec 2026',
          bangleSize: '2.4',
          quantityEstimate: 30,
          budgetRange: 'Rs 25,000 - 50,000',
          notes: 'Ruby maroon bridal bangles for sister wedding reception',
          clientTimestamp: Date.now() - 2500,
        },
      });
      expect(enqRes.status()).toBe(201);
      createdEnquiryNumber = (await enqRes.json()).enquiryId;
      expect(createdEnquiryNumber).toBeTruthy();

      await adminLogin(ctx);
      const page = await ctx.newPage();
      await page.goto('/admin/enquiries', { waitUntil: 'networkidle' });

      // Status filter tabs use ACCEPTED/LOST, not WON/CLOSED
      await expect(page.getByTestId('enquiry-filter-ACCEPTED')).toBeVisible();
      await expect(page.getByTestId('enquiry-filter-LOST')).toBeVisible();
      await expect(page.locator('[data-testid="enquiry-filter-WON"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="enquiry-filter-CLOSED"]')).toHaveCount(0);

      // zz-test-* enquiry is hidden by default until Show test data is checked
      await page.getByTestId('enquiries-search-input').fill(createdEnquiryNumber);
      await expect(page.locator('tr', { hasText: createdEnquiryNumber })).toHaveCount(0);
      await page.getByTestId('toggle-show-test-data').check();
      const row = page.locator('tr', { hasText: createdEnquiryNumber }).first();
      await expect(row).toBeVisible({ timeout: 10000 });
      await expect(row).toContainText('Event: 20 Dec 2026');
      await expect(row).toContainText('Qty: 30');
      await expect(row).toContainText('Budget: Rs 25,000 - 50,000');

      // Strictly 1 primary CTA on NEW row: Send Quote (no Mark Accepted / Convert)
      await expect(row.getByTestId(`build-quote-btn-${createdEnquiryNumber}`)).toBeVisible();
      await expect(row.getByTestId(`accept-enquiry-btn-${createdEnquiryNumber}`)).toHaveCount(0);
      await expect(row.getByTestId(`convert-enquiry-btn-${createdEnquiryNumber}`)).toHaveCount(0);

      // Open CRM drawer, assign owner + follow-up + internal note
      await row.getByTestId(`manage-enquiry-btn-${createdEnquiryNumber}`).click();
      const crmModal = page.getByTestId('enquiry-crm-modal');
      await expect(crmModal).toBeVisible();
      const ownerOptions = await crmModal.getByTestId('crm-assignee-select').locator('option').all();
      expect(ownerOptions.length).toBeGreaterThanOrEqual(2);
      const staffValue = await ownerOptions[1]!.getAttribute('value');
      if (staffValue) {
        await crmModal.getByTestId('crm-assignee-select').selectOption(staffValue);
      }
      await crmModal.getByTestId('crm-followup-input').fill('2026-12-10T11:30');
      await crmModal
        .getByTestId('crm-internal-notes-input')
        .fill('Called bride; prefers matte antique gold finish');
      await crmModal.getByTestId('save-enquiry-crm-btn').click();
      await expect(crmModal).toBeHidden({ timeout: 10000 });

      await page.reload({ waitUntil: 'networkidle' });
      await page.getByTestId('toggle-show-test-data').check();
      await page.getByTestId('enquiries-search-input').fill(createdEnquiryNumber);
      const reloadedRow = page.locator('tr', { hasText: createdEnquiryNumber }).first();
      await expect(reloadedRow).toContainText('Owner:', { timeout: 10000 });
      await expect(reloadedRow).toContainText('matte antique gold finish');

      // Issue Quote -> status QUOTED, countdown badge + single primary CTA "Mark Accepted"
      await reloadedRow.getByTestId(`build-quote-btn-${createdEnquiryNumber}`).click();
      await page.getByTestId('quote-unit-price-input').fill('1100');
      await page.getByTestId('submit-create-quote-btn').click();
      await expect(page.getByTestId('quote-created-box')).toBeVisible({ timeout: 10000 });
      await page.locator('button:has-text("Close")').first().click();

      await page.reload({ waitUntil: 'networkidle' });
      await page.getByTestId('toggle-show-test-data').check();
      await page.getByTestId('enquiries-search-input').fill(createdEnquiryNumber);
      const quotedRow = page.locator('tr', { hasText: createdEnquiryNumber }).first();
      await expect(quotedRow.getByTestId(`enquiry-status-badge-${createdEnquiryNumber}`)).toHaveText('Quoted');
      await expect(quotedRow.getByTestId(`quote-countdown-${createdEnquiryNumber}`)).toContainText('Expires in');
      await expect(quotedRow.getByTestId(`accept-enquiry-btn-${createdEnquiryNumber}`)).toBeVisible();
      await expect(quotedRow.getByTestId(`build-quote-btn-${createdEnquiryNumber}`)).toHaveCount(0);

      // Click Mark Accepted -> single primary CTA becomes Convert to Order
      await quotedRow.getByTestId(`accept-enquiry-btn-${createdEnquiryNumber}`).click();
      await expect(quotedRow.getByTestId(`enquiry-status-badge-${createdEnquiryNumber}`)).toHaveText('Accepted', {
        timeout: 10000,
      });
      await expect(quotedRow.getByTestId(`convert-enquiry-btn-${createdEnquiryNumber}`)).toBeVisible();

      // Screenshot at 1440px, 1280px, 390px
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'enquiries-1440.png') });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(200);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'enquiries-1280.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(250);
      await assertNoMainOverflow(page);
      await expect(page.getByTestId(`enquiry-mobile-card-${createdEnquiryNumber}`)).toBeVisible();
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'enquiries-390.png') });
    } finally {
      if (createdEnquiryNumber) {
        const enq = await prisma.enquiry.findUnique({ where: { enquiryNumber: createdEnquiryNumber } });
        if (enq) {
          await prisma.quote.deleteMany({ where: { enquiryId: enq.id } });
          await prisma.enquiry.delete({ where: { id: enq.id } });
        }
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Promotions computed Exhausted (2/2) & Scheduled status, filter, edit, duplicate, paging + screenshots', async ({
    browser,
  }) => {
    test.setTimeout(90000);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const exhaustCode = `ZZEXH${suffix}`;
    const schedCode = `ZZSCH${suffix}`;
    const copyCode = `${schedCode}_COPY`;

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      await prisma.coupon.create({
        data: {
          code: exhaustCode,
          description: 'Exhausted limited test coupon',
          type: 'FLAT_AMOUNT',
          value: 15000,
          minOrderPaise: 100000,
          usageLimit: 2,
          usageCount: 2,
          isActive: true,
        },
      });

      await adminLogin(ctx);
      const page = await ctx.newPage();
      await page.goto('/admin/promotions', { waitUntil: 'networkidle' });

      // 2/2 coupon must render Exhausted (never Active) and match Exhausted filter
      await page.getByTestId('promo-filter-EXHAUSTED').click();
      await page.getByTestId('promotions-search-input').fill(exhaustCode);
      await expect(page.getByTestId(`coupon-status-${exhaustCode}`)).toHaveText('Exhausted', {
        timeout: 10000,
      });

      // Reset filter & create Scheduled coupon
      await page.getByTestId('promotions-search-input').fill('');
      await page.getByTestId('promo-filter-ALL').click();
      await page.getByTestId('open-create-coupon-btn').click();
      const modal = page.getByTestId('coupon-editor-modal');
      await modal.getByTestId('coupon-code-input').fill(schedCode);
      await modal.getByTestId('coupon-description-input').fill('Future scheduled bridal week deal');
      await modal.getByTestId('coupon-value-input').fill('12');
      await modal.getByTestId('coupon-min-order-input').fill('2000');
      const tomorrow = new Date(Date.now() + 2 * 86_400_000);
      const nextWeek = new Date(Date.now() + 9 * 86_400_000);
      const pad = (n: number) => String(n).padStart(2, '0');
      const toLocal = (d: Date) =>
        `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T10:00`;
      await modal.getByTestId('coupon-valid-from-input').fill(toLocal(tomorrow));
      await modal.getByTestId('coupon-valid-until-input').fill(toLocal(nextWeek));
      await modal.getByTestId('save-coupon-submit-btn').click();
      await expect(modal).toBeHidden({ timeout: 10000 });

      await page.getByTestId('promo-filter-SCHEDULED').click();
      await page.getByTestId('promotions-search-input').fill(schedCode);
      await expect(page.getByTestId(`coupon-status-${schedCode}`)).toHaveText('Scheduled', {
        timeout: 10000,
      });

      // Edit description
      await page.getByTestId(`edit-coupon-btn-${schedCode}`).click();
      await page.getByTestId('coupon-description-input').fill('Updated scheduled bridal offer');
      await page.getByTestId('save-coupon-submit-btn').click();
      await expect(page.locator('body')).toContainText('Updated scheduled bridal offer', {
        timeout: 10000,
      });

      // Duplicate coupon
      await page.getByTestId(`duplicate-coupon-btn-${schedCode}`).click();
      await expect(page.getByTestId('coupon-code-input')).toHaveValue(copyCode);
      await page.getByTestId('save-coupon-submit-btn').click();
      await page.getByTestId('promotions-search-input').fill(copyCode);
      await expect(page.getByTestId(`coupon-status-${copyCode}`)).toBeVisible({ timeout: 10000 });

      await page.getByTestId('promo-filter-ALL').click();
      await page.getByTestId('promotions-search-input').fill('');
      await expect(page.locator('table tbody tr').first()).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId('promotions-pagination')).toBeVisible();

      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'promotions-1440.png') });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(200);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'promotions-1280.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(250);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'promotions-390.png') });
    } finally {
      await prisma.coupon.deleteMany({
        where: { code: { in: [exhaustCode, schedCode, copyCode] } },
      });
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('3. Collections cover uploader, product ordering picker, publishAt schedule, dup-name warning & unique displayOrder + screenshots', async ({
    browser,
  }) => {
    test.setTimeout(90000);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const suffix = crypto.randomBytes(2).toString('hex');
    const colSlug = `zz-test-col-${suffix}`;
    const coverBuf = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 140, g: 35, b: 50 } },
    })
      .jpeg()
      .toBuffer();

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      await adminLogin(ctx);
      const page = await ctx.newPage();
      await page.goto('/admin/collections', { waitUntil: 'networkidle' });

      await page.getByTestId('open-create-collection-btn').click();
      const modal = page.getByTestId('collection-editor-modal');
      await expect(modal).toBeVisible();

      // Duplicate name warning against Bridal Edit 2026
      await modal.getByTestId('collection-name-input').fill('Bridal Edit 2026');
      await expect(modal.getByTestId('collection-dup-name-warning')).toBeVisible();

      // Unique display order warning when picking existing order #1
      await modal.getByTestId('collection-order-input').fill('1');
      await expect(modal.getByTestId('collection-order-conflict-error')).toBeVisible();
      await expect(modal.getByTestId('save-collection-submit-btn')).toBeDisabled();

      // Fill unique name & high display order + upload cover image
      await modal.getByTestId('collection-name-input').fill(`zz-test-Royal Edit ${suffix}`);
      await modal.locator('input[placeholder="bridal-heirloom-edit"]').fill(colSlug);
      const uniqueOrder = String(500 + (Date.now() % 400));
      await modal.getByTestId('collection-order-input').fill(uniqueOrder);

      await modal.getByTestId('collection-cover-file-input').setInputFiles({
        name: 'cover.jpg',
        mimeType: 'image/jpeg',
        buffer: coverBuf,
      });
      await expect(modal.getByTestId('collection-cover-preview')).toBeVisible({ timeout: 10000 });

      // Pick 2 pieces & reorder them
      const addBtns = modal.locator('[data-testid^="add-piece-to-collection-"]');
      expect(await addBtns.count()).toBeGreaterThanOrEqual(2);
      await addBtns.nth(0).click();
      await addBtns.nth(0).click();
      await expect(modal.getByTestId('collection-picked-item-1')).toBeVisible();
      const secondNameBefore = await modal
        .getByTestId('collection-picked-item-1')
        .locator('span.font-medium')
        .innerText();
      await modal.getByTestId('collection-item-up-1').click();
      await expect(
        modal.getByTestId('collection-picked-item-0').locator('span.font-medium')
      ).toHaveText(secondNameBefore);

      // Set schedule in the future & PUBLISHED
      await modal.getByTestId('collection-status-select').selectOption('PUBLISHED');
      const nextWeek = new Date(Date.now() + 7 * 86_400_000);
      const pad = (n: number) => String(n).padStart(2, '0');
      await modal
        .getByTestId('collection-publish-at-input')
        .fill(
          `${nextWeek.getFullYear()}-${pad(nextWeek.getMonth() + 1)}-${pad(nextWeek.getDate())}T09:00`
        );

      await modal.getByTestId('save-collection-submit-btn').click();
      await expect(modal).toBeHidden({ timeout: 10000 });

      const card = page.getByTestId(`collection-card-${colSlug}`);
      await expect(card).toBeVisible({ timeout: 10000 });
      await expect(card).toContainText('Scheduled');
      await expect(card).toContainText('2 pieces');

      // Storefront collections API must NOT publish future-scheduled collection prematurely
      const pubRes = await page.request.get('/api/catalog/collections');
      const pubData = await pubRes.json();
      expect(
        (pubData.collections || []).some((c: { slug: string }) => c.slug === colSlug)
      ).toBe(false);

      // Unique display order enforced by API too (409)
      const conflictRes = await page.request.post('/api/admin/catalog/collections', {
        data: { name: `zz-test-ColConflict ${suffix}`, displayOrder: Number(uniqueOrder) },
      });
      expect(conflictRes.status()).toBe(409);

      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'collections-1440.png') });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(200);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'collections-1280.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(250);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'collections-390.png') });
    } finally {
      await prisma.collection.deleteMany({ where: { slug: colSlug } });
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('4. Categories HSN hidden unless GST registered, image upload, sort order, archive/restore, merge & near-duplicate warning + Settings payments copy', async ({
    browser,
  }) => {
    test.setTimeout(90000);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const suffix = crypto.randomBytes(2).toString('hex');
    const srcSlug = `zz-test-cat-src-${suffix}`;
    const dstSlug = `zz-test-cat-dst-${suffix}`;
    const catBuf = await sharp({
      create: { width: 100, height: 100, channels: 3, background: { r: 200, g: 155, b: 45 } },
    })
      .png()
      .toBuffer();

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    let originalGstStatus = 'none';
    try {
      await adminLogin(ctx);
      const page = await ctx.newPage();

      // Ensure GST status = 'none' first
      const settingsRes = await page.request.get('/api/admin/settings');
      const settingsJson = await settingsRes.json();
      originalGstStatus = settingsJson.settings?.gstStatus || 'none';
      if (originalGstStatus !== 'none') {
        const resReset = await page.request.patch('/api/admin/settings', { data: { gstStatus: 'none' } });
        expect(resReset.status()).toBe(200);
      }

      await page.goto('/admin/categories', { waitUntil: 'networkidle' });
      // HSN hidden when gstStatus === 'none'
      await expect(page.locator('[data-testid^="category-hsn-"]')).toHaveCount(0);
      await page.getByTestId('open-create-category-btn').click();
      const catModal = page.getByTestId('category-editor-modal');
      await expect(catModal.getByTestId('category-hsn-input')).toHaveCount(0);

      // Near-duplicate warning for "Handmade Bangle" vs "Handmade Bangles"
      await catModal.getByTestId('category-name-input').fill('Handmade Bangle');
      await expect(catModal.getByTestId('category-dup-warning')).toBeVisible();

      // Upload image, fill sort order & create Destination Category
      await catModal.getByTestId('category-name-input').fill(`zz-test-Dest Cat ${suffix}`);
      await catModal.locator('input[placeholder="silk-thread-bangles"]').fill(dstSlug);
      await catModal.getByTestId('category-order-input').fill('90');
      await catModal.getByTestId('category-image-file-input').setInputFiles({
        name: 'cat.png',
        mimeType: 'image/png',
        buffer: catBuf,
      });
      await expect(catModal.getByTestId('category-image-preview')).toBeVisible({ timeout: 10000 });
      await catModal.getByTestId('save-category-submit-btn').click();
      await expect(catModal).toBeHidden({ timeout: 10000 });

      // Temporarily set GST registered -> HSN column + input visible
      const resReg = await page.request.patch('/api/admin/settings', { data: { gstStatus: 'regular' } });
      expect(resReg.status()).toBe(200);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByTestId(`category-hsn-${dstSlug}`)).toBeVisible({ timeout: 10000 });

      // Create Source Category
      await page.getByTestId('open-create-category-btn').click();
      await expect(catModal.getByTestId('category-hsn-input')).toBeVisible();
      await catModal.getByTestId('category-name-input').fill(`zz-test-Source Cat ${suffix}`);
      await catModal.locator('input[placeholder="silk-thread-bangles"]').fill(srcSlug);
      await catModal.getByTestId('save-category-submit-btn').click();
      await expect(catModal).toBeHidden({ timeout: 10000 });

      // Archive & Restore
      await page.getByTestId(`toggle-category-btn-${srcSlug}`).click();
      await expect(page.locator('body')).toContainText(`Archived "zz-test-Source Cat ${suffix}"`, {
        timeout: 10000,
      });
      await page.getByTestId(`toggle-category-btn-${srcSlug}`).click();
      await expect(page.locator('body')).toContainText(`Restored "zz-test-Source Cat ${suffix}"`, {
        timeout: 10000,
      });

      // Merge Source -> Destination
      await page.getByTestId(`merge-category-btn-${srcSlug}`).click();
      const mergeModal = page.getByTestId('merge-categories-modal');
      await expect(mergeModal).toBeVisible();
      const dstCat = await prisma.category.findUniqueOrThrow({ where: { slug: dstSlug } });
      await mergeModal.getByTestId('merge-target-select').selectOption(dstCat.id);
      await mergeModal.getByTestId('confirm-merge-categories-btn').click();
      await expect(mergeModal).toBeHidden({ timeout: 10000 });
      await expect(page.locator('body')).toContainText(`Merged "zz-test-Source Cat ${suffix}"`, {
        timeout: 10000,
      });

      // Capture Categories screenshots at 1440 / 1280 / 390
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'categories-1440.png') });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(200);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'categories-1280.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(250);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'categories-390.png') });

      // Settings plain-language payments copy check
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/admin/settings', { waitUntil: 'networkidle' });
      await expect(page.locator('main')).toContainText('Direct UPI Payments');
      await expect(page.locator('main')).toContainText('UPI ID *');
      await expect(page.locator('main')).toContainText('Account Holder Name *');
      await expect(page.locator('main')).toContainText('Studio UPI Account Verified');
      await expect(page.locator('main')).not.toContainText('Active source of truth: Studio Settings');
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'settings-payments-1440.png') });
    } finally {
      await ctx.request
        .patch('http://127.0.0.1:3000/api/admin/settings', { data: { gstStatus: originalGstStatus } })
        .catch(() => {});
      await prisma.category.deleteMany({ where: { slug: { in: [srcSlug, dstSlug] } } });
      await ctx.close();
      await prisma.$disconnect();
    }
  });
});
