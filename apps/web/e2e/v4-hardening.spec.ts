import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import { isSafeRelativeContentPath } from '../lib/content-defaults';
import { safeJsonLd } from '../lib/json-ld';

const TEST_ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET || 'test-only-admin-secret-at-least-32-chars!';

test.describe('NAVA V4 Hardening Pass — Link Validation, JSON-LD Escaping, Prose & Enquiry Paging', () => {
  test('1. Strict link validation rejects /\\evil.com, /\\\\evil.com, //evil.com, /%2F%2Fevil.com, javascript:; allows https:// only where allowHttps=true; allows "Metadata: Autumn Collection" prose', async ({
    browser,
  }) => {
    // Render-time / helper checks
    expect(isSafeRelativeContentPath('/shop')).toBe(true);
    expect(isSafeRelativeContentPath('/collections/bridal-edit-2026?size=2.4')).toBe(true);
    expect(isSafeRelativeContentPath('/\\evil.com')).toBe(false);
    expect(isSafeRelativeContentPath('/\\\\evil.com')).toBe(false);
    expect(isSafeRelativeContentPath('//evil.com')).toBe(false);
    expect(isSafeRelativeContentPath('/%2F%2Fevil.com')).toBe(false);
    expect(isSafeRelativeContentPath('/%2fevil.com')).toBe(false);
    expect(isSafeRelativeContentPath('javascript:alert(1)')).toBe(false);
    expect(isSafeRelativeContentPath('https://x.com')).toBe(false);

    const ctx = await browser.newContext();
    const loginRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
      data: { token: TEST_ADMIN_SECRET },
    });
    expect(loginRes.status()).toBe(200);

    try {
      const badPaths = [
        '/\\evil.com',
        '/\\\\evil.com',
        '//evil.com',
        '/%2F%2Fevil.com',
        '/%2fevil.com',
        'javascript:alert(1)',
        '/shop with spaces',
      ];
      for (const badPath of badPaths) {
        const res = await ctx.request.patch('http://127.0.0.1:3000/api/admin/content', {
          data: { announcementLinkPath: badPath },
        });
        expect(res.status(), `Expected 422 for announcementLinkPath=${badPath}`).toBe(422);

        const heroRes = await ctx.request.patch('http://127.0.0.1:3000/api/admin/content', {
          data: { heroPrimaryCtaPath: badPath },
        });
        expect(heroRes.status(), `Expected 422 for heroPrimaryCtaPath=${badPath}`).toBe(422);
      }

      // https://x.com allowed on announcementLinkPath (allowHttps=true) but rejected on heroPrimaryCtaPath (allowHttps=false)
      const httpsAnnRes = await ctx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { announcementLinkPath: 'https://x.com' },
      });
      expect(httpsAnnRes.status()).toBe(200);

      const httpsHeroRes = await ctx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { heroPrimaryCtaPath: 'https://x.com' },
      });
      expect(httpsHeroRes.status()).toBe(422);

      // Harmless prose containing "data:" is allowed, while script/event handlers are rejected
      const proseRes = await ctx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { announcementText: 'Metadata: Autumn Collection' },
      });
      expect(proseRes.status()).toBe(200);

      for (const badText of ['javascript:alert(1)', '<script>alert(1)</script>', 'onload=alert(1)']) {
        const badRes = await ctx.request.patch('http://127.0.0.1:3000/api/admin/content', {
          data: { announcementText: badText },
        });
        expect(badRes.status(), `Expected 422 for announcementText=${badText}`).toBe(422);
      }
    } finally {
      await ctx.request.post('http://127.0.0.1:3000/api/admin/content', {
        data: { action: 'resetField', field: 'announcementLinkPath' },
      }).catch(() => {});
      await ctx.request.post('http://127.0.0.1:3000/api/admin/content', {
        data: { action: 'resetField', field: 'announcementText' },
      }).catch(() => {});
      await ctx.close();
    }
  });

  test('2. safeJsonLd escapes </script><img onerror=alert(1)> in rendered PDP JSON-LD without script breakout', async ({
    request,
  }) => {
    const payload = '</script><img onerror=alert(1)>';
    const escaped = safeJsonLd({ name: payload, extra: '\u2028\u2029' });
    expect(escaped).not.toContain('</script>');
    expect(escaped).toContain('\\u003c/script>');
    expect(escaped).toContain('\\u2028');
    expect(escaped).toContain('\\u2029');

    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const product = await prisma.product.findUnique({
      where: { slug: 'ruby-jadau-bridal-chuda' },
      select: { id: true, name: true },
    });
    expect(product).toBeTruthy();
    const originalName = product!.name;

    try {
      await prisma.product.update({
        where: { id: product!.id },
        data: { name: `Ruby Jadau ${payload}` },
      });

      const res = await request.get('/products/ruby-jadau-bridal-chuda');
      expect(res.status()).toBe(200);
      const html = await res.text();
      expect(html).not.toContain('</script><img onerror=alert(1)>');
      expect(html).toContain('\\u003c/script>\\u003cimg onerror=alert(1)>');
    } finally {
      await prisma.product.update({
        where: { id: product!.id },
        data: { name: originalName },
      });
      await prisma.$disconnect();
    }
  });

  test('3. Admin enquiries API & UI support server-side pagination (pageSize=50 default, max 100) and search', async ({
    browser,
  }) => {
    const ctx = await browser.newContext();
    const loginRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
      data: { token: TEST_ADMIN_SECRET },
    });
    expect(loginRes.status()).toBe(200);

    // Server-side pagination & max pageSize cap (100)
    const p1Res = await ctx.request.get('http://127.0.0.1:3000/api/admin/enquiries?page=1&pageSize=2');
    expect(p1Res.status()).toBe(200);
    const p1 = await p1Res.json();
    expect(p1.page).toBe(1);
    expect(p1.pageSize).toBe(2);
    expect(typeof p1.totalCount).toBe('number');
    expect(p1.enquiries.length).toBeLessThanOrEqual(2);

    const cappedRes = await ctx.request.get('http://127.0.0.1:3000/api/admin/enquiries?page=1&pageSize=500');
    expect(cappedRes.status()).toBe(200);
    expect((await cappedRes.json()).pageSize).toBe(100);

    // Server-side search
    const searchRes = await ctx.request.get('http://127.0.0.1:3000/api/admin/enquiries?search=ENQ-2026-1001');
    expect(searchRes.status()).toBe(200);
    const searchBody = await searchRes.json();
    expect(searchBody.enquiries.some((e: { enquiryNumber: string }) => e.enquiryNumber === 'ENQ-2026-1001')).toBe(true);

    // UI search & pagination controls
    const page = await ctx.newPage();
    await page.goto('/admin/enquiries');
    const main = page.locator('main');
    await expect(main.locator('[data-testid="enquiries-pagination"]')).toBeVisible();
    await main.locator('[data-testid="enquiries-search-input"]').fill('ENQ-2026-1001');
    await expect(main.locator('table').getByText('ENQ-2026-1001').first()).toBeVisible({ timeout: 10000 });

    await ctx.close();
  });
});
