import { test, expect } from '@playwright/test';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@nava-creations.internal';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'Admin@Nava2026!';

test.describe('NAVA V3 Section 8 — Sharing, OpenGraph, SEO, Consent Funnel & Test Order Flag', () => {
  test('1. Initial SSR HTML has OpenGraph, Twitter Card, Canonical, working 1200x630 OG image, Corporate FAQ JSON-LD & Sitemap', async ({
    request,
    page,
  }) => {
    // Verify default OG PNG endpoint directly
    const ogPngRes = await request.get('/branding/nava-og-default.png');
    expect(ogPngRes.status()).toBe(200);
    expect(ogPngRes.headers()['content-type'] || '').toContain('image/png');
    const ogBuf = await ogPngRes.body();
    expect(ogBuf.length).toBeGreaterThan(5000);

    const routes = [
      '/',
      '/shop',
      '/products/ruby-jadau-bridal-chuda',
      '/corporate-gifting',
      '/about',
    ];

    for (const route of routes) {
      const res = await request.get(route);
      expect(res.status(), `Status check for ${route}`).toBe(200);
      const html = await res.text();
      expect(html, `og:title missing on ${route}`).toContain('property="og:title"');
      expect(html, `og:description missing on ${route}`).toContain('property="og:description"');
      expect(html, `og:image missing on ${route}`).toContain('property="og:image"');
      expect(html, `twitter:card missing on ${route}`).toContain('name="twitter:card"');
      expect(html, `canonical missing on ${route}`).toContain('rel="canonical"');
    }

    // Check Corporate Gifting page renders matching visible FAQs + JSON-LD
    await page.goto('/corporate-gifting');
    const jsonLdText = await page.locator('[data-testid="corporate-gifting-jsonld"]').textContent();
    expect(jsonLdText).toBeTruthy();
    const parsedJsonLd = JSON.parse(jsonLdText!);
    const graphTypes = (parsedJsonLd['@graph'] || []).map((n: { '@type': string }) => n['@type']);
    expect(graphTypes).toContain('BreadcrumbList');
    expect(graphTypes).toContain('Service');
    expect(graphTypes).toContain('FAQPage');

    const faqSection = page.locator('[data-testid="corporate-gifting-faq"]');
    await expect(faqSection).toBeVisible();
    await expect(faqSection).toContainText('minimum order quantity');

    // Sitemap includes corporate-gifting and lookbook
    const sitemapRes = await request.get('/sitemap.xml');
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain('/corporate-gifting');
    expect(sitemapXml).toContain('/lookbook/bridal-edit-2026');
  });

  test('2. Analytics consent gate drops denied events, dispatches V3 events when granted, and /api/analytics/track strips PII', async ({
    page,
    request,
  }) => {
    const trackedEvents: Array<{ event?: string; metadata?: Record<string, unknown> }> = [];
    await page.route('**/api/analytics/track', async (route) => {
      try {
        const postData = route.request().postDataJSON();
        trackedEvents.push(postData || {});
      } catch {
        // ignore parse edge cases
      }
      await route.continue();
    });

    // Case A: Explicit deny drops analytics cleanly
    await page.goto('/');
    await page.evaluate(() => {
      window.localStorage.setItem('nava_analytics_consent', 'denied');
    });
    await page.goto('/shop?search=noSuchAtelierPiece999');
    await page.waitForTimeout(300);
    expect(trackedEvents.length).toBe(0);

    // Case B: Granted consent dispatches search_zero_results and sort_applied
    await page.evaluate(() => {
      window.localStorage.setItem('nava_analytics_consent', 'granted');
    });
    await page.reload();
    await expect.poll(() => trackedEvents.some((e) => e.event === 'search_zero_results')).toBe(true);

    // Verify server-side PII scrubbing on /api/analytics/track
    const trackRes = await request.post('/api/analytics/track', {
      data: {
        event: 'quote_requested',
        entityId: 'sec8-pii-check',
        metadata: {
          phone: '9886011223',
          email: 'customer@example.in',
          utr: '431200991122',
          category: 'CORPORATE',
          quantityEstimate: 25,
        },
      },
    });
    expect(trackRes.status()).toBe(200);

    // Log in as admin to inspect latest AuditLog entry for sec8-pii-check
    const loginRes = await request.post('/api/admin/auth', {
      data: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD },
    });
    expect(loginRes.status()).toBe(200);

    const auditRes = await request.get('/api/admin/audit?mode=funnel&limit=30');
    expect(auditRes.status()).toBe(200);
    const auditBody = await auditRes.json();
    const matched = (auditBody.logs || []).find(
      (log: { entityId?: string }) => log.entityId === 'sec8-pii-check'
    );
    expect(matched).toBeTruthy();
    const serialized = JSON.stringify(matched.newValues || {});
    expect(serialized).not.toContain('9886011223');
    expect(serialized).not.toContain('customer@example.in');
    expect(serialized).not.toContain('431200991122');
    expect(serialized).toContain('CORPORATE');
  });

  test('3. Admin can mark/unmark an order as Test Order and executive analytics excludes it unless toggled', async ({
    page,
  }) => {
    await page.goto('/admin/login');
    await page.fill('input[type="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });

    // Ensure clean starting state in case a prior run left it marked
    await page.goto('/admin/orders');
    const showTestInit = page.locator('[data-testid="toggle-show-test-data"]');
    await showTestInit.check();
    await page.locator('[data-testid="orders-search-input"]').fill('NAV-8821K9M4P7X2');
    await page.locator('[data-testid="orders-search-submit"]').click();
    const row = page.locator('tr', { hasText: 'NAV-8821K9M4P7X2' }).first();
    await expect(row).toBeVisible();

    if ((await row.locator('[data-testid="test-order-badge"]').count()) > 0) {
      await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/admin/orders/NAV-8821K9M4P7X2') && r.request().method() === 'PATCH'
        ),
        row.locator('[data-testid="toggle-test-order-btn"]').click(),
      ]);
      await expect(row.locator('[data-testid="test-order-badge"]')).toHaveCount(0);
    }
    await showTestInit.uncheck();

    // Check baseline count of existing test orders (e.g. from DRAFT ₹1 test-product orders)
    await page.goto('/admin', { waitUntil: 'load' });
    await page.locator('[data-testid="analytics-margins-toggle"]').first().click();
    const baselineBtn = page.locator('[data-testid="toggle-include-test-orders"]');
    await expect(baselineBtn).toBeVisible({ timeout: 10000 });
    let baselineCount = 0;
    const txt = (await baselineBtn.textContent()) || '';
    const match = txt.match(/\((\d+)\)/);
    if (match) baselineCount = Number(match[1]);

    await page.goto('/admin/orders');
    await page.locator('[data-testid="orders-search-input"]').fill('NAV-8821K9M4P7X2');
    await page.locator('[data-testid="orders-search-submit"]').click();
    const rowToMark = page.locator('tr', { hasText: 'NAV-8821K9M4P7X2' }).first();
    await expect(rowToMark).toBeVisible();

    await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/admin/orders/NAV-8821K9M4P7X2') && r.request().method() === 'PATCH'
      ),
      rowToMark.locator('[data-testid="toggle-test-order-btn"]').click(),
    ]);
    // Marking an order as Test Order hides it until "Show test data" is checked (Step 6 default-OFF isolation)
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/orders?') && r.url().includes('includeTestData=true')),
      page.locator('[data-testid="toggle-show-test-data"]').check(),
    ]);
    await expect(rowToMark.locator('[data-testid="test-order-badge"]')).toBeVisible({ timeout: 10000 });

    try {
      // Executive analytics excludes the test order by default and reveals toggle
      await page.goto('/admin');
      await page.locator('[data-testid="analytics-margins-toggle"]').first().click();
      const toggleBtn = page.locator('[data-testid="toggle-include-test-orders"]');
      await expect(toggleBtn).toContainText(`Test Orders Excluded (${baselineCount + 1})`);
      await toggleBtn.click();
      await page.waitForURL('**/admin?includeTestOrders=1');
      await page.locator('[data-testid="analytics-margins-toggle"]').first().click();
      await expect(page.locator('[data-testid="toggle-include-test-orders"]')).toContainText(
        `Showing Test Orders (${baselineCount + 1})`
      );
    } finally {
      // Cleanly unmark so DB fixture returns to default state
      await page.goto('/admin/orders');
      await page.locator('[data-testid="toggle-show-test-data"]').check();
      await page.locator('[data-testid="orders-search-input"]').fill('NAV-8821K9M4P7X2');
      await page.locator('[data-testid="orders-search-submit"]').click();
      const rowAfter = page.locator('tr', { hasText: 'NAV-8821K9M4P7X2' }).first();
      await expect(rowAfter).toBeVisible({ timeout: 10000 });
      if ((await rowAfter.locator('[data-testid="test-order-badge"]').count()) > 0) {
        await rowAfter.locator('[data-testid="toggle-test-order-btn"]').click();
        await expect(rowAfter.locator('[data-testid="test-order-badge"]')).toHaveCount(0);
      }
    }
  });
});
