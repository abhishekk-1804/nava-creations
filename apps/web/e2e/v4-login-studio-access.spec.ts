import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { PrismaClient } from '@nava/db';
import { hashPassword } from '../lib/customer-auth';

const TEST_ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET || 'test-only-admin-secret-at-least-32-chars!';

test.describe('NAVA V4 UX Fix — Studio Sign-In Link & Safe Post-Login Redirect', () => {
  test('1. /login displays accessible "Studio team? Sign in here" link (>=44px, contrast) pointing to /admin/login', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const page = await ctx.newPage();

    await page.goto('/login');
    const studioLink = page.locator('[data-testid="studio-team-login-link"]');
    await expect(studioLink).toBeVisible();
    await expect(studioLink).toHaveText('Studio team? Sign in here');
    await expect(studioLink).toHaveAttribute('href', '/admin/login');

    const box = await studioLink.boundingBox();
    expect(box && box.height >= 44).toBe(true);

    // Keyboard focusable
    await studioLink.focus();
    await expect(studioLink).toBeFocused();

    // Passes WCAG AA contrast check
    const axe = await new AxeBuilder({ page })
      .include('[data-testid="studio-team-login-link"]')
      .withTags(['wcag2aa'])
      .analyze();
    expect(axe.violations).toHaveLength(0);

    await studioLink.click();
    await expect(page).toHaveURL(/\/admin\/login$/);

    await ctx.close();
  });

  test('2. /admin/login redirects to /admin by default, honors safe ?next=, blocks unsafe ?next= on server, and unlocks storefront Studio Admin link', async ({
    browser,
  }) => {
    // 2a. Default redirect -> /admin + storefront Studio Admin link appears only after real /admin/login sign-in
    const ctx1 = await browser.newContext();
    const page1 = await ctx1.newPage();

    await page1.goto('/');
    await expect(page1.locator('[data-testid="storefront-studio-admin-link"]')).toHaveCount(0);

    await page1.goto('/admin/login');
    await page1.getByRole('button', { name: 'Auth Token' }).click();
    await page1.locator('input[type="password"]').fill(TEST_ADMIN_SECRET);
    await page1.getByRole('button', { name: /Authenticate Studio Session/i }).click();
    await expect(page1).toHaveURL(/\/admin$/);

    await page1.goto('/');
    await expect(page1.locator('[data-testid="storefront-studio-admin-link"]')).toBeVisible();
    await ctx1.close();

    // 2b. Safe relative ?next=/admin/payments -> redirects to /admin/payments
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    await page2.goto('/admin/login?next=%2Fadmin%2Fpayments');
    await page2.getByRole('button', { name: 'Auth Token' }).click();
    await page2.locator('input[type="password"]').fill(TEST_ADMIN_SECRET);
    await page2.getByRole('button', { name: /Authenticate Studio Session/i }).click();
    await expect(page2).toHaveURL(/\/admin\/payments$/);
    await ctx2.close();

    // 2c. Logged out visit to /admin/payments and /admin/payments?filter=overdue -> ?redirect= preserves path & query string
    const ctxRedirect = await browser.newContext();
    const pageRedirect = await ctxRedirect.newPage();
    await pageRedirect.goto('/admin/payments');
    await expect(pageRedirect).toHaveURL(/\/admin\/login\?redirect=%2Fadmin%2Fpayments/);
    await pageRedirect.getByRole('button', { name: 'Auth Token' }).click();
    await pageRedirect.locator('input[type="password"]').fill(TEST_ADMIN_SECRET);
    await pageRedirect.getByRole('button', { name: /Authenticate Studio Session/i }).click();
    await expect(pageRedirect).toHaveURL(/\/admin\/payments$/);
    await ctxRedirect.close();

    const ctxQuery = await browser.newContext();
    const pageQuery = await ctxQuery.newPage();
    await pageQuery.goto('/admin/payments?filter=overdue');
    await expect(pageQuery).toHaveURL(/\/admin\/login\?redirect=%2Fadmin%2Fpayments%3Ffilter%3Doverdue/);
    await pageQuery.getByRole('button', { name: 'Auth Token' }).click();
    await pageQuery.locator('input[type="password"]').fill(TEST_ADMIN_SECRET);
    await pageQuery.getByRole('button', { name: /Authenticate Studio Session/i }).click();
    await expect(pageQuery).toHaveURL(/\/admin\/payments\?filter=overdue$/);
    await ctxQuery.close();

    // 2d. Both ?next= and ?redirect= fall back to /admin for unsafe values on server
    const unsafeValues = ['//evil.com', '/\\evil.com', 'http://x.com', 'javascript:alert(1)'];
    for (const unsafe of unsafeValues) {
      const apiCtx = await browser.newContext();
      const apiResNext = await apiCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: TEST_ADMIN_SECRET, next: unsafe },
      });
      expect(apiResNext.status()).toBe(200);
      expect((await apiResNext.json()).redirectTo).toBe('/admin');

      const apiResRedirect = await apiCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: TEST_ADMIN_SECRET, redirect: unsafe },
      });
      expect(apiResRedirect.status()).toBe(200);
      expect((await apiResRedirect.json()).redirectTo).toBe('/admin');
      await apiCtx.close();
    }

    const ctx3 = await browser.newContext();
    const page3 = await ctx3.newPage();
    await page3.goto('/admin/login?redirect=//evil.com');
    await page3.getByRole('button', { name: 'Auth Token' }).click();
    await page3.locator('input[type="password"]').fill(TEST_ADMIN_SECRET);
    await page3.getByRole('button', { name: /Authenticate Studio Session/i }).click();
    await expect(page3).toHaveURL(/\/admin$/);
    await ctx3.close();
  });

  test('4. Production build returns identical Strict-Transport-Security across storefront, admin, API, and static assets', async ({
    request,
  }) => {
    const homeRes = await request.get('/');
    const adminRes = await request.get('/admin/login');
    const apiRes = await request.get('/api/admin/session-status');
    const staticRes = await request.get('/icon.svg');

    for (const res of [homeRes, adminRes, apiRes, staticRes]) {
      expect(res.headers()['strict-transport-security']).toBe('max-age=31536000');
      expect(res.headers()['x-frame-options']).toBe('DENY');
      expect(res.headers()['x-content-type-options']).toBe('nosniff');
    }
  });

  test('3. Negative: Customer login with an admin user credentials never sets admin session cookie and /admin still rejects browser', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const email = 'v4-admin-customer-neg@nava-creations.test';
    const password = 'NegAdminPass!2026';
    const passwordHash = await hashPassword(password);

    try {
      await prisma.user.upsert({
        where: { email },
        update: { role: 'STORE_MANAGER', isActive: true, passwordHash },
        create: {
          email,
          name: 'Studio Manager Negative Test',
          phone: '+919800008899',
          role: 'STORE_MANAGER',
          isActive: true,
          passwordHash,
        },
      });

      const ctx = await browser.newContext();
      const page = await ctx.newPage();

      await page.goto('/login');
      await page.fill('input[name="identifier"]', email);
      await page.fill('input[name="password"]', password);
      await page.click('button[type="submit"]:has-text("Sign In")');
      await expect(page).toHaveURL(/\/account/, { timeout: 10000 });

      // Must NOT set nava_admin_session cookie
      const cookies = await ctx.cookies();
      const adminCookie = cookies.find((c) => c.name === 'nava_admin_session');
      expect(adminCookie).toBeUndefined();

      // Storefront session-status must report isAdmin: false and no Studio Admin link
      const statusRes = await ctx.request.get('http://127.0.0.1:3000/api/admin/session-status');
      expect(statusRes.status()).toBe(200);
      expect(await statusRes.json()).toEqual({ isAdmin: false });
      await expect(page.locator('[data-testid="storefront-studio-admin-link"]')).toHaveCount(0);

      // Visiting /admin must still reject and redirect to /admin/login
      await page.goto('/admin');
      await expect(page).toHaveURL(/\/admin\/login/);

      await ctx.close();
    } finally {
      await prisma.customerSession.deleteMany({ where: { user: { email } } });
      await prisma.user.deleteMany({ where: { email } });
      await prisma.$disconnect();
    }
  });

  test('5. /admin/login renders Email + Password form immediately without Suspense flicker, zero console/network errors, stays stable over 1.5s, and signs in', async ({
    browser,
  }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: Array<{ url: string; status: number }> = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });
    page.on('response', (res) => {
      if (res.status() >= 400) {
        failedResponses.push({ url: res.url(), status: res.status() });
      }
    });

    // Initial SSR HTML must render the form immediately (no Loading fallback)
    const ssrRes = await ctx.request.get('http://localhost:3000/admin/login');
    expect(ssrRes.status()).toBe(200);
    const ssrHtml = await ssrRes.text();
    expect(ssrHtml).toContain('Admin Email');
    expect(ssrHtml).toContain('Admin Password');
    expect(ssrHtml).not.toContain('Loading studio sign-in');

    await page.goto('http://localhost:3000/admin/login', { waitUntil: 'networkidle' });

    const emailInput = page.locator('#admin-login-email');
    const passwordInput = page.locator('#admin-login-password');
    await expect(emailInput).toBeVisible();
    await expect(passwordInput).toBeVisible();

    // Verify exact DOM nodes remain mounted & visible over 1.5s (no blinking/remounting)
    const initialEmailHandle = await emailInput.elementHandle();
    const initialPasswordHandle = await passwordInput.elementHandle();
    expect(initialEmailHandle).toBeTruthy();
    expect(initialPasswordHandle).toBeTruthy();

    await page.waitForTimeout(1500);

    await expect(emailInput).toBeVisible();
    await expect(passwordInput).toBeVisible();
    const sameEmailNode = await page.evaluate(
      ([el, id]) => el === document.getElementById(id),
      [initialEmailHandle, 'admin-login-email'] as const
    );
    const samePasswordNode = await page.evaluate(
      ([el, id]) => el === document.getElementById(id),
      [initialPasswordHandle, 'admin-login-password'] as const
    );
    expect(sameEmailNode).toBe(true);
    expect(samePasswordNode).toBe(true);

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(failedResponses).toEqual([]);

    // Complete sign-in to /admin
    await emailInput.fill('admin@nava-creations.internal');
    await passwordInput.fill('Admin@Nava2026!');
    await page.getByRole('button', { name: /Authenticate Studio Session/i }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await ctx.close();
  });
});
