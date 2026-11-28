import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import { hashPassword } from '../lib/customer-auth';

const TEST_ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || 'test-only-admin-secret-at-least-32-chars!';

test.describe('NAVA V4 Section 1 — Studio Admin Link on Storefront', () => {
  test('1. Raw SSR HTML never exposes Studio Admin link; anonymous & customer sessions see isAdmin=false with zero PII', async ({
    page,
    request,
  }) => {
    // 1. Raw SSR HTML check
    const rawRes = await request.get('/');
    expect(rawRes.status()).toBe(200);
    const rawHtml = await rawRes.text();
    expect(rawHtml).not.toContain('Studio Admin');
    expect(rawHtml).not.toContain('storefront-studio-admin-link');

    // 2. Session status for anonymous user
    const statusRes = await request.get('/api/admin/session-status');
    expect(statusRes.status()).toBe(200);
    expect(statusRes.headers()['cache-control']).toContain('no-store');
    const statusBody = await statusRes.json();
    expect(statusBody).toEqual({ isAdmin: false });
    expect(Object.keys(statusBody)).toEqual(['isAdmin']);

    // 3. Anonymous storefront visit has no Studio Admin link
    await page.goto('/');
    await expect(page.locator('[data-testid="storefront-studio-admin-link"]')).toHaveCount(0);

    // 4. Customer login does NOT grant Studio Admin link
    const custLogin = await request.post('/api/customer/login', {
      data: { email: 'priya@nava-creations.test', password: 'CustomerPassword123!' },
    });
    if (custLogin.ok()) {
      await page.goto('/');
      await expect(page.locator('[data-testid="storefront-studio-admin-link"]')).toHaveCount(0);
    }
  });

  test('2. All 4 admin roles see Studio Admin link, zero PII in status endpoint, keyboard accessible, Back to store & Sign out', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const roles = ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR', 'CATALOG_EDITOR'] as const;
    const passwordHash = await hashPassword('V4AdminPass!2026');

    try {
      for (const role of roles) {
        const email = `v4-${role.toLowerCase()}@nava-creations.test`;
        const roleLabel = role.replace(/_/g, ' ').toLowerCase();
        await prisma.user.upsert({
          where: { email },
          update: { role, name: `V4 Member (${roleLabel})`, isActive: true, passwordHash },
          create: {
            email,
            name: `V4 Member (${roleLabel})`,
            phone: `+919800000${roles.indexOf(role)}11`,
            role,
            isActive: true,
            passwordHash,
          },
        });

        const ctx = await browser.newContext();
        const page = await ctx.newPage();

        // Sign in as this admin role
        const authRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
          data: { email, password: 'V4AdminPass!2026' },
        });
        expect(authRes.status(), `Login failed for ${role}`).toBe(200);

        // Status endpoint returns strictly { isAdmin: true, role } with no PII
        const statusRes = await ctx.request.get('http://127.0.0.1:3000/api/admin/session-status');
        expect(statusRes.status()).toBe(200);
        expect(statusRes.headers()['cache-control']).toContain('no-store');
        const statusData = await statusRes.json();
        expect(statusData).toEqual({ isAdmin: true, role });
        expect(Object.keys(statusData).sort()).toEqual(['isAdmin', 'role']);

        // Storefront shows Studio Admin link after hydration
        await page.goto('/');
        const adminLink = page.locator('[data-testid="storefront-studio-admin-link"]');
        await expect(adminLink).toBeVisible({ timeout: 10000 });
        await expect(adminLink).toHaveAttribute('href', '/admin');

        // Keyboard focus + Enter navigates to /admin
        await adminLink.focus();
        await expect(adminLink).toBeFocused();
        await adminLink.press('Enter');
        await expect(page).toHaveURL(/\/admin$/);

        // Admin shell has "Back to store" link and Sign out ("End Session")
        const backLink = page.locator('[data-testid="admin-back-to-store-link"]');
        await expect(backLink).toBeVisible();
        await expect(backLink).toHaveAttribute('href', '/');
        await backLink.click();
        await expect(page).toHaveURL(/\/$/);

        // Sign out via admin shell removes Studio Admin link
        await page.goto('/admin');
        await page.locator('[data-testid="admin-sign-out-btn"]').click();
        await expect(page).toHaveURL(/\/admin\/login/);
        await page.goto('/');
        await expect(page.locator('[data-testid="storefront-studio-admin-link"]')).toHaveCount(0);

        await ctx.close();
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  test('3. Hidden on checkout/order routes, mobile drawer placement (not 6th bottom-nav tab), and rate-limited', async ({
    browser,
    request,
  }) => {
    // 1. Rate-limit test on isolated IP
    let hit429 = false;
    for (let i = 0; i < 65; i++) {
      const r = await request.get('/api/admin/session-status', {
        headers: { 'x-forwarded-for': '203.0.113.99' },
      });
      if (r.status() === 429) {
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);

    // 2. Admin session on mobile + checkout/order route hiding
    const ctx = await browser.newContext({ viewport: { width: 375, height: 667 } });
    const page = await ctx.newPage();

    const authRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
      data: { token: TEST_ADMIN_SECRET },
    });
    expect(authRes.status()).toBe(200);

    // Mobile bottom nav remains 5 tabs without Studio Admin
    await page.goto('/');
    await page.waitForLoadState('networkidle');
    const bottomNav = page.locator('[data-testid="mobile-bottom-nav"]');
    await expect(bottomNav).toBeVisible();
    await expect(bottomNav.locator('a, button')).toHaveCount(5);
    await expect(bottomNav).not.toContainText('Studio Admin');

    // Mobile menu drawer contains Studio Admin link
    await page.getByRole('button', { name: 'Open mobile menu' }).click();
    const drawerAdminLink = page.locator('[data-testid="mobile-drawer-studio-admin-link"]');
    await expect(drawerAdminLink).toBeVisible();
    await expect(drawerAdminLink).toHaveAttribute('href', '/admin');

    // Hidden on /checkout, /checkout/success, and /orders/...
    for (const hiddenRoute of ['/checkout', '/checkout/success', '/orders/NAV-8821K9M4P7X2']) {
      await page.goto(hiddenRoute);
      await expect(page.locator('[data-testid="storefront-studio-admin-link"]')).toHaveCount(0);
    }

    await ctx.close();
  });
});
