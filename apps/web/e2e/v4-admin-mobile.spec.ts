import { test, expect, devices } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { PrismaClient } from '@nava/db';

const TEST_ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET || 'test-only-admin-secret-at-least-32-chars!';

const MOBILE_VIEWPORTS = [
  { name: 'Pixel 5', config: devices['Pixel 5'] },
  { name: 'iPhone 13', config: devices['iPhone 13'] },
];

test.describe('NAVA V4 Section 7 — Admin on a Phone (Mobile Admin & Accessibility)', () => {
  for (const vp of MOBILE_VIEWPORTS) {
    test(`1. ${vp.name}: compact mobile header, slide-out drawer, quick payments link & zero horizontal overflow across admin routes`, async ({
      browser,
    }) => {
      test.setTimeout(90000);
      const ctx = await browser.newContext({
        viewport: vp.config.viewport,
        hasTouch: true,
        isMobile: true,
      });
      const page = await ctx.newPage();

      const authRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: TEST_ADMIN_SECRET },
      });
      expect(authRes.status()).toBe(200);

      for (const route of ['/admin', '/admin/payments', '/admin/orders', '/admin/enquiries', '/admin/inventory', '/admin/content']) {
        await page.goto(route);
        await page.waitForLoadState('networkidle');

        // Zero horizontal overflow
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(overflow, `Expected zero horizontal overflow on ${route} (${vp.name})`).toBe(false);

        // Compact mobile header + quick Payments link >= 44px
        const menuBtn = page.locator('[data-testid="admin-mobile-menu-btn"]');
        const paymentsLink = page.locator('[data-testid="admin-mobile-payments-link"]');
        await expect(menuBtn).toBeVisible();
        await expect(paymentsLink).toBeVisible();

        const menuBox = await menuBtn.boundingBox();
        const payBox = await paymentsLink.boundingBox();
        expect(menuBox && menuBox.height >= 44 && menuBox.width >= 44).toBe(true);
        expect(payBox && payBox.height >= 44).toBe(true);

        // Axe WCAG 2.0 A/AA check (0 serious or critical violations)
        const axe = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa'])
          .analyze();
        const seriousOrCritical = axe.violations.filter(
          (v) => v.impact === 'serious' || v.impact === 'critical'
        );
        expect(
          seriousOrCritical,
          `Axe violations on ${route} (${vp.name}): ${JSON.stringify(seriousOrCritical.map((v) => v.id))}`
        ).toHaveLength(0);
      }

      // Slide-out drawer opens & closes on /admin
      await page.goto('/admin');
      await page.locator('[data-testid="admin-mobile-menu-btn"]').click();
      await expect(page.locator('#admin-sidebar-nav')).toBeVisible();
      await page.locator('[data-testid="admin-mobile-menu-close"]').click();

      // Quick Payments link navigates directly to /admin/payments
      await page.locator('[data-testid="admin-mobile-payments-link"]').click();
      await expect(page).toHaveURL(/\/admin\/payments/);

      // Mobile card containers visible on orders, enquiries, inventory
      await page.goto('/admin/orders');
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[data-testid="orders-mobile-cards"]')).toBeVisible();

      await page.goto('/admin/enquiries');
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[data-testid="enquiries-mobile-cards"]')).toBeVisible();

      await page.goto('/admin/inventory');
      await page.waitForLoadState('networkidle');
      await expect(page.locator('[data-testid="inventory-mobile-cards"]')).toBeVisible();

      await ctx.close();
    });
  }

  test('2. Mobile Payment Queue: cards, copy UTR, 24h cap countdown, >=44px targets & bottom-sheet approve/reject', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });

    const variant = await prisma.productVariant.findFirst({ select: { id: true, sku: true, size: true, pricePaise: true, product: { select: { name: true } } } });
    expect(variant).toBeTruthy();

    const ts = Date.now();
    const approveOrderNum = `NAV-MOBAPP-${ts}`;
    const rejectOrderNum = `NAV-MOBREJ-${ts}`;
    const approveUtr = `440011223344`;
    const rejectUtr = `550011223344`;
    const deadline = new Date(Date.now() + 18 * 3600 * 1000);

    try {
      for (const item of [
        { orderNumber: approveOrderNum, utr: approveUtr },
        { orderNumber: rejectOrderNum, utr: rejectUtr },
      ]) {
        const addr = {
          name: 'Mobile Admin Test',
          phone: '+919888811122',
          addressLine1: 'Indiranagar, Bengaluru',
          city: 'Bengaluru',
          stateName: 'Karnataka',
          pincode: '560038',
        };
        const order = await prisma.order.create({
          data: {
            orderNumber: item.orderNumber,
            status: 'AWAITING_PAYMENT_VERIFICATION',
            paymentMethod: 'UPI_MERCHANT_QR',
            paymentState: 'under_review',
            verificationDeadlineAt: deadline,
            subtotalPaise: variant!.pricePaise,
            shippingPaise: 0,
            totalPaise: variant!.pricePaise,
            shippingAddress: addr,
            billingAddress: addr,
            isTestOrder: true,
          },
        });
        await prisma.payment.create({
          data: {
            orderId: order.id,
            method: 'UPI_MERCHANT_QR',
            paymentReference: `PAY-${item.orderNumber}`,
            status: 'AWAITING_VERIFICATION',
            amountPaise: variant!.pricePaise,
            claimedUtr: item.utr,
          },
        });
      }

      const ctx = await browser.newContext({
        viewport: devices['Pixel 5'].viewport,
        hasTouch: true,
        isMobile: true,
      });
      const page = await ctx.newPage();

      const authRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: TEST_ADMIN_SECRET },
      });
      expect(authRes.status()).toBe(200);

      await page.goto('/admin/payments');
      await expect(page.locator('[data-testid="under-review-mobile-cards"]')).toBeVisible();
      await expect(page.locator('[data-testid="under-review-queue-table"]')).toBeHidden();

      const approveCard = page.locator(`[data-testid="mobile-review-card-${approveOrderNum}"]`);
      await expect(approveCard).toBeVisible();
      await expect(approveCard).toContainText(approveUtr);
      await expect(approveCard).toContainText(/left in 24h cap/i);

      // Copy UTR button >= 44px
      const copyBtn = page.locator(`[data-testid="mobile-copy-utr-btn-${approveOrderNum}"]`);
      const copyBox = await copyBtn.boundingBox();
      expect(copyBox && copyBox.height >= 44).toBe(true);
      await copyBtn.click();
      await expect(copyBtn).toContainText('Copied');

      // Approve button >= 44px and opens bottom sheet with disabled confirm until bankRef entered
      const approveBtn = page.locator(`[data-testid="mobile-approve-payment-btn-${approveOrderNum}"]`);
      const approveBox = await approveBtn.boundingBox();
      expect(approveBox && approveBox.height >= 44).toBe(true);
      await approveBtn.click();

      const modal = page.locator('[data-testid="payment-review-confirm-modal"]');
      await expect(modal).toBeVisible();
      const confirmBtn = page.locator('[data-testid="confirm-review-decision-btn"]');
      await expect(confirmBtn).toBeDisabled();

      await page.locator('[data-testid="approve-bank-ref-input"]').fill(approveUtr);
      await page.locator('[data-testid="approve-note-input"]').fill('Verified from phone');
      await expect(confirmBtn).toBeEnabled();
      await confirmBtn.click();
      await expect(approveCard).toHaveCount(0, { timeout: 10000 });

      // Reject flow on mobile
      const rejectBtn = page.locator(`[data-testid="mobile-reject-payment-btn-${rejectOrderNum}"]`);
      const rejectBox = await rejectBtn.boundingBox();
      expect(rejectBox && rejectBox.height >= 44).toBe(true);
      await rejectBtn.click();

      await expect(confirmBtn).toBeDisabled();
      await page.locator('[data-testid="reject-reason-input"]').fill('UTR not found in bank app');
      await expect(confirmBtn).toBeEnabled();
      await confirmBtn.click();
      await expect(page.locator(`[data-testid="mobile-review-card-${rejectOrderNum}"]`)).toHaveCount(0, {
        timeout: 10000,
      });

      await ctx.close();
    } finally {
      await prisma.orderDocument.deleteMany({
        where: {
          order: { orderNumber: { in: [approveOrderNum, rejectOrderNum] } },
          parentDocumentId: { not: null },
        },
      });
      await prisma.orderDocument.deleteMany({
        where: { order: { orderNumber: { in: [approveOrderNum, rejectOrderNum] } } },
      });
      await prisma.payment.deleteMany({
        where: { order: { orderNumber: { in: [approveOrderNum, rejectOrderNum] } } },
      });
      await prisma.order.deleteMany({
        where: { orderNumber: { in: [approveOrderNum, rejectOrderNum] } },
      });
      await prisma.$disconnect();
    }
  });
});
