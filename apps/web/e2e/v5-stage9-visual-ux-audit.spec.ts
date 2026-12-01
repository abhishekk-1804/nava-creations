import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import fs from 'node:fs';
import path from 'node:path';

const BASE = 'http://127.0.0.1:3000';
const SHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-final');

async function assertNoOverflowAndCleanCopy(page: import('@playwright/test').Page, label: string) {
  const metrics = await page.evaluate(() => {
    const sw = document.documentElement.scrollWidth;
    const iw = window.innerWidth;
    const bodyText = document.body.innerText || '';
    const hasUndefined = /\bundefined\b/.test(bodyText) || /\bNaN%\b/.test(bodyText);
    return { sw, iw, hasUndefined };
  });
  expect(metrics.sw, `Horizontal overflow on ${label}: scrollWidth=${metrics.sw}, innerWidth=${metrics.iw}`).toBeLessThanOrEqual(
    metrics.iw + 1
  );
  expect(metrics.hasUndefined, `Rendered undefined/NaN% on ${label}`).toBe(false);
}

test.describe('Stage 9 — Storefront Buying Experience & Admin Responsive Visual Audit', () => {
  test('1. Storefront Home, Shop, PDP, Cart & Checkout responsive audit + screenshots (1440/1280/390)', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      const sampleProduct = await prisma.product.findFirst({
        where: { status: 'PUBLISHED', isTest: false },
        orderBy: { createdAt: 'asc' },
        select: { slug: true },
      });
      const pdpPath = `/products/${sampleProduct?.slug || 'hyderabad-lac-mirror-work-chuda-set'}`;

      // Home 1440, 1280, 390
      await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(400);
      await assertNoOverflowAndCleanCopy(page, 'Home 1440');
      await page.screenshot({ path: path.join(SHOT_DIR, 'home-1440.png') });

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(200);
      await assertNoOverflowAndCleanCopy(page, 'Home 1280');

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(250);
      await assertNoOverflowAndCleanCopy(page, 'Home 390');
      await page.screenshot({ path: path.join(SHOT_DIR, 'home-390.png') });

      // Shop
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${BASE}/shop`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(400);
      await assertNoOverflowAndCleanCopy(page, 'Shop 1440');
      await page.screenshot({ path: path.join(SHOT_DIR, 'shop-1440.png') });

      // PDP + Add to Bag
      await page.goto(`${BASE}${pdpPath}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(400);
      await assertNoOverflowAndCleanCopy(page, 'PDP 1440');
      await page.screenshot({ path: path.join(SHOT_DIR, 'pdp-1440.png') });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(200);
      await assertNoOverflowAndCleanCopy(page, 'PDP 390');
      await page.screenshot({ path: path.join(SHOT_DIR, 'pdp-390.png') });

      // Add to cart -> Checkout
      const addBtn = page.getByTestId('add-to-bag-btn').or(page.locator('button:has-text("Add to Bag")')).first();
      if (await addBtn.isVisible().catch(() => false)) {
        await addBtn.click();
        await page.waitForTimeout(300);
      }

      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${BASE}/checkout`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(400);
      await assertNoOverflowAndCleanCopy(page, 'Checkout 1440');
      await page.screenshot({ path: path.join(SHOT_DIR, 'checkout-1440.png') });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(250);
      await assertNoOverflowAndCleanCopy(page, 'Checkout 390');
      await page.screenshot({ path: path.join(SHOT_DIR, 'checkout-390.png') });

      // Track
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`${BASE}/track`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(250);
      await assertNoOverflowAndCleanCopy(page, 'Track 1440');
    } finally {
      await ctx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Admin Console visual & zero-overflow audit + screenshots across 6 key routes', async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    fs.mkdirSync(SHOT_DIR, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await page.goto(`${BASE}/admin/login`, { waitUntil: 'domcontentloaded' });
      await page.fill('input[type="email"]', 'admin@nava-creations.internal');
      await page.fill('input[type="password"]', 'Admin@Nava2026!');
      await page.click('button:has-text("Authenticate Studio Session")');
      await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

      const routes: Array<{ path: string; shot: string }> = [
        { path: '/admin', shot: 'admin-home' },
        { path: '/admin/products', shot: 'admin-products' },
        { path: '/admin/orders', shot: 'admin-orders' },
        { path: '/admin/payments', shot: 'admin-payments' },
        { path: '/admin/promotions', shot: 'admin-promotions' },
        { path: '/admin/customers', shot: 'admin-customers' },
        { path: '/admin/content', shot: 'admin-content' },
      ];

      for (const r of routes) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`${BASE}${r.path}`, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(500);
        await assertNoOverflowAndCleanCopy(page, `${r.path} 1440`);
        await page.screenshot({ path: path.join(SHOT_DIR, `${r.shot}-1440.png`) });

        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(250);
        await assertNoOverflowAndCleanCopy(page, `${r.path} 390`);
        await page.screenshot({ path: path.join(SHOT_DIR, `${r.shot}-390.png`) });
      }
    } finally {
      await ctx.close();
    }
  });
});
