import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import { hashPassword } from '../lib/customer-auth';
import { DEFAULT_STOREFRONT_CONTENT } from '../lib/content-settings';

const TEST_ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || 'test-only-admin-secret-at-least-32-chars!';

test.describe('NAVA V4 Section 4 — Content & Appearance Admin Page', () => {
  test.describe.configure({ mode: 'serial' });

  test('1. Live preview, validation messages, unsaved state, save & reload persistence, reset to default, and restore previous version', async ({
    browser,
  }) => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    const loginRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
      data: { token: TEST_ADMIN_SECRET },
    });
    expect(loginRes.status()).toBe(200);

    try {
      await page.goto('/admin/content');
      await expect(page.getByRole('heading', { name: 'Content & Appearance' })).toBeVisible();

      // Save is initially disabled when nothing has changed
      const saveBtn = page.locator('[data-testid="content-save-btn"]');
      await expect(saveBtn).toBeDisabled();

      // Typing invalid HTML shows accessible inline validation error & disables Save
      const heroInput = page.locator('#heroHeading');
      await heroInput.fill('<script>alert(1)</script>');
      await expect(page.locator('#err-heroHeading')).toBeVisible();
      await expect(page.locator('[data-testid="content-unsaved-badge"]')).toBeVisible();
      await expect(saveBtn).toBeDisabled();

      // Typing valid heading updates live preview immediately (desktop + mobile width toggle)
      await heroInput.fill('Festive Heritage Bangles, Crafted in Bengaluru.');
      const preview = page.locator('[data-testid="content-live-preview"]');
      await expect(preview).toContainText('Festive Heritage Bangles, Crafted in Bengaluru.');

      await page.locator('[data-testid="preview-width-mobile"]').click();
      await expect(preview).toHaveClass(/max-w-\[360px\]/);
      await page.locator('[data-testid="preview-width-desktop"]').click();

      // Insert token chip into announcementText
      await page.locator('#announcementText').focus();
      await page.locator('[data-testid="token-chip-freeShippingThreshold"]').click();
      await expect(page.locator('#announcementText')).toHaveValue(/\{freeShippingThreshold\}/);
      await expect(preview).toContainText('₹1,999');

      // Save & reload persistence
      await expect(saveBtn).toBeEnabled();
      await saveBtn.click();
      await expect(page.locator('[data-testid="content-success-toast"]')).toBeVisible();

      await page.reload();
      await expect(page.locator('#heroHeading')).toHaveValue('Festive Heritage Bangles, Crafted in Bengaluru.');

      // Restore previous value from Recent Content Changes
      const restoreBtn = page.locator('[data-testid^="restore-change-"]').first();
      await expect(restoreBtn).toBeVisible();
      await restoreBtn.click();
      await expect(page.locator('[data-testid="content-success-toast"]')).toBeVisible();

      // Reset heroHeading & announcementText back to exact defaults
      await page.locator('[data-testid="reset-heroHeading"]').click();
      await expect(page.locator('#heroHeading')).toHaveValue(DEFAULT_STOREFRONT_CONTENT.heroHeading);
      await page.locator('[data-testid="reset-announcementText"]').click();
      await expect(page.locator('#announcementText')).toHaveValue(DEFAULT_STOREFRONT_CONTENT.announcementText);
    } finally {
      await ctx.request.post('http://127.0.0.1:3000/api/admin/content', {
        data: { action: 'resetField', field: 'heroHeading' },
      }).catch(() => {});
      await ctx.request.post('http://127.0.0.1:3000/api/admin/content', {
        data: { action: 'resetField', field: 'announcementText' },
      }).catch(() => {});
      await ctx.close();
    }
  });

  test('2. Non-editor role (ORDER_OPERATOR) sees read-only notice with edit/save controls disabled', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const passwordHash = await hashPassword('V4OpReadOnly!2026');

    try {
      await prisma.user.upsert({
        where: { email: 'v4-op-readonly@nava-creations.test' },
        update: { role: 'ORDER_OPERATOR', isActive: true, passwordHash },
        create: {
          email: 'v4-op-readonly@nava-creations.test',
          name: 'Operator Viewer',
          phone: '+919800004321',
          role: 'ORDER_OPERATOR',
          isActive: true,
          passwordHash,
        },
      });

      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      const loginRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: 'v4-op-readonly@nava-creations.test', password: 'V4OpReadOnly!2026' },
      });
      expect(loginRes.status()).toBe(200);

      await page.goto('/admin/content');
      await expect(page.locator('[data-testid="content-readonly-banner"]')).toBeVisible();
      await expect(page.locator('#heroHeading')).toBeDisabled();
      await expect(page.locator('[data-testid="content-save-btn"]')).toHaveCount(0);
      await ctx.close();
    } finally {
      await prisma.$disconnect();
    }
  });
});
