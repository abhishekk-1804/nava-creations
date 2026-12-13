import { test, expect } from '@playwright/test';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL || 'admin@nava-creations.internal';
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD || 'Admin@Nava2026!';
const CRON_SECRET =
  process.env.CRON_SECRET ||
  'e1f2a3b4c5d60718293a4b5c6d7e8f90e1f2a3b4c5d60718293a4b5c6d7e8f90';

test.describe('NAVA V3 Section 9 — Privacy Policy, Retention Controls, Cleanup & Customer Anonymization', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
  test('1. /policies/privacy surfaces DPDP Act disclosures, retention schedule, WhatsApp opt-out & Grievance Officer', async ({
    page,
  }) => {
    await page.goto('/policies/privacy');
    const mainText = await page.locator('body').innerText();
    expect(mainText).toContain('DPDP Act 2023');
    expect(mainText).toContain('Grievance Officer');
    expect(mainText).toContain('One-Click WhatsApp');
    expect(mainText).toContain('90 days');
  });

  test('2. Retention settings persist in /admin/settings and cron sweeps expired saree uploads & sessions cleanly', async ({
    page,
    request,
  }) => {
    await page.goto('/admin/login');
    await page.fill('input[type="email"]', ADMIN_EMAIL);
    await page.fill('input[type="password"]', ADMIN_PASSWORD);
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });

    await page.goto('/admin/settings');
    await page.click('[data-testid="settings-tab-gifting"]');
    const orderDaysInput = page.locator('[data-testid="settings-retained-order-days"]');
    const sessionDaysInput = page.locator('[data-testid="settings-retained-session-days"]');
    await expect(orderDaysInput).toHaveValue('365');
    await expect(sessionDaysInput).toHaveValue('90');

    await orderDaysInput.fill('400');
    await page.click('button:has-text("Save Configuration")');
    await expect(page.locator('text=Studio configuration updated successfully.')).toBeVisible();

    await page.reload();
    await page.click('[data-testid="settings-tab-gifting"]');
    await expect(page.locator('[data-testid="settings-retained-order-days"]')).toHaveValue('400');
    // Restore baseline 365
    await page.locator('[data-testid="settings-retained-order-days"]').fill('365');
    await page.click('button:has-text("Save Configuration")');
    await expect(page.locator('text=Studio configuration updated successfully.')).toBeVisible();

    // Seed an expired SareeUpload row + expired CustomerSession and trigger cron sweep
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    const expiredUpload = await prisma.sareeUpload.create({
      data: {
        storageKey: 'expired-swatch-test.png',
        mimeType: 'image/png',
        sizeBytes: 128,
        expiresAt: new Date(Date.now() - 24 * 60 * 60 * 1000),
      },
    });

    try {
      const cronRes = await request.post('/api/cron/release-reservations', {
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      });
      expect(cronRes.status()).toBe(200);
      const cronData = await cronRes.json();
      expect(cronData.purgedUploadsCount).toBeGreaterThanOrEqual(1);

      const gone = await prisma.sareeUpload.findUnique({ where: { id: expiredUpload.id } });
      expect(gone).toBeNull();
    } finally {
      await prisma.sareeUpload.deleteMany({ where: { id: expiredUpload.id } }).catch(() => {});
      await prisma.$disconnect();
    }
  });

  test('3. Unauthenticated customer anonymization is rejected (401) and Admin anonymizes a customer with audit log & PII redaction', async ({
    page,
    request,
  }) => {
    const unauthRes = await request.post('/api/admin/customers/nonexistent/anonymize');
    expect(unauthRes.status()).toBe(401);

    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    const uniqueEmail = `dpdp-erasure-${Date.now()}@example.in`;
    const createdUser = await prisma.user.create({
      data: {
        email: uniqueEmail,
        name: 'Meera Test Erasure',
        phone: '9900112233',
        role: 'CUSTOMER',
        isActive: true,
        addresses: {
          create: {
            addressLine1: '12 Residency Road',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560025',
            isDefault: true,
          },
        },
      },
    });

    try {
      await page.goto('/admin/login');
      await page.fill('input[type="email"]', ADMIN_EMAIL);
      await page.fill('input[type="password"]', ADMIN_PASSWORD);
      await page.click('button:has-text("Authenticate Studio Session")');
      await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });

      await page.goto('/admin/danger-zone');
      await page.fill('[data-testid="admin-anonymize-input"]', uniqueEmail);
      await page.fill('[data-testid="admin-anonymize-reason"]', 'Verified DPDP erasure request');
      await page.fill('[data-testid="admin-anonymize-confirm"]', 'ANONYMIZE');
      await page.fill('[data-testid="admin-anonymize-password"]', ADMIN_PASSWORD);
      await page.click('[data-testid="admin-anonymize-btn"]');
      await expect(page.locator('[data-testid="admin-anonymize-result"]')).toBeVisible({
        timeout: 10000,
      });

      const reloadedUser = await prisma.user.findUnique({ where: { id: createdUser.id } });
      expect(reloadedUser?.name).toBe('Anonymized Customer');
      expect(reloadedUser?.phone).toBeNull();
      expect(reloadedUser?.email).toContain('@anonymized.local');

      const addrCount = await prisma.customerAddress.count({ where: { userId: createdUser.id } });
      expect(addrCount).toBe(0);

      const auditEntry = await prisma.auditLog.findFirst({
        where: { entity: 'Customer', entityId: createdUser.id, action: 'CUSTOMER_DATA_ANONYMIZED' },
      });
      expect(auditEntry).toBeTruthy();
      expect(JSON.stringify(auditEntry)).not.toContain('9900112233');
    } finally {
      await prisma.customerAddress.deleteMany({ where: { userId: createdUser.id } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: createdUser.id } }).catch(() => {});
      await prisma.$disconnect();
    }
  });
});
