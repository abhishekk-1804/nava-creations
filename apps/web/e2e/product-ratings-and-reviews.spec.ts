import { test, expect } from '@playwright/test';

test.describe('NAVA Creations — Amazon-Style Ratings, Wrist-Fit Sentiment & Verified Reviews', () => {
  test.describe.configure({ mode: 'serial' });

  test.afterAll(async () => {
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    try {
      await prisma.auditLog.deleteMany({
        where: { entity: 'PRODUCT_REVIEW', entityId: 'prod-kundan-chuda-01' },
      });
    } finally {
      await prisma.$disconnect();
    }
  });

  test('1. Shop hides ratings below minimum verified threshold (3), and renders Bayesian verified rating once threshold is met', async ({
    page,
    request,
  }) => {
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    try {
      await prisma.auditLog.deleteMany({
        where: { entity: 'PRODUCT_REVIEW', entityId: 'prod-kundan-chuda-01' },
      });
    } finally {
      await prisma.$disconnect();
    }

    await page.goto('/shop');
    await page.waitForLoadState('networkidle');

    // No fabricated ratings when 0 reviews exist on initial seeded catalog
    await expect(page.locator('[data-testid="product-card-rating"]')).toHaveCount(0);

    // Seed 1 verified-purchase review using seeded order NAV-2026-8821 -> badge must remain hidden (< 3)
    const firstRevRes = await request.post('/api/products/regal-kundan-bridal-chuda-kada-set/reviews', {
      data: {
        rating: 5,
        reviewerName: 'Kavya Nair',
        orderNumber: 'NAV-2026-8821',
        bangleSize: '2.4',
        wristFit: 'True to Size',
        title: 'Genuine Kundan bridal bangle polish',
        comment: 'Fit comfortably over knuckles in size 2.4 and matches gold jewellery seamlessly.',
      },
    });
    expect(firstRevRes.ok()).toBeTruthy();

    await page.goto('/shop?search=Regal+Kundan');
    await expect(page.locator('main [data-testid="product-card-rating"]')).toHaveCount(0);

    // Seed 2 more verified-purchase reviews (3 total = minReviewsForBadge) -> Bayesian rating now displays
    for (const reviewer of [
      { name: 'Meenakshi Iyer', title: 'Heirloom wedding luster', comment: 'Loved the hand-set Kundan work for my sister wedding ceremony.' },
      { name: 'Ananya Rao', title: 'Comfortable wrist drape', comment: 'Size 2.4 slipped gently over the wrist and stayed bright all evening.' },
    ]) {
      const res = await request.post('/api/products/regal-kundan-bridal-chuda-kada-set/reviews', {
        data: {
          rating: 5,
          reviewerName: reviewer.name,
          orderNumber: 'NAV-2026-8821',
          bangleSize: '2.4',
          wristFit: 'True to Size',
          title: reviewer.title,
          comment: reviewer.comment,
        },
      });
      expect(res.ok()).toBeTruthy();
    }

    await page.goto('/shop?search=Regal+Kundan');

    const ratingRows = page.locator('main [data-testid="product-card-rating"]');
    await expect(ratingRows.first()).toBeVisible({ timeout: 10000 });
    const count = await ratingRows.count();
    expect(count).toBeGreaterThanOrEqual(1);

    const firstRatingText = await ratingRows.first().textContent();
    expect(firstRatingText).toMatch(/\d\.\d\s*★/);
    expect(firstRatingText).toMatch(/\(\d+\)/);

    await expect(page.locator('header')).toBeVisible();
    await expect(page.locator('main')).toBeVisible();
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
    expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 20);
  });

  test('2. Product Detail top rating summary link smooth-scrolls to #reviews', async ({ page }) => {
    await page.goto('/products/regal-kundan-bridal-chuda-kada-set');
    await page.waitForLoadState('networkidle');

    // Verify top rating summary link near title
    const ratingSummaryLink = page.locator('main [data-testid="product-rating-summary-link"]');
    await expect(ratingSummaryLink).toBeVisible({ timeout: 10000 });

    const linkText = await ratingSummaryLink.textContent();
    expect(linkText).toMatch(/\d\.\d\s*★/);
    expect(linkText).toMatch(/reviews?/i);
    expect(linkText).toContain('True to Size');

    // Click link to smooth-scroll to #reviews
    await ratingSummaryLink.click();

    // Verify #reviews section is visible in DOM
    const reviewsSection = page.locator('main [data-testid="product-reviews-section"]');
    await expect(reviewsSection).toBeVisible();
  });

  test('3. Reviews breakdown bars, wrist-fit sentiment, and star filtering', async ({ page }) => {
    await page.goto('/products/regal-kundan-bridal-chuda-kada-set#reviews');

    const reviewsSection = page.locator('[data-testid="product-reviews-section"]');
    await expect(reviewsSection).toBeVisible({ timeout: 10000 });

    // Verify Customer Ratings Score and Breakdown
    await expect(page.locator('h3:has-text("Customer Ratings")')).toBeVisible();
    await expect(page.locator('[data-testid="filter-star-5"]')).toBeVisible();
    await expect(page.locator('[data-testid="filter-star-4"]')).toBeVisible();

    // Verify Wrist Fit Sentiment Card
    const fitCard = page.locator('[data-testid="wrist-fit-sentiment"]');
    await expect(fitCard).toBeVisible();
    await expect(fitCard).toContainText('True to Size');
    await expect(fitCard).toContainText('%');

    // Test Star Filter Click
    await page.click('[data-testid="filter-star-5"]');
    await expect(page.locator('text=Filtered by 5 Stars')).toBeVisible();

    // Reset filter
    await page.click('button:has-text("Clear Filter")');
    await expect(page.locator('text=Filtered by 5 Stars')).not.toBeVisible();
  });

  test('4. Submit a Verified Buyer Review, verify AuditLog persistence and Helpful vote', async ({ page }) => {
    await page.goto('/products/regal-kundan-bridal-chuda-kada-set');

    const reviewsSection = page.locator('[data-testid="product-reviews-section"]');
    await expect(reviewsSection).toBeVisible({ timeout: 10000 });

    // Open Review Form
    await page.click('[data-testid="toggle-write-review-btn"]');
    const form = page.locator('[data-testid="review-form"]');
    await expect(form).toBeVisible();

    // Select 5-Star Rating
    const starButtons = page.locator('[data-testid="star-rating-picker"] button');
    await starButtons.nth(4).click();

    // Fill Review Details with Seeded Order NAV-2026-8821 for Verified Purchase Detection
    const uniqueReviewerName = `Pooja Sharma ${Date.now().toString().slice(-4)}`;
    await page.fill('[data-testid="review-name-input"]', uniqueReviewerName);
    await page.fill('[data-testid="review-order-input"]', 'NAV-2026-8821');
    await page.selectOption('[data-testid="review-size-select"]', '2.6');
    await page.selectOption('[data-testid="review-fit-select"]', 'True to Size');
    await page.fill('[data-testid="review-title-input"]', 'Radiant Heirloom Kundan Chuda');
    await page.fill(
      '[data-testid="review-comment-input"]',
      'The nakshi craftsmanship and traditional velvet drape surpassed my wedding day expectations. Size 2.6 fit with zero knuckle pinching.'
    );

    // Submit Review
    await page.click('[data-testid="submit-review-btn"]');

    // Verify success banner and new review card
    const successBanner = page.locator('[data-testid="review-form-success"]');
    await expect(successBanner).toBeVisible({ timeout: 10000 });
    await expect(successBanner).toContainText('review has been published');

    const newReviewCard = page.locator(`article:has-text("${uniqueReviewerName}")`).first();
    await expect(newReviewCard).toBeVisible();
    await expect(newReviewCard.locator('[data-testid="verified-buyer-badge"]')).toBeVisible();
    await expect(newReviewCard).toContainText('Size: 2.6 | Fit: True to Size');

    // Test Helpful button micro-interaction
    const helpfulBtn = newReviewCard.locator('[data-testid="review-helpful-btn"]');
    await expect(helpfulBtn).toBeVisible();
    await helpfulBtn.click();
    await expect(newReviewCard.locator('text=Marked Helpful')).toBeVisible();

    // Reload page to verify persistence from AuditLog
    await page.reload();

    const persistedReviewCard = page.locator(`article:has-text("${uniqueReviewerName}")`).first();
    await expect(persistedReviewCard).toBeVisible({ timeout: 15000 });
    await expect(persistedReviewCard.locator('[data-testid="verified-buyer-badge"]')).toBeVisible();
  });

  test('5. Order details page (/orders/[orderNumber]) displays "Rate & Review" CTA linking to #reviews with prefill', async ({
    page,
    request,
    context,
  }) => {
    // Authenticate context with admin session to access sample order details page
    const adminSecret = process.env.ADMIN_AUTH_SECRET || 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
    const authRes = await request.post('/api/admin/auth', {
      data: { token: adminSecret },
    });
    const setCookie = authRes.headers()['set-cookie'];
    if (setCookie) {
      const match = setCookie.match(/nava_admin_session=([^;]+)/);
      if (match && match[1]) {
        await context.addCookies([
          {
            name: 'nava_admin_session',
            value: match[1],
            domain: '127.0.0.1',
            path: '/',
            httpOnly: true,
            sameSite: 'Lax',
          },
        ]);
      }
    }

    // Navigate to seeded PROCESSING order -> Rate & Review must NOT appear before delivery
    await page.goto('/orders/NAV-8821K9M4P7X2');
    await expect(page.locator('h1').first()).toContainText('NAV-8821K9M4P7X2', { timeout: 10000 });
    await expect(page.locator('[data-testid="rate-purchased-item-link"]')).toHaveCount(0);

    // Transition order to DELIVERED cleanly via admin API, reload, then verify CTA appears
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    try {
      await prisma.order.update({
        where: { orderNumber: 'NAV-8821K9M4P7X2' },
        data: { status: 'DELIVERED' },
      });
      await page.reload();
      const rateLink = page.locator('[data-testid="rate-purchased-item-link"]').first();
      await expect(rateLink).toBeVisible({ timeout: 10000 });
      await expect(rateLink).toContainText('Rate & Review');

      // Click link and verify navigation to product page with verified & order prefill
      await rateLink.click();
      await page.waitForURL(/verified=1/);

      expect(page.url()).toContain('verified=1');
      expect(page.url()).toContain('orderNumber=NAV-8821K9M4P7X2');
      expect(page.url()).toContain('#reviews');

      // Verify review form is auto-opened with order number prefilled
      const form = page.locator('[data-testid="review-form"]');
      await expect(form).toBeVisible();
      const orderInput = page.locator('[data-testid="review-order-input"]');
      await expect(orderInput).toHaveValue('NAV-8821K9M4P7X2');
    } finally {
      await prisma.order.update({
        where: { orderNumber: 'NAV-8821K9M4P7X2' },
        data: { status: 'PROCESSING' },
      });
      await prisma.$disconnect();
    }
  });
});
