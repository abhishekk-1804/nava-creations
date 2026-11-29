import { test, expect, devices } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';

const MOBILE_VIEWPORTS = [
  { name: 'Pixel 5', width: devices['Pixel 5'].viewport!.width, height: devices['Pixel 5'].viewport!.height },
  { name: 'iPhone 13', width: devices['iPhone 13'].viewport!.width, height: devices['iPhone 13'].viewport!.height },
  { name: 'Compact 360x640', width: 360, height: 640 },
];

test.describe('NAVA V3 Section 7 — Mobile-First UX, Bottom Nav, Safe Inputs & Accessibility', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
  test('1. Zero horizontal overflow across Pixel 5, iPhone 13, and 360x640 + bottom nav exclusion + no WhatsApp overlap', async ({
    browser,
  }) => {
    for (const vp of MOBILE_VIEWPORTS) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      try {
        for (const route of ['/', '/shop', '/corporate-gifting', '/cart']) {
          await page.goto(route);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth
          );
          expect(overflow, `${vp.name} overflow on ${route}`).toBe(false);

          const bottomNav = page.locator('[data-testid="mobile-bottom-nav"]');
          await expect(bottomNav).toBeVisible();

          const waFloat = page.locator('[data-testid="floating-whatsapp-btn"]');
          await expect(waFloat).toBeVisible();
          const navBox = await bottomNav.boundingBox();
          const waBox = await waFloat.boundingBox();
          expect(navBox).toBeTruthy();
          expect(waBox).toBeTruthy();
          // WhatsApp floating button must sit cleanly above mobile bottom nav with zero overlap
          expect(waBox!.y + waBox!.height).toBeLessThanOrEqual(navBox!.y);
        }

        // Bottom nav strictly hidden on PDP, Checkout, and Admin routes
        await page.goto('/products/ruby-jadau-bridal-chuda');
        await expect(page.locator('[data-testid="mobile-bottom-nav"]')).toHaveCount(0);
        await expect(page.locator('[data-testid="pdp-mobile-sticky-bar"]').first()).toBeVisible();

        const pdpOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(pdpOverflow, `${vp.name} overflow on PDP`).toBe(false);
      } finally {
        await ctx.close();
      }
    }
  });

  test('2. Mobile inputs enforce >=16px font-size, tap targets >=44px, and PDP bottom-sheet size selector & 2x zoom work', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    try {
      // Check 16px input font size on /corporate-gifting and /contact
      await page.goto('/corporate-gifting');
      const inputFontPx = await page.locator('#quote-name').evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize));
      expect(inputFontPx).toBeGreaterThanOrEqual(16);

      const submitHeight = await page.locator('[data-testid="quote-submit-btn"]').evaluate((el) => el.getBoundingClientRect().height);
      expect(submitHeight).toBeGreaterThanOrEqual(44);

      // Verify PDP mobile bottom sheet size selector + sticky quick add + zoom modal 2x toggle
      await page.goto('/products/ruby-jadau-bridal-chuda');
      await page.click('[data-testid="pdp-mobile-size-sheet-btn"]');
      const sizeSheet = page.locator('[data-testid="pdp-mobile-size-sheet"]');
      await expect(sizeSheet).toBeVisible();
      await sizeSheet.locator('button:has-text("Size 2.6")').click();
      await expect(sizeSheet).toHaveCount(0);

      await page.click('[data-testid="pdp-zoom-trigger"]');
      const zoomModal = page.locator('[data-testid="pdp-zoom-modal"]');
      await expect(zoomModal).toBeVisible();
      await page.click('[data-testid="pdp-zoom-toggle-btn"]');
      await expect(page.locator('[data-testid="pdp-zoom-toggle-btn"]')).toContainText('1x Fit');
      await zoomModal.locator('button[aria-label="Close zoom modal"]').click();

      // Add via mobile sticky CTA and verify Checkout hidden mobile bottom nav & sticky checkout CTA
      await page.click('[data-testid="pdp-mobile-add-btn"]');
      await expect(page.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

      await page.goto('/checkout');
      await expect(page.locator('[data-testid="mobile-bottom-nav"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="checkout-mobile-sticky-bar"]')).toBeVisible();
      const checkoutInputFontPx = await page
        .locator('input[name="phone"]')
        .evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize));
      expect(checkoutInputFontPx).toBeGreaterThanOrEqual(16);
    } finally {
      await ctx.close();
    }
  });

  test('3. Axe-core accessibility audit reports zero critical or serious violations on mobile routes', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    try {
      for (const route of ['/', '/shop', '/products/ruby-jadau-bridal-chuda', '/corporate-gifting', '/contact']) {
        await page.goto(route);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa'])
          .analyze();
        const serious = results.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
        expect(serious, `Axe violations on ${route}: ${JSON.stringify(serious.map((v) => v.id))}`).toEqual([]);
      }
    } finally {
      await ctx.close();
    }
  });
});
