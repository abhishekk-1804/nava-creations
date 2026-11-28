import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET!;
const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-finish/step5');

async function adminLogin(ctx: import('@playwright/test').BrowserContext) {
  const res = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
    data: { token: ADMIN_SECRET },
  });
  expect(res.status()).toBe(200);
}

async function assertNoMainOverflow(page: import('@playwright/test').Page) {
  const metrics = await page.evaluate(() => {
    const main = document.querySelector('main');
    return {
      htmlOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      mainOverflow: main ? main.scrollWidth > main.clientWidth : false,
    };
  });
  expect(metrics.htmlOverflow).toBe(false);
  expect(metrics.mainOverflow).toBe(false);
}

test.describe('V5 Finish Step 5 — Recent Activity & Audit Strict Allowlist', () => {
  test('1. /admin Recent Activity and /admin/audit use positive allowlist, filter noise (FUNNEL_EVENT/OWNER_ALERT/CRON_RUN/ORDER_NOTIFICATION), and render human sentences + person + IST time', async ({
    browser,
  }) => {
    test.setTimeout(90000);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const createdIds: string[] = [];
    const marker = `ZZ5-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      const adminUser = await prisma.user.findFirst({
        where: { role: 'SUPER_ADMIN', isActive: true },
        select: { id: true, name: true },
      });
      expect(adminUser).toBeTruthy();

      const now = Date.now();
      const inserted = await Promise.all([
        // Real operational events that MUST be visible
        prisma.auditLog.create({
          data: {
            userId: adminUser!.id,
            action: 'PAYMENT_VERIFIED',
            entity: 'Payment',
            entityId: `NAV-${marker}-PAY`,
            newValues: { verifiedTransactionId: `UTR${marker}`, actorRole: 'SUPER_ADMIN' },
            createdAt: new Date(now + 2000),
          },
        }),
        prisma.auditLog.create({
          data: {
            userId: adminUser!.id,
            action: 'ORDER_SHIPPED',
            entity: 'Order',
            entityId: `NAV-${marker}-SHIP`,
            newValues: { trackingNumber: `BLUEDART-${marker}`, actorRole: 'SUPER_ADMIN' },
            createdAt: new Date(now + 1500),
          },
        }),
        // Technical noise inserted EVEN MORE RECENTLY than the real events (MUST be filtered out by allowlist!)
        prisma.auditLog.create({
          data: {
            action: 'view_product',
            entity: 'FUNNEL_EVENT',
            entityId: `noise-funnel-${marker}`,
            newValues: { slug: `noise-${marker}` },
            createdAt: new Date(now + 5000),
          },
        }),
        prisma.auditLog.create({
          data: {
            action: 'OWNER_ALERT_NEW_DEVICE_LOGIN',
            entity: 'OWNER_ALERT',
            entityId: `noise-alert-${marker}`,
            newValues: { summary: `noise-alert-${marker}` },
            createdAt: new Date(now + 4500),
          },
        }),
        prisma.auditLog.create({
          data: {
            action: 'CRON_RUN',
            entity: 'SYSTEM_CRON',
            entityId: `noise-cron-${marker}`,
            newValues: { processed: 0 },
            createdAt: new Date(now + 4000),
          },
        }),
        prisma.auditLog.create({
          data: {
            action: 'ORDER_CONFIRMED_WHATSAPP',
            entity: 'ORDER_NOTIFICATION',
            entityId: `noise-wa-${marker}`,
            newValues: { recipient: '+919999999999' },
            createdAt: new Date(now + 3500),
          },
        }),
      ]);
      for (const r of inserted) createdIds.push(r.id);

      await adminLogin(ctx);
      const page = await ctx.newPage();

      // 1. Owner Dashboard Recent Activity
      await page.goto('/admin', { waitUntil: 'networkidle' });
      const recentCard = page.getByTestId('dashboard-recent-activity');
      await expect(recentCard).toBeVisible();
      await expect(recentCard).toContainText(`Verified payment for NAV-${marker}-PAY`);
      await expect(recentCard).toContainText(`Marked order NAV-${marker}-SHIP as shipped`);
      await expect(recentCard).toContainText(adminUser!.name || 'Super');
      await expect(recentCard).toContainText('IST');

      // Assert noise is strictly excluded even though its timestamps are newer
      await expect(recentCard).not.toContainText(`noise-funnel-${marker}`);
      await expect(recentCard).not.toContainText(`noise-alert-${marker}`);
      await expect(recentCard).not.toContainText(`noise-cron-${marker}`);
      await expect(recentCard).not.toContainText(`noise-wa-${marker}`);
      await expect(recentCard).not.toContainText('FUNNEL_EVENT');
      await expect(recentCard).not.toContainText('OWNER_ALERT');

      await assertNoMainOverflow(page);
      await recentCard.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'dashboard-activity-1440.png') });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(150);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'dashboard-activity-1280.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(200);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'dashboard-activity-390.png') });

      // 2. /admin/audit Admin Activity vs Storefront Funnel Events
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/admin/audit', { waitUntil: 'networkidle' });
      const auditTable = page.getByTestId('admin-audit-table').first();
      await expect(auditTable).toBeVisible({ timeout: 10000 });
      await expect(auditTable).toContainText(`Verified payment for NAV-${marker}-PAY`);
      await expect(auditTable).toContainText(`Marked order NAV-${marker}-SHIP as shipped`);
      await expect(auditTable).not.toContainText(`noise-funnel-${marker}`);
      await expect(auditTable).not.toContainText(`noise-alert-${marker}`);
      await expect(auditTable).not.toContainText(`noise-cron-${marker}`);
      await expect(auditTable).not.toContainText(`noise-wa-${marker}`);

      // Verify API directly honors allowlist
      const adminAuditRes = await page.request.get('/api/admin/audit?mode=admin&limit=25');
      expect(adminAuditRes.status()).toBe(200);
      const adminAuditBody = await adminAuditRes.json();
      const serializedAdminLogs = JSON.stringify(adminAuditBody.logs || []);
      expect(serializedAdminLogs).toContain(`NAV-${marker}-PAY`);
      expect(serializedAdminLogs).not.toContain(`noise-funnel-${marker}`);
      expect(serializedAdminLogs).not.toContain(`noise-alert-${marker}`);
      expect(serializedAdminLogs).not.toContain(`noise-cron-${marker}`);
      expect(serializedAdminLogs).not.toContain(`noise-wa-${marker}`);

      // Capture /admin/audit screenshots at 1440 / 1280 / 390
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'audit-1440.png') });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(150);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'audit-1280.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(200);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'audit-390.png') });

      // Switch to Storefront Funnel Events tab and verify funnel telemetry still queryable separately
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.getByRole('button', { name: 'Storefront Funnel Events' }).click();
      await expect(page.getByTestId('admin-audit-table').first()).toContainText(
        `noise-funnel-${marker}`,
        { timeout: 10000 }
      );
    } finally {
      if (createdIds.length > 0) {
        await prisma.auditLog.deleteMany({ where: { id: { in: createdIds } } });
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });
});
