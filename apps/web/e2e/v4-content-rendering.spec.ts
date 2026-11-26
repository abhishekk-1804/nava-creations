import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';

const TEST_ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || 'test-only-admin-secret-at-least-32-chars!';

test.describe('NAVA V4 Section 3 — Storefront Content Rendering, Revalidation, Reduced Motion & SEO', () => {
  test.describe.configure({ mode: 'serial' });

  test('1. Saving content updates live storefront immediately via revalidatePath without server restart, and honors disabled/schedule states', async ({
    browser,
  }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    const loginRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
      data: { token: TEST_ADMIN_SECRET },
    });
    expect(loginRes.status()).toBe(200);

    try {
      // 1. Update hero & announcement with token
      const updateRes = await ctx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: {
          announcementEnabled: true,
          announcementText: 'Complimentary insured shipping above {freeShippingThreshold} across India',
          announcementLinkPath: '/shop',
          heroHeading: 'Artisan Bangles, Crafted in Bengaluru.',
        },
      });
      expect(updateRes.status()).toBe(200);

      // Immediately visible on / without restarting server
      await page.goto('/');
      await expect(page.locator('[data-testid="hero-heading"]')).toHaveText(
        'Artisan Bangles, Crafted in Bengaluru.'
      );
      await expect(page.locator('[data-testid="announcement-bar-text"]')).toContainText(
        'Complimentary insured shipping above ₹1,999 across India'
      );
      await expect(page.locator('[data-testid="announcement-bar-link"]')).toHaveAttribute('href', '/shop');

      // 2. Disable announcement -> renders nothing
      const disableRes = await ctx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { announcementEnabled: false },
      });
      expect(disableRes.status()).toBe(200);
      await page.goto('/');
      await expect(page.locator('[data-testid="store-announcement-bar"]')).toHaveCount(0);

      // 3. Enable but schedule in the future -> renders nothing
      const futureRes = await ctx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: {
          announcementEnabled: true,
          announcementStartsAt: new Date(Date.now() + 3600_000).toISOString(),
          announcementEndsAt: new Date(Date.now() + 7200_000).toISOString(),
        },
      });
      expect(futureRes.status()).toBe(200);
      await page.goto('/');
      await expect(page.locator('[data-testid="store-announcement-bar"]')).toHaveCount(0);
    } finally {
      // Restore defaults cleanly
      for (const field of [
        'announcementEnabled',
        'announcementText',
        'announcementLinkPath',
        'announcementStartsAt',
        'announcementEndsAt',
        'heroHeading',
      ]) {
        await ctx.request.post('http://127.0.0.1:3000/api/admin/content', {
          data: { action: 'resetField', field },
        });
      }
      await ctx.close();
    }
  });

  test('2. Reduced motion stops marquee animation cleanly and mobile layout has zero overflow', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: 360, height: 640 },
      reducedMotion: 'reduce',
    });
    const page = await ctx.newPage();

    await page.goto('/');
    const bar = page.locator('[data-testid="store-announcement-bar"]');
    await expect(bar).toBeVisible();

    const animName = await bar
      .locator('.animate-marquee')
      .evaluate((el) => window.getComputedStyle(el).animationName);
    expect(animName).toBe('none');

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
    await ctx.close();
  });

  test('3. Stored legacy HTML in DB renders strictly as escaped plain text, and initial HTML preserves SEO tags', async ({
    browser,
    page,
    request,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

    try {
      const existing = await prisma.storeSetting.findUnique({ where: { key: 'studio_settings' } });
      const parsed = existing?.value ? JSON.parse(existing.value) : {};
      const legacyPayload = {
        ...parsed,
        heroHeading: '<img src=x onerror="window.__xss=1">Legacy Heading',
      };
      await prisma.storeSetting.upsert({
        where: { key: 'studio_settings' },
        create: { key: 'studio_settings', value: JSON.stringify(legacyPayload) },
        update: { value: JSON.stringify(legacyPayload) },
      });

      await page.goto('/');
      const xssFlag = await page.evaluate(() => (window as unknown as { __xss?: number }).__xss);
      expect(xssFlag).toBeUndefined();
      await expect(page.locator('h1 img')).toHaveCount(0);

      // Restore original value AND trigger Next.js ISR revalidation so subsequent tests see clean defaults
      const adminCtx = await browser.newContext();
      await adminCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: TEST_ADMIN_SECRET },
      });
      await adminCtx.request.post('http://127.0.0.1:3000/api/admin/content', {
        data: { action: 'resetField', field: 'heroHeading' },
      });
      await adminCtx.close();
    } finally {
      await prisma.$disconnect();
    }

    // Verify SEO tags in initial SSR HTML for / and PDP
    for (const route of ['/', '/products/ruby-jadau-bridal-chuda']) {
      const res = await request.get(route);
      expect(res.status()).toBe(200);
      const html = await res.text();
      expect(html).toContain('<title>');
      expect(html).toContain('rel="canonical"');
      expect(html).toContain('property="og:title"');
      expect(html).toContain('property="og:image"');
      expect(html).toContain('application/ld+json');
    }
  });
});
