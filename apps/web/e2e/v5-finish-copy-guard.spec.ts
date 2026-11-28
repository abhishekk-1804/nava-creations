import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { BANNED_ANALYTICS_CLAIMS, findCopyGuardViolations } from '../lib/copy-guard';
import { saveScreenshotSafely } from './helpers/screenshot';

const BASE = 'http://127.0.0.1:3000';
const SHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-finish/step1');

const PUBLIC_ROUTES = [
  '/',
  '/shop',
  '/products/ruby-jadau-bridal-chuda',
  '/cart',
  '/checkout',
  '/track',
  '/login',
  '/register',
  '/contact',
  '/corporate-gifting',
  '/about',
  '/lookbook/bridal-edit-2026',
  '/policies/privacy',
  '/policies/returns',
  '/policies/shipping',
  '/policies/terms',
  '/categories/handmade-bangles',
  '/collections/bridal-edit-2026',
];

const ADMIN_ROUTES = [
  '/admin',
  '/admin/products',
  '/admin/products/new',
  '/admin/products/prod-kundan-bridal-01',
  '/admin/categories',
  '/admin/collections',
  '/admin/inventory',
  '/admin/orders',
  '/admin/orders/NAV-8821K9M4P7X2',
  '/admin/payments',
  '/admin/enquiries',
  '/admin/promotions',
  '/admin/reviews',
  '/admin/content',
  '/admin/settings',
  '/admin/staff',
  '/admin/audit',
  '/admin/security',
  '/admin/system',
  '/admin/readiness',
  '/admin/danger-zone',
];

test.describe('NAVA V5 Step 1 — Copy Guard, Human Labels & Zero Hardcoded Claims', () => {
  test('1. Static check: analytics and dashboard files contain zero hardcoded marketing numbers and include empty-state fallback', () => {
    const analyticsUi = fs.readFileSync(
      path.resolve(__dirname, '../components/admin/executive-analytics.tsx'),
      'utf8'
    );
    const analyticsService = fs.readFileSync(
      path.resolve(__dirname, '../lib/analytics-service.ts'),
      'utf8'
    );
    const dashboardPage = fs.readFileSync(
      path.resolve(__dirname, '../app/admin/page.tsx'),
      'utf8'
    );

    const combined = `${analyticsUi}\n${analyticsService}\n${dashboardPage}`;
    for (const pattern of BANNED_ANALYTICS_CLAIMS) {
      expect(combined, `Banned analytics claim matched: ${pattern}`).not.toMatch(pattern);
    }
    expect(analyticsUi).toContain('No sales yet');
    expect(analyticsService).toContain('No sales yet');
  });

  test('2. Browser crawl: every storefront and admin route (desktop & mobile) passes copy guard and displays humanized top-bar role label', async ({
    browser,
  }) => {
    test.setTimeout(180000);
    const violations: Array<{ width: number; route: string; hits: Array<{ id: string; label: string; sample: string }> }> = [];

    // Storefront crawl at 1440 and 390
    const pubCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const pubPage = await pubCtx.newPage();
    for (const width of [1440, 390]) {
      await pubPage.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const route of PUBLIC_ROUTES) {
        if (width === 390 && !['/', '/shop', '/products/ruby-jadau-bridal-chuda', '/track'].includes(route)) {
          continue;
        }
        await pubPage.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
        await pubPage.waitForTimeout(250);
        const text = await pubPage.evaluate(() => document.body.innerText || '');
        const hits = findCopyGuardViolations(text);
        if (hits.length > 0) violations.push({ width, route, hits });
      }
    }
    await saveScreenshotSafely(pubPage, path.join(SHOT_DIR, 'storefront_track_390.png'));
    await pubCtx.close();

    // Admin crawl at 1440, 1280, and 390
    const admCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const admPage = await admCtx.newPage();
    await admPage.goto(`${BASE}/admin/login`, { waitUntil: 'domcontentloaded' });
    await admPage.fill('input[type="email"]', 'admin@nava-creations.internal');
    await admPage.fill('input[type="password"]', 'Admin@Nava2026!');
    await admPage.click('button[type="submit"]');
    await expect(admPage).toHaveURL(/\/admin$/, { timeout: 15000 });

    // Top-bar role label must be humanized ("Super admin", never "Role: ADMIN")
    const topbarRole = admPage.getByTestId('admin-topbar-role');
    await expect(topbarRole).toBeVisible();
    await expect(topbarRole).toContainText('Role: Super admin');

    for (const width of [1440, 1280, 390]) {
      await admPage.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      for (const route of ADMIN_ROUTES) {
        if (
          width !== 1440 &&
          !['/admin', '/admin/products/new', '/admin/settings', '/admin/orders', '/admin/system'].includes(route)
        ) {
          continue;
        }
        await admPage.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
        await admPage.waitForTimeout(300);
        const text = await admPage.evaluate(() => document.body.innerText || '');
        const hits = findCopyGuardViolations(text);
        if (hits.length > 0) violations.push({ width, route, hits });
        if (route === '/admin' || route === '/admin/settings') {
          const safe = route === '/admin' ? 'admin_dashboard' : 'admin_settings';
          await saveScreenshotSafely(admPage, path.join(SHOT_DIR, `${safe}_${width}.png`));
        }
      }
    }
    await admCtx.close();

    expect(violations, `Copy guard violations found:\n${JSON.stringify(violations, null, 2)}`).toEqual([]);
  });
});
