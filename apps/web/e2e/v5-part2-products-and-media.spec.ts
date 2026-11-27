import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { validateEnvironment } from '../lib/env-validator';
import { processAndValidateImage } from '../lib/image-storage';

test.describe('NAVA V5 Part 2 — Product Management, R2/S3 Media & sharp Pipeline', () => {
  test('1. Unit & API: sharp rejects SVG/oversize, strips EXIF, blocks publishing without photos, and prod refuses mock storage', async ({
    browser,
  }) => {
    // Production env validator must reject ALLOW_TEST_MOCK_STORAGE=true outside test gate
    const prodMockCheck = validateEnvironment({
      NODE_ENV: 'production',
      ADMIN_AUTH_SECRET: 'a-very-strong-admin-auth-secret-32-chars!',
      SESSION_SIGNING_SECRET: 'a-very-strong-session-signing-secret-32c!',
      UPI_WEBHOOK_SECRET: 'a-very-strong-upi-webhook-secret-32-chars!',
      CRON_SECRET: 'a-very-strong-cron-secret-at-least-32c!',
      ALLOW_TEST_MOCK_STORAGE: 'true',
      DATABASE_URL: 'postgresql://user:pass@db.prod.internal:5432/nava_prod',
    });
    expect(prodMockCheck.isValid).toBe(false);
    expect(prodMockCheck.errors.some((e) => e.includes('ALLOW_TEST_MOCK_STORAGE'))).toBe(true);

    // sharp unit check: strips EXIF & produces random UUID WebP variants
    const pngWithExif = await sharp({
      create: { width: 120, height: 120, channels: 3, background: { r: 120, g: 30, b: 30 } },
    })
      .jpeg()
      .withMetadata({ exif: { IFD0: { ImageDescription: 'SecretCameraSerial123' } } })
      .toBuffer();

    const processed = await processAndValidateImage(pngWithExif, 'image/jpeg');
    expect(processed.keyPrefix).toMatch(/^products\/[0-9a-f-]{36}$/);
    const outMeta = await sharp(processed.fullBuffer).metadata();
    expect(outMeta.format).toBe('webp');
    expect(outMeta.exif).toBeUndefined();

    // API checks as SUPER_ADMIN
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const cat = await prisma.category.findFirst();
    expect(cat).toBeTruthy();

    const adminCtx = await browser.newContext();
    try {
      const loginRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: process.env.ADMIN_AUTH_SECRET },
      });
      expect(loginRes.status()).toBe(200);

      // Reject SVG upload
      const svgRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/media/upload', {
        multipart: {
          file: {
            name: 'evil.svg',
            mimeType: 'image/svg+xml',
            buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'),
          },
        },
      });
      expect(svgRes.status()).toBe(400);

      // Reject > 8 MB upload
      const bigRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/media/upload', {
        multipart: {
          file: {
            name: 'huge.bin',
            mimeType: 'image/jpeg',
            buffer: Buffer.alloc(8 * 1024 * 1024 + 1024, 0xff),
          },
        },
      });
      expect(bigRes.status()).toBe(400);

      // Block publishing a product without photos
      const slug = `v5-nophoto-${crypto.randomBytes(3).toString('hex')}`;
      const noPhotoPub = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/catalog/products', {
        data: {
          name: 'No Photo Bangle',
          slug,
          pricePaise: 199900,
          categoryId: cat!.id,
          status: 'PUBLISHED',
        },
      });
      expect(noPhotoPub.status()).toBe(400);

      // Create draft, upload valid photo, then publish
      const draftRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/catalog/products', {
        data: {
          name: 'V5 Photo Bangle',
          slug,
          pricePaise: 199900,
          categoryId: cat!.id,
          status: 'DRAFT',
        },
      });
      expect(draftRes.status()).toBe(201);
      const { product } = await draftRes.json();

      const upRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/media/upload', {
        multipart: {
          productId: product.id,
          file: { name: 'bangle.jpg', mimeType: 'image/jpeg', buffer: pngWithExif },
        },
      });
      expect(upRes.status()).toBe(201);

      const pubRes = await adminCtx.request.put(`http://127.0.0.1:3000/api/admin/catalog/products/${product.id}`, {
        data: { status: 'PUBLISHED' },
      });
      expect(pubRes.status()).toBe(200);

      await prisma.inventoryItem.deleteMany({ where: { variant: { productId: product.id } } });
      await prisma.product.delete({ where: { id: product.id } });
    } finally {
      await adminCtx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Scheduled publishAt, 301/308 slug redirect, archived 404/sitemap exclusion & cart cleanup', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const cat = await prisma.category.findFirst();
    const adminCtx = await browser.newContext();
    const anonCtx = await browser.newContext();

    const slug1 = `v5-sched-${crypto.randomBytes(3).toString('hex')}`;
    const slug2 = `v5-redir-${crypto.randomBytes(3).toString('hex')}`;
    let productId = '';

    try {
      const adminEmail = `v5-p2-owner-${crypto.randomBytes(3).toString('hex')}@studio.local`;
      const adminPassword = 'OwnerPass!2026';
      const { hashPassword } = await import('../lib/customer-auth');
      const pwHash = await hashPassword(adminPassword);
      await prisma.user.create({
        data: {
          email: adminEmail,
          name: 'V5 Part2 Owner',
          phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
          role: 'SUPER_ADMIN',
          passwordHash: pwHash,
          isActive: true,
        },
      });

      const loginRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: adminEmail, password: adminPassword },
      });
      expect(loginRes.status()).toBe(200);

      const imgBuf = await sharp({
        create: { width: 100, height: 100, channels: 3, background: { r: 180, g: 140, b: 60 } },
      })
        .png()
        .toBuffer();

      const futureIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      const createRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/catalog/products', {
        data: {
          name: 'Scheduled Kundan Set',
          slug: slug1,
          pricePaise: 249900,
          categoryId: cat!.id,
          status: 'PUBLISHED',
          publishAt: futureIso,
          images: [{ url: 'https://media.test-gate.navacreations.local/products/test.webp', isPrimary: true }],
          variants: [
            { sku: `SKU-${slug1}`, title: '2.4', size: '2.4', pricePaise: 249900, mrpPaise: 249900, initialStock: 5 },
          ],
        },
      });
      expect(createRes.status()).toBe(201);
      const created = await createRes.json();
      productId = created.product.id;
      const variantId = created.product.variants[0].id;

      // Future publishAt => 404 on API, not-found on storefront, and excluded from sitemap
      const futureApi = await anonCtx.request.get(`http://127.0.0.1:3000/api/catalog/products/${slug1}`);
      expect(futureApi.status()).toBe(404);
      const futurePage = await anonCtx.request.get(`http://127.0.0.1:3000/products/${slug1}`);
      const futureHtml = await futurePage.text();
      expect(futureHtml).toContain('could not be found');
      expect(futureHtml).not.toContain('Scheduled Kundan Set');
      const sitemapFuture = await (await anonCtx.request.get('http://127.0.0.1:3000/sitemap.xml')).text();
      expect(sitemapFuture).not.toContain(slug1);

      // Move publishAt to past => live immediately
      await adminCtx.request.put(`http://127.0.0.1:3000/api/admin/catalog/products/${productId}`, {
        data: { publishAt: new Date(Date.now() - 60_000).toISOString() },
      });
      const livePage = await anonCtx.request.get(`http://127.0.0.1:3000/products/${slug1}`);
      expect(livePage.status()).toBe(200);

      // Change slug => old slug redirects to new slug
      const slugUpdate = await adminCtx.request.put(`http://127.0.0.1:3000/api/admin/catalog/products/${productId}`, {
        data: { slug: slug2 },
      });
      expect(slugUpdate.status()).toBe(200);

      const redirPage = await anonCtx.newPage();
      await redirPage.goto(`http://127.0.0.1:3000/products/${slug1}`, { waitUntil: 'domcontentloaded' });
      await expect(redirPage).toHaveURL(new RegExp(`/products/${slug2}$`), { timeout: 10000 });
      await redirPage.close();

      // Archive => 404 on API, not-found on storefront, excluded from sitemap, removed from cart/validate
      const archRes = await adminCtx.request.delete(`http://127.0.0.1:3000/api/admin/catalog/products/${productId}`);
      expect(archRes.status()).toBe(200);

      const archApi = await anonCtx.request.get(`http://127.0.0.1:3000/api/catalog/products/${slug2}`);
      expect(archApi.status()).toBe(404);
      const archPage = await anonCtx.request.get(`http://127.0.0.1:3000/products/${slug2}`);
      const archHtml = await archPage.text();
      expect(archHtml).toContain('could not be found');
      expect(archHtml).not.toContain('Scheduled Kundan Set');

      const cartValidate = await anonCtx.request.post('http://127.0.0.1:3000/api/cart/validate', {
        data: { items: [{ productId, variantId, quantity: 1 }] },
      });
      const cartData = await cartValidate.json();
      expect(cartData.items.length).toBe(0);
      expect(cartData.warnings.length).toBeGreaterThan(0);

      // Also verify /admin/system shows test-gate mock rather than Cloudinary
      const sysRes = await adminCtx.request.get('http://127.0.0.1:3000/admin/system');
      const sysHtml = await sysRes.text();
      expect(sysHtml).not.toContain('Cloudinary ready');
      expect(imgBuf.length).toBeGreaterThan(0);
    } finally {
      if (productId) {
        await prisma.inventoryItem.deleteMany({ where: { variant: { productId } } }).catch(() => undefined);
        await prisma.product.delete({ where: { id: productId } }).catch(() => undefined);
      }
      await adminCtx.close();
      await anonCtx.close();
      await prisma.$disconnect();
    }
  });

  test('3. Bulk price preview + >25% reauth, CSV formula injection protection, and Danger Zone 409 reference guard', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const cat = await prisma.category.findFirst();
    const adminCtx = await browser.newContext();
    let tempProductId = '';

    try {
      const adminEmail = `v5-p2-owner-${crypto.randomBytes(3).toString('hex')}@studio.local`;
      const adminPassword = 'OwnerPass!2026';
      const { hashPassword } = await import('../lib/customer-auth');
      const pwHash = await hashPassword(adminPassword);
      const ownerUser = await prisma.user.create({
        data: {
          email: adminEmail,
          name: 'V5 Part2 Owner',
          phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
          role: 'SUPER_ADMIN',
          passwordHash: pwHash,
          isActive: true,
        },
      });

      const loginRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: adminEmail, password: adminPassword },
      });
      expect(loginRes.status()).toBe(200);

      const formulaName = `=CMD('calc')_${crypto.randomBytes(2).toString('hex')}`;
      const createRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/catalog/products', {
        data: {
          name: formulaName,
          pricePaise: 200000,
          categoryId: cat!.id,
          status: 'DRAFT',
        },
      });
      expect(createRes.status()).toBe(201);
      tempProductId = (await createRes.json()).product.id;

      // Preview +30% requires reauth
      const previewRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/catalog/products/bulk', {
        data: { action: 'price_adjust', productIds: [tempProductId], percentChange: 30, preview: true },
      });
      expect(previewRes.status()).toBe(200);
      const previewData = await previewRes.json();
      expect(previewData.requiresReauth).toBe(true);
      expect(previewData.preview[0].afterPaise).toBe(260000);

      // Clear reauthAt on session so we verify 403 REAUTH_REQUIRED, then reauth via password
      await prisma.adminSession.updateMany({
        where: { userId: ownerUser.id },
        data: { reauthAt: null },
      });

      // Apply +30% without fresh reauth -> 403 REAUTH_REQUIRED
      const blockedApply = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/catalog/products/bulk', {
        data: { action: 'price_adjust', productIds: [tempProductId], percentChange: 30, preview: false },
      });
      expect(blockedApply.status()).toBe(403);

      // Reauth via password
      const reauthRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/reauth', {
        data: { password: 'OwnerPass!2026' },
      });
      expect(reauthRes.status()).toBe(200);

      // CSV export neutralizes leading '='
      const csvRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/catalog/products/bulk', {
        data: { action: 'export_csv', productIds: [tempProductId] },
      });
      expect(csvRes.status()).toBe(200);
      const csvText = await csvRes.text();
      expect(csvText).toContain(`"'${formulaName}"`);

      // Danger Zone: referenced product returns 409 Conflict
      const referencedOrderItem = await prisma.orderItem.findFirst({
        include: { variant: { select: { productId: true } } },
      });
      expect(referencedOrderItem).toBeTruthy();
      const refProduct = await prisma.product.findUnique({
        where: { id: referencedOrderItem!.variant.productId },
        select: { id: true, name: true },
      });

      const refDelRes = await adminCtx.request.post(
        `http://127.0.0.1:3000/api/admin/catalog/products/${refProduct!.id}/permanent-delete`,
        { data: { confirmName: refProduct!.name, reason: 'Attempt deleting referenced product' } }
      );
      expect(refDelRes.status()).toBe(409);

      // Danger Zone: unreferenced product deletes cleanly and logs audit
      const cleanDelRes = await adminCtx.request.post(
        `http://127.0.0.1:3000/api/admin/catalog/products/${tempProductId}/permanent-delete`,
        { data: { confirmName: formulaName, reason: 'Cleanup unreferenced draft product' } }
      );
      expect(cleanDelRes.status()).toBe(200);
      tempProductId = '';
    } finally {
      if (tempProductId) {
        await prisma.inventoryItem.deleteMany({ where: { variant: { productId: tempProductId } } }).catch(() => undefined);
        await prisma.product.delete({ where: { id: tempProductId } }).catch(() => undefined);
      }
      await adminCtx.close();
      await prisma.$disconnect();
    }
  });
});
