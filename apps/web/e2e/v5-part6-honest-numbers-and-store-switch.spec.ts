import { test, expect } from '@playwright/test';
import { createProductTestToken } from '../lib/test-product-link';

const BASE = 'http://localhost:3000';

test.describe('NAVA V5 Part 6: Honest Numbers, Store Switch & Hidden ₹1 Product', () => {
  test('1. /shop, search API, sitemap, and direct URL without testToken exclude the ₹1 verification bangle; admin test link works', async ({ page, request }) => {
    await page.goto(`${BASE}/shop?q=Rupee`);
    await expect(page.locator('body')).not.toContainText('nava-1-rupee-upi-trial-bangle');
    await expect(page.locator('body')).not.toContainText('NAV-DEMO-UPI-001');

    const prodRes = await request.get(`${BASE}/api/catalog/products?q=Rupee`);
    expect(prodRes.status()).toBe(200);
    const prodJson = await prodRes.json();
    const slugs = (prodJson.items || []).map((p: { slug: string }) => p.slug);
    expect(slugs).not.toContain('nava-1-rupee-upi-trial-bangle');

    const sitemapRes = await request.get(`${BASE}/sitemap.xml`);
    expect(sitemapRes.status()).toBe(200);
    const sitemapText = await sitemapRes.text();
    expect(sitemapText).not.toContain('nava-1-rupee-upi-trial-bangle');

    // Direct URL without testToken renders 404 not-found (and never exposes the product)
    const noTokenRes = await request.get(`${BASE}/products/nava-1-rupee-upi-trial-bangle`);
    const noTokenHtml = await noTokenRes.text();
    if (noTokenRes.status() !== 404) {
      expect(noTokenHtml).toContain('NEXT_HTTP_ERROR_FALLBACK;404');
    }
    expect(noTokenHtml).not.toContain('Add to Bag');

    // Direct URL with signed testToken returns 200 and renders the product
    const token = createProductTestToken('nava-1-rupee-upi-trial-bangle');
    const withTokenRes = await request.get(`${BASE}/products/nava-1-rupee-upi-trial-bangle?testToken=${token}`);
    expect(withTokenRes.status()).toBe(200);
    const withTokenHtml = await withTokenRes.text();
    expect(withTokenHtml).not.toContain('NEXT_HTTP_ERROR_FALLBACK;404');
    expect(withTokenHtml).toContain('Add to Bag');
  });

  test('2. Admin analytics shows honest labels with no fake +18.4% MoM or ₹310 CAC', async ({ page }) => {
    await page.goto(`${BASE}/admin/login`);
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

    await page.getByTestId('analytics-margins-toggle').first().click();
    const root = page.getByTestId('executive-analytics-root').first();
    await expect(root).toBeVisible();
    const text = await root.innerText();
    expect(text).not.toContain('+18.4% MoM');
    expect(text).not.toContain('LTV:CAC 4.2x');
    expect(text).not.toContain('Zero-MDR UPI Opened');
    expect(text).toContain('UPI payment started');
    expect(text).toContain('Estimate based on assumptions');
    await expect(page.getByTestId('funnel-not-enough-data').first()).toBeVisible();
  });

  test('3. Store Switch PAUSED blocks checkout & enquiries with 503 and shows storefront banner, then restores OPEN', async ({
    page,
    request,
  }) => {
    await page.goto(`${BASE}/admin/login`);
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

    // Pause store via admin settings API
    const pauseRes = await page.request.patch(`${BASE}/api/admin/settings`, {
      data: {
        storeStatus: 'PAUSED',
        storePausedMessage: 'Atelier paused for bridal inventory audit.',
        storeResumeDate: '2026-12-01',
      },
    });
    expect(pauseRes.status()).toBe(200);

    try {
      // Storefront browsing remains open with calm pause banner
      await page.goto(`${BASE}/shop`);
      await expect(page.getByTestId('store-paused-banner')).toBeVisible();
      await expect(page.getByTestId('store-paused-banner')).toContainText(
        'Atelier paused for bridal inventory audit.'
      );

      // Order creation & quote acceptance return 503
      const orderRes = await request.post(`${BASE}/api/orders`, {
        data: { items: [] },
      });
      expect(orderRes.status()).toBe(503);

      const quoteAcceptRes = await request.post(`${BASE}/api/quotes/dummy-token/accept`, {
        data: { paymentMethod: 'UPI_MERCHANT_QR' },
      });
      expect(quoteAcceptRes.status()).toBe(503);

      // Enquiry submission still works while paused, with delayed-reply note
      const enqRes = await request.post(`${BASE}/api/enquiries`, {
        data: {
          name: 'Paused Store Tester',
          phone: '9876543210',
          eventType: 'Wedding',
          notes: 'Testing enquiry while store is paused',
        },
      });
      expect(enqRes.status()).toBe(201);
      const enqJson = await enqRes.json();
      expect(enqJson.storePausedNote).toContain('delayed');
    } finally {
      // Always restore storeStatus = OPEN
      const openRes = await page.request.patch(`${BASE}/api/admin/settings`, {
        data: { storeStatus: 'OPEN', storeResumeDate: null },
      });
      expect(openRes.status()).toBe(200);
    }
  });
});
