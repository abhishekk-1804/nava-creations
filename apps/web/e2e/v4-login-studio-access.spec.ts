import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { PrismaClient } from '@nava/db';
import { hashPassword } from '../lib/customer-auth';
import { verifyRegistrationUiStep } from './helpers/auth-test-helper';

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

  test('6. Customer /login Email+Password & Google button -> lands cleanly on /account with stable tabs, header Account state, and unauth redirect', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const email = 'v4-cust-account-stable@nava-creations.test';
    const password = 'CustomerStable!2026';
    const passwordHash = await hashPassword(password);

    try {
      await prisma.user.upsert({
        where: { email },
        update: { role: 'CUSTOMER', isActive: true, passwordHash, name: 'Radhika Test' },
        create: {
          email,
          name: 'Radhika Test',
          phone: '+919800007766',
          role: 'CUSTOMER',
          isActive: true,
          passwordHash,
        },
      });

      const ctx = await browser.newContext();
      const page = await ctx.newPage();

      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // Unauthenticated /account redirects once to /login?redirect=%2Faccount
      await page.goto('http://localhost:3000/account');
      await expect(page).toHaveURL(/\/login\?redirect=%2Faccount/);

      // /login renders Email+Password and "Continue with Google" immediately; clicking Google handles gracefully
      await expect(page.locator('#identifier')).toBeVisible();
      await expect(page.locator('#password')).toBeVisible();
      const googleBtn = page.locator('[data-testid="google-signin-btn"]');
      await expect(googleBtn).toBeVisible();
      await expect(googleBtn).toContainText('Continue with Google');
      await googleBtn.click();
      await expect(page.locator('[data-testid="login-error-banner"]')).toBeVisible();

      // Sign in with Email + Password -> lands cleanly on /account
      await page.fill('#identifier', email);
      await page.fill('#password', password);
      await page.click('button[type="submit"]:has-text("Sign In")');
      await expect(page).toHaveURL(/\/account$/, { timeout: 10000 });

      // /account stays stably visible over 1.5s with working tabs & header Account state
      const heading = page.locator('h1');
      await expect(heading).toContainText('Welcome back, Radhika Test');
      await page.waitForTimeout(1500);
      await expect(page).toHaveURL(/\/account$/);
      await expect(heading).toContainText('Welcome back, Radhika Test');

      await expect(page.locator('[data-testid="header-account-link"]')).toHaveAttribute('data-authenticated', 'true');
      await expect(page.locator('[data-testid="header-account-active-dot"]')).toBeVisible();

      // Verify tabs work smoothly
      await page.locator('[data-testid="wallet-tab-btn"]').click();
      await expect(page.locator('text=NAVA Wallet')).toBeVisible();
      await page.getByRole('button', { name: 'Saved Addresses' }).click();
      await expect(page.getByRole('button', { name: /Add New Address/i })).toBeVisible();
      await page.getByRole('button', { name: 'Profile Information' }).click();
      await expect(page.locator('[data-testid="whatsapp-opt-out-toggle"]')).toBeVisible();

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      await ctx.close();
    } finally {
      await prisma.customerSession.deleteMany({ where: { user: { email } } });
      await prisma.user.deleteMany({ where: { email } });
      await prisma.$disconnect();
    }
  });

  test('7. Navbar Studio link opens /admin/login stably (even with stale admin cookie), signs in, and upgrades to Studio Admin pill', async ({
    browser,
  }) => {
    const ctx = await browser.newContext();
    await ctx.addCookies([
      {
        name: 'nava_admin_session',
        value: 'stale_expired_cookie_value_at_least_32_characters_long',
        domain: 'localhost',
        path: '/',
      },
    ]);
    const page = await ctx.newPage();

    await page.goto('http://localhost:3000/');
    const studioLink = page.locator('[data-testid="storefront-studio-signin-link"]');
    await expect(studioLink).toBeVisible();
    await studioLink.click();

    await expect(page).toHaveURL(/\/admin\/login/);
    const emailInput = page.locator('#admin-login-email');
    await expect(emailInput).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(emailInput).toBeVisible();

    await emailInput.fill('admin@nava-creations.internal');
    await page.fill('#admin-login-password', 'Admin@Nava2026!');
    await page.getByRole('button', { name: /Authenticate Studio Session/i }).click();
    await expect(page).toHaveURL(/\/admin$/);

    await page.goto('http://localhost:3000/');
    await expect(page.locator('[data-testid="storefront-studio-admin-link"]')).toBeVisible();
    await ctx.close();
  });

  test('8. /login Create Account tab uses unified Email Address or Mobile Number * input and supports email + phone registration', async ({
    browser,
  }) => {
    const ctx1 = await browser.newContext();
    const page1 = await ctx1.newPage();

    await page1.goto('http://localhost:3000/login');
    await page1.locator('[data-testid="login-mode-register-tab"]').click();

    // Single unified compulsory identifier input; separate email/phone inputs removed
    await expect(page1.locator('label[for="reg-identifier"]')).toContainText(/Email Address or Mobile Number \*/i);
    await expect(page1.locator('#reg-identifier')).toBeVisible();
    await expect(page1.locator('#reg-email')).toHaveCount(0);
    await expect(page1.locator('#reg-phone')).toHaveCount(0);
    await expect(page1.locator('[data-testid="studio-team-login-link"]')).toBeVisible();

    // Invalid identifier triggers client-side validation error
    await page1.fill('#reg-name', 'Unified Test User');
    await page1.fill('#reg-identifier', 'abc');
    await page1.fill('#reg-password', 'Secret123!');
    await page1.locator('form button[type="submit"]').click();
    await expect(page1.locator('[data-testid="login-error-banner"]')).toBeVisible();

    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
    try {
      // Valid email registration submits pending verification challenge, then completes OTP verification
      const email = `unified-${Date.now()}@nava-test.in`;
      await page1.fill('#reg-identifier', email);
      await page1.locator('form button[type="submit"]').click();
      await verifyRegistrationUiStep(page1, prisma, email);
      await expect(page1).toHaveURL(/\/account/, { timeout: 15000 });
      await ctx1.close();

      // Valid mobile number registration verifies via OTP before /account session
      const ctx2 = await browser.newContext();
      const page2 = await ctx2.newPage();
      await page2.goto('http://localhost:3000/login');
      await page2.locator('[data-testid="login-mode-register-tab"]').click();
      const phone = `+9198${Math.floor(10000000 + Math.random() * 89999999)}`;
      await page2.fill('#reg-name', 'Unified Phone User');
      await page2.fill('#reg-identifier', phone);
      await page2.fill('#reg-password', 'Secret123!');
      await page2.locator('form button[type="submit"]').click();
      await verifyRegistrationUiStep(page2, prisma, phone);
      await expect(page2).toHaveURL(/\/account/, { timeout: 15000 });
      await ctx2.close();
    } finally {
      await prisma.$disconnect();
    }
  });
});
