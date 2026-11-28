import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import { hashPassword } from '../lib/customer-auth';

test.describe('NAVA V5 Batch 1 Catch-Up Fixes', () => {
  test('1. Checkout UI calls /api/checkout/cod-eligibility and shows calm explanation + suggests UPI when pincode is blocked', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const ownerEmail = `v5-cu-owner-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const ownerPass = 'OwnerPass!2026';
    await prisma.user.create({
      data: {
        email: ownerEmail,
        name: 'CatchUp Owner',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'SUPER_ADMIN',
        passwordHash: await hashPassword(ownerPass),
        isActive: true,
      },
    });

    const ownerCtx = await browser.newContext();
    const buyerCtx = await browser.newContext();

    try {
      await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: ownerEmail, password: ownerPass },
      });
      await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { codEnabled: true, codBlockedPincodes: ['560099'] },
      });

      const product = await prisma.product.findFirst({
        where: {
          status: 'PUBLISHED',
          slug: { not: 'nava-1-rupee-upi-trial-bangle' },
          variants: { some: { isActive: true, inventoryItem: { availableQty: { gt: 5 } } } },
        },
        include: { variants: { where: { isActive: true }, take: 1 } },
      });
      expect(product).toBeTruthy();

      const page = await buyerCtx.newPage();
      await page.goto(`http://127.0.0.1:3000/products/${product!.slug}`, { waitUntil: 'domcontentloaded' });
      const addBtn = page.getByRole('button', { name: /Add to Bag|Quick Add/i }).first();
      await addBtn.click();
      await page.goto('http://127.0.0.1:3000/checkout', { waitUntil: 'domcontentloaded' });
      const pinInput = page.locator('input[name="postalCode"]');
      await pinInput.fill('560099');

      const codReason = page.getByTestId('cod-ineligible-reason');
      await expect(codReason).toBeVisible({ timeout: 10000 });
      await expect(codReason).toContainText('560099');
      await expect(codReason).toContainText('UPI');
      await expect(page.locator('input[name="paymentMethod"][value="COD"]')).toBeDisabled();
      await page.close();
    } finally {
      await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { codBlockedPincodes: [] },
      }).catch(() => {});
      await ownerCtx.close();
      await buyerCtx.close();
      await prisma.$disconnect();
    }
  });

  test('2. /api/admin/reauth enforces uniform error and rate-limits after 5 failed attempts', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const email = `v5-cu-reauth-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const pass = 'ReauthPass!2026';
    await prisma.user.create({
      data: {
        email,
        name: 'CatchUp Reauth',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'SUPER_ADMIN',
        passwordHash: await hashPassword(pass),
        isActive: true,
      },
    });

    const ctx = await browser.newContext();
    try {
      await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', { data: { email, password: pass } });

      // Missing password and wrong password return the exact same error message
      const emptyRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/reauth', { data: { password: '' } });
      expect(emptyRes.status()).toBe(401);
      const emptyBody = await emptyRes.json();

      const wrongRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/reauth', { data: { password: 'wrong' } });
      expect(wrongRes.status()).toBe(401);
      const wrongBody = await wrongRes.json();
      expect(emptyBody.error).toBe(wrongBody.error);

      // Exhaust remaining 3 attempts -> 6th attempt returns 429
      for (let i = 0; i < 3; i++) {
        await ctx.request.post('http://127.0.0.1:3000/api/admin/reauth', { data: { password: 'wrong' } });
      }
      const lockedRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/reauth', { data: { password: pass } });
      expect(lockedRes.status()).toBe(429);
    } finally {
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('3. Product page ISR revalidates on-demand when price changes, archives to 404, and preserves slug redirects', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const cat = await prisma.category.findFirst();
    const adminCtx = await browser.newContext();
    const anonCtx = await browser.newContext();
    const slugA = `v5-isr-${crypto.randomBytes(3).toString('hex')}`;
    const slugB = `v5-isr-b-${crypto.randomBytes(3).toString('hex')}`;
    let prodId = '';

    try {
      await adminCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: process.env.ADMIN_AUTH_SECRET },
      });

      const createRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/catalog/products', {
        data: {
          name: 'ISR Verification Bangle',
          slug: slugA,
          pricePaise: 123400,
          categoryId: cat!.id,
          status: 'PUBLISHED',
          images: [{ url: 'https://media.test-gate.navacreations.local/products/isr.webp', isPrimary: true }],
          variants: [{ sku: `SKU-${slugA}`, title: '2.4', size: '2.4', pricePaise: 123400, mrpPaise: 123400, initialStock: 5 }],
        },
      });
      expect(createRes.status()).toBe(201);
      prodId = (await createRes.json()).product.id;

      // Initial render caches 1,234
      const res1 = await anonCtx.request.get(`http://127.0.0.1:3000/products/${slugA}`);
      expect(res1.status()).toBe(200);
      expect(await res1.text()).toContain('1,234');

      // Update price -> on-demand revalidatePath refreshes ISR cache immediately
      await adminCtx.request.put(`http://127.0.0.1:3000/api/admin/catalog/products/${prodId}`, {
        data: { pricePaise: 234500 },
      });
      const res2 = await anonCtx.request.get(`http://127.0.0.1:3000/products/${slugA}`);
      expect(await res2.text()).toContain('2,345');

      // Slug change -> old slug redirects to new slug
      await adminCtx.request.put(`http://127.0.0.1:3000/api/admin/catalog/products/${prodId}`, {
        data: { slug: slugB },
      });
      const page = await anonCtx.newPage();
      await page.goto(`http://127.0.0.1:3000/products/${slugA}`, { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(new RegExp(`/products/${slugB}$`), { timeout: 10000 });
      await page.close();

      // Archive -> 404 on API & not-found on storefront
      await adminCtx.request.delete(`http://127.0.0.1:3000/api/admin/catalog/products/${prodId}`);
      const archApi = await anonCtx.request.get(`http://127.0.0.1:3000/api/catalog/products/${slugB}`);
      expect(archApi.status()).toBe(404);
      const archHtml = await (await anonCtx.request.get(`http://127.0.0.1:3000/products/${slugB}`)).text();
      expect(archHtml).toContain('could not be found');
    } finally {
      if (prodId) {
        await prisma.inventoryItem.deleteMany({ where: { variant: { productId: prodId } } }).catch(() => undefined);
        await prisma.product.delete({ where: { id: prodId } }).catch(() => undefined);
      }
      await adminCtx.close();
      await anonCtx.close();
      await prisma.$disconnect();
    }
  });
});
