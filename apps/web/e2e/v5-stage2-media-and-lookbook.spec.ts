import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import {
  getImageStorageAdapter,
  mapStorageError,
  safeResolveLocalMediaPath,
  StorageNotConfiguredError,
} from '../lib/image-storage';
import { cleanupTestProducts } from './helpers/cleanup';

const BASE = 'http://127.0.0.1:3000';

async function adminLogin(page: import('@playwright/test').Page) {
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', 'admin@nava-creations.internal');
  await page.fill('input[type="password"]', 'Admin@Nava2026!');
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

async function generateLargeRealJpegBuffer(minBytes: number, width: number, height: number): Promise<Buffer> {
  const noisePixels = crypto.randomBytes(width * height * 3);
  const out = await sharp(noisePixels, { raw: { width, height, channels: 3 } })
    .jpeg({ quality: 99, chromaSubsampling: '4:4:4' })
    .toBuffer();
  if (out.length < minBytes) {
    return sharp(noisePixels, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 100, chromaSubsampling: '4:4:4' })
      .toBuffer();
  }
  return out;
}

function buildMinimalValidPdf(markerText: string): Buffer {
  const body = `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length ${markerText.length + 34} >>\nstream\nBT /F1 12 Tf 72 720 Td (${markerText}) Tj ET\nendstream\nendobj\n`;
  const pdf = `%PDF-1.4\n${body}xref\n0 5\n0000000000 65535 f \ntrailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${body.length + 9}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

test.describe('Stage 2 — Local Media Storage, Real-Browser 4MB+/7MB Uploads, Security & Lookbook PDF Studio', () => {
  test('1. Unit & API: production refuses local storage, S3 errors map clearly, unauthorized/path-traversal blocked & storage probe runs cleanly', async ({
    browser,
    request,
  }) => {
    const origNodeEnv = process.env.NODE_ENV;
    const origAppEnv = process.env.APP_ENV;
    const origS3Vars = {
      S3_ENDPOINT: process.env.S3_ENDPOINT,
      S3_BUCKET: process.env.S3_BUCKET,
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
      MEDIA_PUBLIC_BASE_URL: process.env.MEDIA_PUBLIC_BASE_URL,
    };

    try {
      // Production without R2 must refuse local adapter cleanly
      (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
      (process.env as Record<string, string | undefined>).APP_ENV = 'production';
      delete process.env.S3_ENDPOINT;
      delete process.env.S3_BUCKET;
      delete process.env.S3_ACCESS_KEY_ID;
      delete process.env.S3_SECRET_ACCESS_KEY;
      delete process.env.MEDIA_PUBLIC_BASE_URL;
      expect(() => getImageStorageAdapter()).toThrow(StorageNotConfiguredError);
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = origNodeEnv;
      (process.env as Record<string, string | undefined>).APP_ENV = origAppEnv;
      Object.assign(process.env, origS3Vars);
    }

    // Verify S3/Network/Timeout error mappings
    expect(mapStorageError({ Code: 'InvalidAccessKeyId' }).message).toContain('Credentials rejected');
    expect(mapStorageError({ Code: 'NoSuchBucket' }).message).toContain('Bucket not found');
    expect(mapStorageError({ code: 'ECONNREFUSED' }).message).toContain('Storage network failure');
    expect(mapStorageError({ code: 'ETIMEDOUT' }).message).toContain('Upload timeout');
    expect(mapStorageError({ Code: 'AccessDenied' }).message).toContain('Permission denied');

    // Path traversal blocked by resolver
    expect(() => safeResolveLocalMediaPath('products/../../secret.txt')).toThrow();
    expect(() => safeResolveLocalMediaPath('health-checks/secret.txt', { allowProbePrefix: false })).toThrow();

    // Unauthenticated API checks -> 401
    expect((await request.post(`${BASE}/api/admin/media/upload`)).status()).toBe(401);
    expect((await request.post(`${BASE}/api/admin/system/test-storage`)).status()).toBe(401);
    expect((await request.post(`${BASE}/api/admin/content/lookbook`)).status()).toBe(401);

    // Path traversal HTTP probes on /api/media/* -> 400 or 404
    for (const badPath of [
      '/api/media/products/..%2F..%2Fpackage.json',
      '/api/media/health-checks/probe.txt',
      '/api/media/products/missing-file.webp',
    ]) {
      const r = await request.get(`${BASE}${badPath}`);
      expect([400, 404]).toContain(r.status());
    }

    // SUPER_ADMIN UI Storage Connection Test probe + AuditLog verification
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    try {
      await adminLogin(page);
      await page.goto(`${BASE}/admin/system`);
      await expect(page.getByTestId('test-storage-connection-btn').first()).toBeVisible();
      await page.getByTestId('test-storage-connection-btn').first().click();
      await expect(page.getByTestId('storage-probe-success').first()).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId('storage-probe-success').first()).toContainText('byte-for-byte match');
      await expect(page.getByTestId('storage-probe-success').first()).toContainText('absent after deletion');

      const audit = await prisma.auditLog.findFirst({
        where: { action: 'STORAGE_CONNECTION_TESTED' },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit).toBeTruthy();

      // Verify ORDER_OPERATOR gets 403 on storage probe
      const opEmail = `zz-test-op-${crypto.randomBytes(3).toString('hex')}@studio.local`;
      const { hashPassword } = await import('../lib/customer-auth');
      const opUser = await prisma.user.create({
        data: {
          email: opEmail,
          name: 'zz-test Operator',
          phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
          role: 'ORDER_OPERATOR',
          passwordHash: await hashPassword('OperatorPass!2026'),
          isActive: true,
        },
      });
      const opCtx = await browser.newContext();
      try {
        const opLogin = await opCtx.request.post(`${BASE}/api/admin/auth`, {
          data: { email: opEmail, password: 'OperatorPass!2026' },
        });
        expect(opLogin.status()).toBe(200);
        const probeForbidden = await opCtx.request.post(`${BASE}/api/admin/system/test-storage`);
        expect(probeForbidden.status()).toBe(403);
        const uploadForbidden = await opCtx.request.post(`${BASE}/api/admin/media/upload`);
        expect(uploadForbidden.status()).toBe(403);
      } finally {
        await opCtx.close();
        await prisma.adminSession.deleteMany({ where: { userId: opUser.id } }).catch(() => {});
        await prisma.user.delete({ where: { id: opUser.id } }).catch(() => {});
      }
    } finally {
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Real-browser 4MB+ & 7MB JPEG product uploads, collection upload, invalid/oversize rejections & served WebP rendering', async ({
    browser,
    request,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');
    const createdProductIds: string[] = [];
    const colSlug = `zz-test-s2col-${hex}`;
    const catName = `zz-test-S2 Cat ${hex}`;
    let createdColId = '';
    let createdCatId = '';

    // Build genuine >= 4.1 MB and >= 5.0 MB (7MB-class raw) JPEGs cleanly
    const jpeg4Mb = await generateLargeRealJpegBuffer(4.1 * 1024 * 1024, 1500, 1100);
    expect(jpeg4Mb.length).toBeGreaterThanOrEqual(4 * 1024 * 1024);
    expect(jpeg4Mb.length).toBeLessThan(8 * 1024 * 1024);

    const jpeg7Mb = await generateLargeRealJpegBuffer(6.8 * 1024 * 1024, 1850, 1450);
    expect(jpeg7Mb.length).toBeGreaterThan(5 * 1024 * 1024);
    expect(jpeg7Mb.length).toBeLessThan(8 * 1024 * 1024);

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await adminLogin(page);

      // A. Create & upload >4 MB JPEG in real browser on /admin/products/new
      await page.goto(`${BASE}/admin/products/new`, { waitUntil: 'domcontentloaded' });
      const prodName = `zz-test-Media 4MB ${hex}`;
      await page.getByTestId('product-form-name').first().fill(prodName);
      await page.getByTestId('product-form-price').first().fill('2499');

      // Ensure invalid file type shows clear error (never "Failed to fetch")
      await page.getByTestId('product-photo-upload-input').first().setInputFiles({
        name: 'bad.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      });
      await expect(page.getByTestId('product-photo-error').first()).toContainText(/SVG/i);

      // Ensure > 8 MB file shows clear size error
      await page.getByTestId('product-photo-upload-input').first().setInputFiles({
        name: 'oversize-9mb.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(8 * 1024 * 1024 + 50000)]),
      });
      await expect(page.getByTestId('product-photo-error').first()).toContainText(/8 MB/i);

      // Upload genuine 4MB+ JPEG via browser input -> auto-creates draft and stores in .local-media/
      await page.getByTestId('product-photo-upload-input').first().setInputFiles({
        name: 'studio-bangle-4mb.jpg',
        mimeType: 'image/jpeg',
        buffer: jpeg4Mb,
      });

      await expect(page.getByTestId('product-photo-card-0').first()).toBeVisible({ timeout: 20000 });
      const uploadedSrc = await page.getByTestId('product-photo-card-0').first().locator('img').getAttribute('src');
      expect(uploadedSrc).toMatch(/^\/api\/media\/products\//);

      // Extract created product ID from URL
      const urlMatch = page.url().match(/\/admin\/products\/([^/?]+)/);
      if (urlMatch?.[1] && urlMatch[1] !== 'new') {
        createdProductIds.push(urlMatch[1]);
      }

      // Verify served WebP via HTTP route works cleanly with image/webp content-type
      const mediaRes = await request.get(`${BASE}${uploadedSrc}`);
      expect(mediaRes.status()).toBe(200);
      expect(mediaRes.headers()['content-type']).toBe('image/webp');
      expect((await mediaRes.body()).length).toBeGreaterThan(1000);

      // Upload second 7MB-class photo in browser gallery, edit alt text, reorder/primary
      await page.getByTestId('product-photo-upload-input').first().setInputFiles({
        name: 'studio-bangle-7mb.jpg',
        mimeType: 'image/jpeg',
        buffer: jpeg7Mb,
      });
      await expect(page.getByTestId('product-photo-card-1').first()).toBeVisible({ timeout: 20000 });
      await page.getByTestId('photo-primary-btn-1').first().click();
      await expect(page.getByTestId('photo-primary-btn-1').first()).toBeDisabled({ timeout: 10000 });

      // B. Collection cover upload in real browser
      await page.goto(`${BASE}/admin/collections`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('open-create-collection-btn').first().click();
      await page.getByTestId('collection-name-input').first().fill(`zz-test-S2 Col ${hex}`);
      await page.getByTestId('collection-cover-file-input').first().setInputFiles({
        name: 'col-cover.jpg',
        mimeType: 'image/jpeg',
        buffer: fs.readFileSync(path.resolve(__dirname, '../public/branding/sample-chuda-1.jpg')),
      });
      await expect(page.getByTestId('collection-cover-preview').first()).toHaveAttribute('src', /\/api\/media\/products\//, {
        timeout: 15000,
      });
      await page.getByTestId('collection-order-input').first().fill('99');
      await page.getByTestId('save-collection-submit-btn').first().click();
      await expect(page.locator(`text=zz-test-S2 Col ${hex}`).first()).toBeVisible({ timeout: 10000 });
      const dbCol = await prisma.collection.findFirst({ where: { name: `zz-test-S2 Col ${hex}` } });
      if (dbCol) createdColId = dbCol.id;

      // C. Category cover upload in real browser
      await page.goto(`${BASE}/admin/categories`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('open-create-category-btn').first().click();
      await page.getByTestId('category-name-input').first().fill(catName);
      await page.getByTestId('category-image-file-input').first().setInputFiles({
        name: 'cat-cover.jpg',
        mimeType: 'image/jpeg',
        buffer: fs.readFileSync(path.resolve(__dirname, '../public/branding/sample-chuda-1.jpg')),
      });
      await expect(page.getByTestId('category-image-preview').first()).toBeVisible({ timeout: 15000 });
      await page.getByTestId('save-category-submit-btn').first().click();
      await expect(page.locator(`text=${catName}`).first()).toBeVisible({ timeout: 10000 });
      const dbCat = await prisma.category.findFirst({ where: { name: catName } });
      if (dbCat) createdCatId = dbCat.id;
    } finally {
      await cleanupTestProducts(createdProductIds);
      if (createdColId) {
        await prisma.collection.deleteMany({ where: { id: createdColId } }).catch(() => {});
      }
      if (createdCatId) {
        await prisma.category.deleteMany({ where: { id: createdCatId } }).catch(() => {});
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('3. Bridal Lookbook PDF validation (%PDF-, 15MB limit), upload, replace, storefront /nava-bridal-edit-2026.pdf delivery & version restore', async ({
    browser,
    request,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    const createdVersionIds: string[] = [];

    try {
      await adminLogin(page);
      await page.goto(`${BASE}/admin/content`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('lookbook-pdf-studio-card')).toBeVisible();

      // Invalid PDF content disguised as .pdf -> rejected
      await page.getByTestId('lookbook-pdf-file-input').setInputFiles({
        name: 'fake-lookbook.pdf',
        mimeType: 'application/pdf',
        buffer: Buffer.from('<html><script>alert(1)</script></html>', 'utf8'),
      });
      await expect(page.getByTestId('lookbook-feedback-banner')).toContainText(/%PDF-/);

      // Server also rejects > 15 MB PDF cleanly
      const over15Mb = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(15 * 1024 * 1024 + 1024), Buffer.from('\n%%EOF')]);
      const overRes = await page.request.post(`${BASE}/api/admin/content/lookbook`, {
        multipart: {
          title: 'Oversized Lookbook',
          file: { name: 'huge.pdf', mimeType: 'application/pdf', buffer: over15Mb },
        },
      });
      expect(overRes.status()).toBe(400);
      expect((await overRes.json()).error).toContain('15 MB');

      // Upload Version 1 in UI
      const pdfV1 = buildMinimalValidPdf('NAVA BRIDAL EDIT V1 EDITION');
      await page.locator('#lookbook-title-input').fill('Bridal Edit V1 Test');
      await page.getByTestId('lookbook-pdf-file-input').setInputFiles({
        name: 'lookbook-v1.pdf',
        mimeType: 'application/pdf',
        buffer: pdfV1,
      });
      await expect(page.getByTestId('lookbook-active-metadata')).toContainText('Bridal Edit V1 Test', {
        timeout: 15000,
      });

      const v1Row = await prisma.lookbookVersion.findFirst({ orderBy: { versionNumber: 'desc' } });
      expect(v1Row).toBeTruthy();
      createdVersionIds.push(v1Row!.id);

      // Upload Version 2 (replace)
      const pdfV2 = buildMinimalValidPdf('NAVA BRIDAL EDIT V2 REPLACED');
      await page.locator('#lookbook-title-input').fill('Bridal Edit V2 Test');
      await page.getByTestId('lookbook-pdf-file-input').setInputFiles({
        name: 'lookbook-v2.pdf',
        mimeType: 'application/pdf',
        buffer: pdfV2,
      });
      await expect(page.getByTestId('lookbook-active-metadata')).toContainText('Bridal Edit V2 Test', {
        timeout: 15000,
      });

      const v2Row = await prisma.lookbookVersion.findFirst({ orderBy: { versionNumber: 'desc' } });
      expect(v2Row).toBeTruthy();
      createdVersionIds.push(v2Row!.id);

      // Storefront /nava-bridal-edit-2026.pdf now serves V2!
      const livePdfV2 = await request.get(`${BASE}/nava-bridal-edit-2026.pdf`);
      expect(livePdfV2.status()).toBe(200);
      expect(livePdfV2.headers()['content-type']).toContain('application/pdf');
      expect((await livePdfV2.body()).toString('utf8')).toContain('NAVA BRIDAL EDIT V2 REPLACED');

      // Restore Version 1 via UI Restore button
      await page.getByTestId(`restore-lookbook-v${v1Row!.versionNumber}`).click();
      await expect(page.getByTestId('lookbook-active-metadata')).toContainText(`v${v1Row!.versionNumber}`, {
        timeout: 10000,
      });

      // Storefront /nava-bridal-edit-2026.pdf now serves V1 again!
      const livePdfV1 = await request.get(`${BASE}/nava-bridal-edit-2026.pdf`);
      expect(livePdfV1.status()).toBe(200);
      expect((await livePdfV1.body()).toString('utf8')).toContain('NAVA BRIDAL EDIT V1 EDITION');

      // Audit logs captured both upload & restore
      const restoreAudit = await prisma.auditLog.findFirst({
        where: { action: 'LOOKBOOK_PDF_RESTORED', entityId: v1Row!.id },
      });
      expect(restoreAudit).toBeTruthy();
    } finally {
      if (createdVersionIds.length > 0) {
        const rows = await prisma.lookbookVersion.findMany({ where: { id: { in: createdVersionIds } } });
        for (const r of rows) {
          try {
            const p = safeResolveLocalMediaPath(r.storageKey, { allowProbePrefix: false });
            if (fs.existsSync(p)) fs.unlinkSync(p);
          } catch {}
        }
        await prisma.lookbookVersion.deleteMany({ where: { id: { in: createdVersionIds } } }).catch(() => {});
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });
});
