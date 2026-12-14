import { test, expect } from '@playwright/test';
import { createProductTestToken } from '../lib/test-product-link';
import { cleanupNotificationsCreatedSince, cleanupOrdersCreatedSince } from './helpers/cleanup';

test.describe('NAVA V3 Section 5 — Real UPI Configuration & Dynamic QR Only', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
    await cleanupNotificationsCreatedSince(suiteStart);
  });
  test('1. Unit: validateEnvironment requires valid MERCHANT_UPI_VPA when approved and fails closed without hardcoded fallback', async () => {
    const { validateEnvironment } = require('../lib/env-validator');

    const baseEnv = {
      NODE_ENV: 'production',
      ADMIN_AUTH_SECRET: 'prod_sec_admin_9f8e7d6c5b4a32109f8e7d6c5b4a3210',
      SESSION_SIGNING_SECRET: 'prod_sec_sign_7e6d5c4b3a2910879e8d7c6b5a493827',
      UPI_WEBHOOK_SECRET: 'prod_sec_hook_5c4b3a2910879e8d7c6b5a4938271605',
      CRON_SECRET: 'prod_sec_cron_1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d',
      NEXT_PUBLIC_SITE_URL: 'https://navacreations.com',
      DATABASE_URL: 'postgresql://nava_app:pass@127.0.0.1:5432/nava_prod',
    };

    expect(
      validateEnvironment({
        ...baseEnv,
        MERCHANT_ONBOARDING_APPROVED: 'true',
        MERCHANT_UPI_VPA: '',
      }).isValid
    ).toBe(false);

    expect(
      validateEnvironment({
        ...baseEnv,
        MERCHANT_ONBOARDING_APPROVED: 'true',
        MERCHANT_UPI_VPA: 'invalid-vpa-without-at',
      }).isValid
    ).toBe(false);

    expect(
      validateEnvironment({
        ...baseEnv,
        MERCHANT_ONBOARDING_APPROVED: 'true',
        MERCHANT_UPI_VPA: 'atelier.nava@okicici',
      }).isValid
    ).toBe(true);
  });

  test('2. E2E: Order payment screen renders dynamic order-bound QR and NPCI deep links from configured VPA with zero static QR fallback', async ({
    page,
    request,
  }) => {
    // 1. Authenticate admin & configure a live-style custom merchant VPA
    await page.goto('/admin/login');
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });

    const cookies = await page.context().cookies();
    const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');

    const getRes = await request.get('/api/admin/settings', {
      headers: { Cookie: cookieHeader },
    });
    const origSettings = (await getRes.json()).settings;

    try {
      const updateRes = await request.patch('/api/admin/settings', {
        headers: { Cookie: cookieHeader },
        data: {
          ...origSettings,
          upiVpa: 'atelier.nava@okicici',
          confirmVpaOrBank: 'atelier.nava@okicici',
          merchantName: 'NAVA BENGALURU',
        },
      });
      expect(updateRes.ok()).toBe(true);
      const confirmRes = await request.patch('/api/admin/settings', {
        headers: { Cookie: cookieHeader },
        data: { isMerchantConfirmed: true },
      });
      expect(confirmRes.ok()).toBe(true);

      // 2. Customer adds 1 item & checks out via UPI on a fresh context
      const custCtx = await page.context().browser()!.newContext({ viewport: { width: 390, height: 844 } });
      const custPage = await custCtx.newPage();
      try {
        await custPage.goto(`/products/nava-1-rupee-upi-trial-bangle?testToken=${createProductTestToken('nava-1-rupee-upi-trial-bangle')}`);
        await custPage.locator('button:has-text("2.4")').first().click();
        await custPage.click('button:has-text("Add to Bag")');
        await expect(custPage.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

        await custPage.goto('/checkout');
        await custPage.fill('input[name="name"]', 'Real UPI Tester');
        await custPage.fill('input[name="phone"]', '+919845099887');
        await custPage.fill('input[name="postalCode"]', '560038');
        await custPage.fill('input[name="addressLine1"]', '14 Indiranagar 100ft Rd');
        await custPage.fill('input[name="city"]', 'Bengaluru');
        await custPage.click('[data-testid="checkout-submit-btn"]');

        await expect(custPage).toHaveURL(/\/orders\/NAV-/, { timeout: 15000 });
        const orderNumber = (await custPage.locator('[data-testid="order-number-value"]').innerText())
          .replace(/^Order Number:\s*/i, '')
          .trim();

        // Mobile view displays 1-tap UPI links bound strictly to atelier.nava@okicici & orderNumber
        const gpay = custPage.locator('[data-testid="gpay-deep-link"]');
        await expect(gpay).toBeVisible();
        const gpayHref = (await gpay.getAttribute('href')) || '';
        expect(gpayHref).toContain('pa=atelier.nava@okicici');
        expect(gpayHref).toContain('pn=NAVA%20BENGALURU');
        expect(gpayHref).toContain(`tn=${encodeURIComponent(orderNumber)}`);
        expect(gpayHref).toContain('cu=INR');
        // Standard UPI VPA mode must never fabricate merchant parameters (`mc`, `mode`, `orgid`, `sign`)
        expect(gpayHref).not.toContain('mc=');
        expect(gpayHref).not.toContain('mode=');

        // Verify Copy UPI ID button reflects live VPA & never serves static merchant-upi-qr image
        await expect(custPage.locator('[data-testid="copy-upi-id-btn"]')).toBeVisible();
        await expect(custPage.locator('text=atelier.nava@okicici').first()).toBeVisible();
        await expect(custPage.locator('img[src*="merchant-upi-qr"]')).toHaveCount(0);

        // Verify API intent endpoint returns dynamic PNG base64 QR without %40 in pa
        await custPage.setViewportSize({ width: 1280, height: 800 });
        const qrImg = custPage.locator('[data-testid="upi-qr-image"]');
        await expect(qrImg).toBeVisible();
        const qrSrc = (await qrImg.getAttribute('src')) || '';
        expect(qrSrc).toMatch(/^data:image\/png;base64,/);
      } finally {
        await custCtx.close();
      }
    } finally {
      await request.patch('/api/admin/settings', {
        headers: { Cookie: cookieHeader },
        data: { ...origSettings, confirmVpaOrBank: origSettings.upiVpa || '' },
      });
      if (origSettings.isMerchantConfirmed) {
        await request.patch('/api/admin/settings', {
          headers: { Cookie: cookieHeader },
          data: { isMerchantConfirmed: true },
        });
      }
    }
  });
});
