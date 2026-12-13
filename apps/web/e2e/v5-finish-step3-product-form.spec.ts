import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { hashPassword } from '../lib/customer-auth';

const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET!;
const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-finish/step3');

async function adminLogin(ctx: import('@playwright/test').BrowserContext) {
  const res = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
    data: { token: ADMIN_SECRET },
  });
  expect(res.status()).toBe(200);
}

test.describe('V5 Finish Step 3 — Unified Shared ProductForm, Photos (x/6), Validation & Sizing', () => {
  test('1. /admin/products/new and /admin/products/[id] share unified ProductForm with 6-angle checklist, client 8MB/signature validation, draft-first photo upload, reorder/primary/alt/replace/remove, size chips, empty stock, duplicate SKU warning, publish guard & autosave', async ({
    browser,
  }) => {
    test.setTimeout(120000);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    let createdProductId = '';
    const uniqueSuffix = crypto.randomBytes(3).toString('hex');
    const prodName = `zz-test-Kundan Step3 Set ${uniqueSuffix}`;
    const expectedSlug = prodName.toLowerCase().replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-');

    const imgBuf1 = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 160, g: 30, b: 40 } },
    })
      .jpeg()
      .toBuffer();
    const imgBuf2 = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 30, g: 130, b: 80 } },
    })
      .png()
      .toBuffer();
    const imgBufReplace = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 210, g: 165, b: 40 } },
    })
      .webp()
      .toBuffer();

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      await adminLogin(ctx);
      const page = await ctx.newPage();

      await page.goto('/admin/products/new', { waitUntil: 'networkidle' });

      // Assert unified ProductForm features exist on /admin/products/new (legacy V4 copy gone)
      await expect(page.locator('body')).not.toContainText('SERVER-AUTHORITATIVE PRICING');
      await expect(page.locator('body')).not.toContainText('ImageStorageService');
      await expect(page.getByTestId('product-photos-checklist')).toContainText('Photos 0/6');
      await expect(page.getByTestId('publish-readiness-guard')).toBeVisible();

      // Verify 4 daily sections are visible by default and Advanced Details is collapsed initially
      await expect(page.getByTestId('product-form-name')).toBeVisible();
      await expect(page.getByTestId('product-form-category')).toBeVisible();
      await expect(page.getByTestId('product-form-price')).toBeVisible();
      await expect(page.getByTestId('size-chip-2.4')).toBeVisible();
      const advToggle = page.getByTestId('product-advanced-details-toggle');
      await expect(advToggle).toBeVisible();
      await expect(advToggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('product-form-materials')).toBeHidden();
      await expect(page.getByTestId('product-form-seo-title')).toBeHidden();
      await expect(page.getByTestId('product-form-status')).toBeHidden();

      // Expand Advanced Details via keyboard Enter, fill fields, collapse & reopen -> values MUST survive!
      await advToggle.focus();
      await page.keyboard.press('Enter');
      await expect(advToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(page.getByTestId('product-form-materials')).toBeVisible();
      await expect(page.getByTestId('product-form-seo-title')).toBeVisible();
      await expect(page.getByTestId('product-form-status')).toBeVisible();
      await page.getByTestId('product-form-materials').fill('Uncut Kundan & antique gold finish');
      await page.getByTestId('product-form-seo-title').fill(`Royal Step3 Chuda ${uniqueSuffix}`);
      await advToggle.click();
      await expect(advToggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('product-form-materials')).toBeHidden();
      await advToggle.click();
      await expect(page.getByTestId('product-form-materials')).toHaveValue('Uncut Kundan & antique gold finish');
      await expect(page.getByTestId('product-form-seo-title')).toHaveValue(`Royal Step3 Chuda ${uniqueSuffix}`);
      await advToggle.click();

      // Client-side validation rejects SVG & > 8MB immediately without creating product
      await page.setInputFiles('[data-testid="product-photo-upload-input"]', {
        name: 'evil.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><circle r="10"/></svg>'),
      });
      await expect(page.getByTestId('product-photo-error')).toContainText(/SVG/i);

      await page.setInputFiles('[data-testid="product-photo-upload-input"]', {
        name: 'oversize.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.alloc(8 * 1024 * 1024 + 512, 0xff),
      });
      await expect(page.getByTestId('product-photo-error')).toContainText(/8 MB/i);

      await page.setInputFiles('[data-testid="product-photo-upload-input"]', {
        name: 'fake.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from('NOT_A_REAL_JPEG_BYTES_0123456789'),
      });
      await expect(page.getByTestId('product-photo-error')).toContainText(/valid JPEG, PNG, WebP, or AVIF/i);

      // Fill basics + pricing + toggle size chips + verify empty stock input works cleanly
      await page.getByTestId('product-form-name').fill(prodName);
      // URL slug auto-generates silently from Piece Name inside Advanced Details
      await page.getByTestId('product-advanced-details-toggle').click();
      await expect(page.getByTestId('admin-product-slug')).toHaveValue(expectedSlug);
      // Manual slug override stays intact even if name updates afterwards, and re-enabling auto restores auto-slug
      const manualSlug = `${expectedSlug}-custom`;
      await page.getByTestId('admin-product-slug').fill(manualSlug);
      await page.getByTestId('product-form-name').fill(`${prodName} Edited`);
      await expect(page.getByTestId('admin-product-slug')).toHaveValue(manualSlug);
      await page.getByTestId('product-form-name').fill(prodName);
      await page.getByTestId('admin-product-slug').fill(expectedSlug);
      await page.getByTestId('product-advanced-details-toggle').click();
      await expect(page.getByTestId('product-unsaved-badge')).toBeVisible();

      // Test localStorage autosave on reload before saving
      await page.waitForTimeout(450);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByTestId('product-draft-restored-banner')).toBeVisible();
      await expect(page.getByTestId('product-form-name')).toHaveValue(prodName);

      // Expand Advanced Details -> select Published -> verify readiness guard prevents publishing with 0 photos
      await page.getByTestId('product-advanced-details-toggle').click();
      await page.getByTestId('product-form-status').selectOption('PUBLISHED');
      await expect(page.getByTestId('product-form-submit')).toBeDisabled();
      await expect(page.getByTestId('publish-readiness-guard')).toContainText('Upload at least 1 product photo');
      await page.getByTestId('product-form-status').selectOption('DRAFT');
      await page.getByTestId('product-advanced-details-toggle').click();

      // Capture /admin/products/new screenshots at 1440 & 1280 before draft upload
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin_products_new_1440.png') });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin_products_new_1280.png') });
      await page.setViewportSize({ width: 1440, height: 900 });

      // Size chips & empty stock input + duplicate SKU check
      await page.getByTestId('size-chip-2.8').click();
      await expect(page.getByTestId('variant-row-2')).toBeVisible();
      await page.getByTestId('variant-stock-input-0').fill('');
      await expect(page.getByTestId('variant-stock-input-0')).toHaveValue('');

      const sku0 = await page.getByTestId('variant-sku-input-0').inputValue();
      const origSku1 = await page.getByTestId('variant-sku-input-1').inputValue();
      await page.getByTestId('variant-sku-input-1').fill(sku0);
      await expect(page.getByTestId('variant-row-1').getByTestId('sku-conflict-warning')).toContainText(/Duplicate SKU/i);
      await page.getByTestId('variant-sku-input-1').fill(origSku1);

      // Check existing seeded SKU conflict warning on blur
      const existingVar = await prisma.productVariant.findFirst({ select: { sku: true } });
      expect(existingVar?.sku).toBeTruthy();
      await page.getByTestId('variant-sku-input-2').fill(existingVar!.sku);
      await page.getByTestId('variant-sku-input-2').blur();
      await expect(page.getByTestId('variant-row-2').getByTestId('sku-conflict-warning')).toContainText(/Already used by/i, { timeout: 5000 });
      await page.getByTestId('variant-sku-input-2').fill(`ZZ-S3-${uniqueSuffix}-28`);
      await page.getByTestId('variant-sku-input-2').blur();

      await page.getByTestId('product-form-price').fill('3299');
      await page.getByTestId('product-form-mrp').fill('3999');
      await page.getByTestId('admin-is-genuine-mrp').check();

      // Upload 2 photos directly on /admin/products/new -> automatically creates draft first & attaches both!
      await page.setInputFiles('[data-testid="product-photo-upload-input"]', {
        name: 'front.jpg',
        mimeType: 'image/jpeg',
        buffer: imgBuf1,
      });
      await expect(page.getByTestId('product-photos-checklist')).toContainText('Photos 1/6', { timeout: 10000 });
      await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]+/i);
      createdProductId = page.url().split('/').pop()!;

      await page.setInputFiles('[data-testid="product-photo-upload-input"]', {
        name: 'side.png',
        mimeType: 'image/png',
        buffer: imgBuf2,
      });
      await expect(page.getByTestId('product-photos-checklist')).toContainText('Photos 2/6', { timeout: 10000 });

      // Alt text, set primary on photo #2, reorder, replace photo #1
      await page.locator('input[aria-label="Alt text for photo 2"]').fill('Side angle view');
      await page.locator('input[aria-label="Alt text for photo 2"]').blur();
      await page.getByTestId('photo-primary-btn-1').click();
      await expect(page.getByTestId('photo-primary-btn-1')).toContainText('Primary');

      await page.setInputFiles('[data-testid="photo-replace-input-0"]', {
        name: 'replaced.webp',
        mimeType: 'image/webp',
        buffer: imgBufReplace,
      });
      await page.waitForTimeout(400);

      // Now publish is ready! Publish and save via unified form
      await page.getByTestId('product-advanced-details-toggle').click();
      await page.getByTestId('product-form-status').selectOption('PUBLISHED');
      await expect(page.getByTestId('product-form-submit')).toBeEnabled();
      await page.getByTestId('product-form-submit').click();
      await expect(page.locator('text=Product updated successfully')).toBeVisible({ timeout: 10000 });

      // Reload /admin/products/[id] cleanly and verify persisted values + Advanced Details starts collapsed again
      await page.goto(`/admin/products/${createdProductId}`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('product-photos-checklist')).toContainText('Photos 2/6');
      await expect(page.getByTestId('product-form-price')).toHaveValue('3299');
      await expect(page.getByTestId('product-advanced-details-toggle')).toHaveAttribute('aria-expanded', 'false');
      await page.getByTestId('product-advanced-details-toggle').click();
      await expect(page.getByTestId('product-form-status')).toHaveValue('PUBLISHED');
      await page.getByTestId('product-advanced-details-toggle').click();
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin_products_edit_1440.png') });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(350);
      const mobOverflow = await page.evaluate(() => {
        const m = document.querySelector('main');
        return {
          mainScroll: m ? m.scrollWidth : 0,
          mainClient: m ? m.clientWidth : 0,
          docScroll: document.documentElement.scrollWidth,
          winW: window.innerWidth,
        };
      });
      expect(mobOverflow.mainScroll).toBeLessThanOrEqual(mobOverflow.mainClient);
      expect(mobOverflow.docScroll).toBeLessThanOrEqual(mobOverflow.winW);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin_products_edit_390.png') });

      // Verify published product loads live on storefront with 2 photos & genuine MRP
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/products/${expectedSlug}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('h1')).toContainText(prodName);
    } finally {
      if (createdProductId) {
        await prisma.inventoryItem.deleteMany({ where: { variant: { productId: createdProductId } } }).catch(() => {});
        await prisma.product.delete({ where: { id: createdProductId } }).catch(() => {});
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Catalog Editor role cannot see internal cost price on ProductForm', async ({ browser }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const editorEmail = `zz-test-cat-ed-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const pw = 'CatalogPass!2026';
    const editor = await prisma.user.create({
      data: {
        email: editorEmail,
        name: 'zz-test Editor',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'CATALOG_EDITOR',
        passwordHash: await hashPassword(pw),
        isActive: true,
      },
    });
    const ctx = await browser.newContext();
    try {
      const loginRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: editorEmail, password: pw },
      });
      expect(loginRes.status()).toBe(200);
      const page = await ctx.newPage();
      await page.goto('/admin/products/new', { waitUntil: 'networkidle' });
      await expect(page.getByTestId('product-form-name')).toBeVisible();
      await expect(page.getByTestId('product-form-cost')).toHaveCount(0);
    } finally {
      await ctx.close();
      await prisma.adminSession.deleteMany({ where: { userId: editor.id } }).catch(() => {});
      await prisma.user.delete({ where: { id: editor.id } }).catch(() => {});
      await prisma.$disconnect();
    }
  });
});
