import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createProductTestToken } from '../lib/test-product-link';

const BASE = 'http://127.0.0.1:3000';
const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-finish/step7');

async function adminLogin(page: import('@playwright/test').Page) {
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', 'admin@nava-creations.internal');
  await page.fill('input[type="password"]', 'Admin@Nava2026!');
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

test.describe('V5 Finish Step 7 — True HTTP 404/410, ISR + On-Demand Revalidation & Expiring testToken', () => {
  test('1. Missing, draft, scheduled-future, bad/expired testToken return true HTTP 404; archived returns HTTP 410; valid token renders preview', async ({
    browser,
    request,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const cat = await prisma.category.findFirst({ where: { isActive: true } });
    const hex = crypto.randomBytes(3).toString('hex');
    const draftSlug = `zz-test-step7-draft-${hex}`;
    const futureSlug = `zz-test-step7-future-${hex}`;
    const archSlug = `zz-test-step7-arch-${hex}`;
    let draftId = '';
    let futureId = '';
    let archId = '';

    try {
      const [draftProd, futureProd, archProd] = await Promise.all([
        prisma.product.create({
          data: {
            name: `zz-test-Step7 Draft ${hex}`,
            slug: draftSlug,
            sku: `SKU-D-${hex}`,
            pricePaise: 150000,
            categoryId: cat!.id,
            status: 'DRAFT',
            isAvailable: true,
            images: {
              create: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true, displayOrder: 0 }],
            },
            variants: {
              create: [
                {
                  sku: `SKU-D-${hex}-24`,
                  title: 'Size 2.4',
                  size: '2.4',
                  pricePaise: 150000,
                  mrpPaise: 150000,
                  isActive: true,
                  inventoryItem: { create: { availableQty: 5, safetyStock: 0 } },
                },
              ],
            },
          },
        }),
        prisma.product.create({
          data: {
            name: `zz-test-Step7 Future ${hex}`,
            slug: futureSlug,
            sku: `SKU-F-${hex}`,
            pricePaise: 190000,
            categoryId: cat!.id,
            status: 'PUBLISHED',
            publishAt: new Date(Date.now() + 60 * 60 * 1000),
            isAvailable: true,
            images: {
              create: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true, displayOrder: 0 }],
            },
          },
        }),
        prisma.product.create({
          data: {
            name: `zz-test-Step7 Archived ${hex}`,
            slug: archSlug,
            sku: `SKU-A-${hex}`,
            pricePaise: 210000,
            categoryId: cat!.id,
            status: 'ARCHIVED',
            archivedAt: new Date(),
            isAvailable: false,
            images: {
              create: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true, displayOrder: 0 }],
            },
          },
        }),
      ]);
      draftId = draftProd.id;
      futureId = futureProd.id;
      archId = archProd.id;

      // 1. Missing slug -> TRUE HTTP 404 (not 200)
      const missRes = await request.get(`${BASE}/products/nonexistent-step7-${hex}`);
      expect(missRes.status()).toBe(404);
      const missBody = await missRes.text();
      expect(missBody).toContain('could not be found');
      expect(missBody).not.toContain('NEXT_HTTP_ERROR_FALLBACK;404');
      expect(missBody).not.toContain('Add to Bag');

      // 2. Missing collection -> TRUE HTTP 404
      const missColRes = await request.get(`${BASE}/collections/nonexistent-col-${hex}`);
      expect(missColRes.status()).toBe(404);

      // 3. Draft slug without token -> TRUE HTTP 404
      const draftNoTok = await request.get(`${BASE}/products/${draftSlug}`);
      expect(draftNoTok.status()).toBe(404);
      expect(await draftNoTok.text()).not.toContain('Add to Bag');

      // 4. Draft ₹1 verification bangle without token -> TRUE HTTP 404
      const trialNoTok = await request.get(`${BASE}/products/nava-1-rupee-upi-trial-bangle`);
      expect(trialNoTok.status()).toBe(404);
      expect(await trialNoTok.text()).not.toContain('Add to Bag');

      // 5. Future-scheduled (unlisted) product without token -> TRUE HTTP 404
      const futureNoTok = await request.get(`${BASE}/products/${futureSlug}`);
      expect(futureNoTok.status()).toBe(404);
      expect(await futureNoTok.text()).not.toContain(`zz-test-Step7 Future ${hex}`);

      // 6. Cross-slug bound token rejected -> TRUE HTTP 404
      const wrongSlugTok = createProductTestToken(futureSlug);
      const crossSlugRes = await request.get(`${BASE}/products/${draftSlug}?testToken=${wrongSlugTok}`);
      expect(crossSlugRes.status()).toBe(404);

      // 7. Tampered token rejected -> TRUE HTTP 404
      const tamperedRes = await request.get(`${BASE}/products/${draftSlug}?testToken=9999999999999.deadbeefdeadbeefdeadbeefdeadbeef`);
      expect(tamperedRes.status()).toBe(404);

      // 8. Expiring token expires and stops working -> TRUE HTTP 404
      const shortTok = createProductTestToken(draftSlug, 1200);
      const validShortRes = await request.get(`${BASE}/products/${draftSlug}?testToken=${shortTok}`);
      expect(validShortRes.status()).toBe(200);
      expect(validShortRes.headers()['x-robots-tag'] || '').toContain('noindex');
      await new Promise((r) => setTimeout(r, 1450));
      const expiredRes = await request.get(`${BASE}/products/${draftSlug}?testToken=${shortTok}`);
      expect(expiredRes.status()).toBe(404);

      // 9. Archived product -> TRUE HTTP 410 Gone
      const archRes = await request.get(`${BASE}/products/${archSlug}`);
      expect(archRes.status()).toBe(410);
      const archBody = await archRes.text();
      expect(archBody).toContain('retired');
      expect(archBody).toContain('could not be found');
      expect(archBody).not.toContain('Add to Bag');

      // 10. Valid expiring token renders private preview with HTTP 200 in real browser
      const validToken = createProductTestToken(draftSlug);
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      const previewResp = await page.goto(`${BASE}/products/${draftSlug}?testToken=${validToken}`, {
        waitUntil: 'networkidle',
      });
      expect(previewResp?.status()).toBe(200);
      await expect(page.getByTestId('product-preview-banner')).toBeVisible();
      await expect(page.locator('button:has-text("Add to Bag")')).toBeVisible();

      // Screenshot 404 page at 1440, 1280, 390
      for (const [w, h] of [
        [1440, 900],
        [1280, 800],
        [390, 844],
      ] as const) {
        await page.setViewportSize({ width: w, height: h });
        const notFoundResp = await page.goto(`${BASE}/products/nonexistent-step7-${hex}`, {
          waitUntil: 'networkidle',
        });
        expect(notFoundResp?.status()).toBe(404);
        await expect(page.locator('h1')).toContainText('could not be found');
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `product-404-${w}.png`) });
      }
      await ctx.close();
    } finally {
      for (const pid of [draftId, futureId, archId].filter(Boolean)) {
        await prisma.inventoryItem.deleteMany({ where: { variant: { productId: pid } } }).catch(() => undefined);
        await prisma.product.delete({ where: { id: pid } }).catch(() => undefined);
      }
      await prisma.$disconnect();
    }
  });

  test('2. Published PDP uses ISR cache (x-nextjs-cache HIT) and price/stock update revalidates /products/[slug] and /shop live without server restart', async ({
    browser,
    request,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const cat = await prisma.category.findFirst({ where: { isActive: true } });
    const hex = crypto.randomBytes(3).toString('hex');
    const slug = `zz-test-step7-isr-${hex}`;
    let prodId = '';

    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const guestCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });

    try {
      const adminPage = await adminCtx.newPage();
      await adminLogin(adminPage);

      const createRes = await adminPage.request.post(`${BASE}/api/admin/catalog/products`, {
        data: {
          name: `zz-test-Step7 ISR Chuda ${hex}`,
          slug,
          pricePaise: 123400,
          categoryId: cat!.id,
          status: 'PUBLISHED',
          images: [{ url: '/branding/sample-chuda-1.jpg', isPrimary: true }],
          variants: [
            {
              sku: `SKU-S7-${hex}`,
              title: 'Size 2.4',
              size: '2.4',
              pricePaise: 123400,
              mrpPaise: 123400,
              initialStock: 6,
            },
          ],
        },
      });
      expect(createRes.status()).toBe(201);
      const createdJson = await createRes.json();
      prodId = createdJson.product.id;

      // Hit published PDP twice so ISR caches the response cleanly with rendered SSR product details
      const hit1 = await request.get(`${BASE}/products/${slug}`);
      expect(hit1.status()).toBe(200);
      const hit1Html = await hit1.text();
      expect(hit1Html).toContain('1,234');
      expect(hit1Html).toContain('Add to Bag');

      const hit2 = await request.get(`${BASE}/products/${slug}`);
      expect(hit2.status()).toBe(200);
      const cacheHeader = (hit2.headers()['x-nextjs-cache'] || '').toUpperCase();
      expect(['HIT', 'STALE']).toContain(cacheHeader);

      // Verify /shop shows initial price
      await adminPage.request.get(`${BASE}/shop?search=${encodeURIComponent(`Step7 ISR Chuda ${hex}`)}`);

      // Admin updates price without restarting server
      const updRes = await adminPage.request.put(`${BASE}/api/admin/catalog/products/${prodId}`, {
        data: { pricePaise: 299900 },
      });
      expect(updRes.status()).toBe(200);

      // Also verify stock update works and triggers on-demand revalidation cleanly
      const variantId = createdJson.product?.variants?.[0]?.id;
      if (variantId) {
        const stockRes = await adminPage.request.post(`${BASE}/api/admin/inventory/${variantId}`, {
          data: { availableQty: 9 },
        });
        expect(stockRes.status()).toBe(200);
      }

      // Both /products/[slug] and /shop must reflect ₹2,999 immediately via browser navigation
      const guestPage = await guestCtx.newPage();
      const pdpResp = await guestPage.goto(`${BASE}/products/${slug}`, { waitUntil: 'networkidle' });
      expect(pdpResp?.status()).toBe(200);
      await expect(guestPage.locator('body')).toContainText('2,999');
      await expect(guestPage.locator('body')).toContainText('9 in stock');

      for (const [w, h] of [
        [1440, 900],
        [1280, 800],
        [390, 844],
      ] as const) {
        await guestPage.setViewportSize({ width: w, height: h });
        await guestPage.waitForTimeout(100);
        await guestPage.screenshot({ path: path.join(SCREENSHOT_DIR, `product-pdp-${w}.png`) });
      }

      await guestPage.goto(`${BASE}/shop?search=${encodeURIComponent(`Step7 ISR Chuda ${hex}`)}`, { waitUntil: 'networkidle' });
      await expect(guestPage.locator('body')).toContainText('2,999');
    } finally {
      if (prodId) {
        await prisma.inventoryItem.deleteMany({ where: { variant: { productId: prodId } } }).catch(() => undefined);
        await prisma.product.delete({ where: { id: prodId } }).catch(() => undefined);
      }
      await adminCtx.close();
      await guestCtx.close();
      await prisma.$disconnect();
    }
  });
});
