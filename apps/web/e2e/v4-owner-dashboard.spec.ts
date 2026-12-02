import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import { hashPassword } from '../lib/customer-auth';

const TEST_ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || 'test-only-admin-secret-at-least-32-chars!';

test.describe('NAVA V4 Section 6 — Owner Dashboard Command Centre', () => {
  test('1. Needs Attention counts match seeded DB, links route to filtered screens, and test orders are excluded unless toggled', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

    try {
      const [expectedPendingPayments, expectedNewEnquiries] = await Promise.all([
        prisma.order.count({
          where: {
            isTestOrder: false,
            paymentState: { in: ['under_review', 'paid_late', 'amount_mismatch'] },
          },
        }),
        prisma.enquiry.count({ where: { status: 'NEW' } }),
      ]);

      const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
      const page = await ctx.newPage();

      const authRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: TEST_ADMIN_SECRET },
      });
      expect(authRes.status()).toBe(200);

      await page.goto('/admin');
      const main = page.locator('main');
      await expect(main.locator('[data-testid="dashboard-needs-attention"]')).toBeVisible();
      await expect(main.locator('[data-testid="dashboard-quick-actions"]')).toBeVisible();
      await expect(main.locator('[data-testid="dashboard-add-product-btn"]')).toBeVisible();
      await expect(main.locator('[data-testid="dashboard-today-snapshot"]')).toBeVisible();
      await expect(main.locator('[data-testid="dashboard-recent-activity"]')).toBeVisible();

      // Verify zero horizontal overflow at 360px
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);

      // Verify counts match DB
      await expect(main.locator('[data-testid="attention-payments-card"]')).toContainText(
        String(expectedPendingPayments)
      );
      await expect(main.locator('[data-testid="attention-enquiries-card"]')).toContainText(
        String(expectedNewEnquiries)
      );

      // Verify quick action & card links
      await expect(main.locator('[data-testid="attention-payments-card"]')).toHaveAttribute(
        'href',
        '/admin/payments'
      );
      await expect(main.locator('[data-testid="attention-enquiries-card"]')).toHaveAttribute(
        'href',
        '/admin/enquiries'
      );
      await expect(main.locator('[data-testid="attention-orders-card"]')).toHaveAttribute(
        'href',
        '/admin/orders'
      );

      // Verify Analytics & Margins is collapsed by default and reveals heavy charts/waterfall/simulator when expanded
      const analyticsToggle = main.locator('[data-testid="analytics-margins-toggle"]');
      await expect(analyticsToggle).toBeVisible();
      await expect(analyticsToggle).toHaveAttribute('aria-expanded', 'false');
      await expect(main.locator('[data-testid="what-if-margin-simulator"]')).toHaveCount(0);
      await expect(main.locator('[data-testid="unit-economics-waterfall-section"]')).toHaveCount(0);
      await analyticsToggle.focus();
      await page.keyboard.press('Enter');
      await expect(analyticsToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(main.locator('[data-testid="unit-economics-waterfall-section"]')).toBeVisible();
      await expect(main.locator('[data-testid="what-if-margin-simulator"]')).toBeVisible();
      await expect(main.locator('[data-testid="conversion-funnel-card"]')).toBeVisible();
      await analyticsToggle.click();
      await expect(analyticsToggle).toHaveAttribute('aria-expanded', 'false');

      // Return to top of dashboard before clicking header-area test toggle on mobile 360px
      await page.evaluate(() => window.scrollTo(0, 0));

      // Toggle includeTestOrders
      const toggle = main.locator('[data-testid="dashboard-toggle-test-orders"]');
      await expect(toggle).toContainText('Include Test Orders');
      await toggle.click();
      await expect(page).toHaveURL(/includeTestOrders=1/);
      await expect(toggle).toContainText('Showing Test Orders');

      await ctx.close();
    } finally {
      await prisma.$disconnect();
    }
  });

  test('2. Role-aware visibility: ORDER_OPERATOR & CATALOG_EDITOR see only permitted cards & quick actions', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const passwordHash = await hashPassword('V4RoleDash!2026');

    try {
      for (const role of ['ORDER_OPERATOR', 'CATALOG_EDITOR'] as const) {
        const email = `v4-dash-${role.toLowerCase()}@nava-creations.test`;
        const roleLabel = role.replace(/_/g, ' ').toLowerCase();
        await prisma.user.upsert({
          where: { email },
          update: { role, name: `Dash Member (${roleLabel})`, isActive: true, passwordHash },
          create: {
            email,
            name: `Dash Member (${roleLabel})`,
            phone: role === 'ORDER_OPERATOR' ? '+919800007711' : '+919800007722',
            role,
            isActive: true,
            passwordHash,
          },
        });

        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
          data: { email, password: 'V4RoleDash!2026' },
        });

        await page.goto('/admin');
        await expect(page.getByRole('heading', { name: /Studio Overview/i })).toBeVisible();
        const main = page.locator('main');
        if (role === 'ORDER_OPERATOR') {
          await expect(main.locator('[data-testid="attention-payments-card"]')).toBeVisible();
          await expect(main.locator('[data-testid="attention-orders-card"]')).toBeVisible();
          // Must NOT see content editing, reviews, or financial analytics
          await expect(main.locator('[data-testid="dashboard-quick-actions"]')).not.toContainText(
            'Edit storefront content'
          );
          await expect(main.locator('[data-testid="attention-reviews-card"]')).toHaveCount(0);
          await expect(main.locator('[data-testid="analytics-margins-toggle"]')).toHaveCount(0);
        } else {
          // CATALOG_EDITOR sees low stock & reviews, NOT payments, packing slips, or financial analytics
          await expect(main.locator('[data-testid="attention-lowstock-card"]')).toBeVisible();
          await expect(main.locator('[data-testid="attention-reviews-card"]')).toBeVisible();
          await expect(main.locator('[data-testid="attention-payments-card"]')).toHaveCount(0);
          await expect(main.locator('[data-testid="dashboard-quick-actions"]')).not.toContainText(
            'Review payments'
          );
          await expect(main.locator('[data-testid="analytics-margins-toggle"]')).toHaveCount(0);
        }
        await ctx.close();
      }
    } finally {
      await prisma.$disconnect();
    }
  });
});
