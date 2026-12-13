import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import { hashPassword } from '../lib/customer-auth';

const TEST_ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || 'test-only-admin-secret-at-least-32-chars!';

test.describe('NAVA V4 Section 5 — Gifting & Bulk Programme Controls in Admin', () => {
  test.describe.configure({ mode: 'serial' });

  test('1. Bounds validation, role check (403), audit entry, and immediate storefront reflection on /corporate-gifting & PDP', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const passwordHash = await hashPassword('V4GiftingOp!2026');

    try {
      await prisma.user.upsert({
        where: { email: 'v4-op-gifting@nava-creations.test' },
        update: { role: 'ORDER_OPERATOR', isActive: true, passwordHash },
        create: {
          email: 'v4-op-gifting@nava-creations.test',
          name: 'Operator No Gifting',
          phone: '+919800005566',
          role: 'ORDER_OPERATOR',
          isActive: true,
          passwordHash,
        },
      });

      // 1. ORDER_OPERATOR gets 403 when trying to update gifting settings
      const opCtx = await browser.newContext();
      await opCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: 'v4-op-gifting@nava-creations.test', password: 'V4GiftingOp!2026' },
      });
      const opRes = await opCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { bulkMinQty: 12 },
      });
      expect(opRes.status()).toBe(403);
      await opCtx.close();

      // 2. STORE_MANAGER: bounds validation (422) + valid save -> audit entry -> storefront update
      const adminCtx = await browser.newContext();
      const page = await adminCtx.newPage();
      await adminCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: TEST_ADMIN_SECRET },
      });

      // Out-of-bounds bulkMinQty rejected with 422
      const badMinRes = await adminCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { bulkMinQty: 1 },
      });
      expect(badMinRes.status()).toBe(422);

      const badValidityRes = await adminCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { quoteValidityDays: 99 },
      });
      expect(badValidityRes.status()).toBe(422);

      // Update via /admin/settings UI card
      await page.goto('/admin/settings');
      await page.click('[data-testid="settings-tab-gifting"]');
      await expect(page.locator('[data-testid="admin-gifting-bulk-card"]')).toBeVisible();
      await page.fill('[data-testid="settings-bulk-min-qty-input"]', '12');
      await page.fill('[data-testid="settings-gifting-min-order-input"]', '7500');
      await page.fill('[data-testid="settings-quote-validity-input"]', '21');
      await page.locator('button[type="submit"]').click();
      await expect(page.locator('text=Studio configuration updated successfully.')).toBeVisible();

      // Verify audit entry created
      const audit = await prisma.auditLog.findFirst({
        where: { entity: 'STUDIO_SETTINGS', action: 'SETTINGS_UPDATED' },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit).toBeTruthy();

      // Verify /corporate-gifting immediately reflects new minimum & validity
      await page.goto('/corporate-gifting');
      await expect(page.locator('[data-testid="gifting-programme-minimums"]')).toContainText('12 sets');
      await expect(page.locator('[data-testid="gifting-programme-minimums"]')).toContainText('7,500');
      await expect(page.locator('[data-testid="gifting-programme-minimums"]')).toContainText('21 days');

      // Verify PDP reflects new bulk tier minimum
      await page.goto('/products/ruby-jadau-bridal-chuda');
      await expect(page.locator('main [data-testid="bulk-tier-pricing"]')).toContainText('12–24 sets');

      // Restore defaults cleanly
      await adminCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: {
          bulkMinQty: 10,
          bulkTier1DiscountPct: 10,
          bulkTier2MinQty: 25,
          bulkTier2DiscountPct: 15,
          bulkTier3MinQty: 50,
          bulkTier3DiscountPct: 20,
          giftingMinOrderPaise: 500000,
          quoteValidityDays: 14,
          upiLimitThresholdPaise: 10000000,
        },
      });
      await adminCtx.close();
    } finally {
      await prisma.$disconnect();
    }
  });
});
