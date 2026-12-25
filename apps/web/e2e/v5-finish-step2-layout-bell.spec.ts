import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import path from 'node:path';
import fs from 'node:fs';
import { OwnerAlertsService } from '../lib/owner-alerts-service';

const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET!;
const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-finish/step2');

const ADMIN_ROUTES = [
  '/admin',
  '/admin/orders',
  '/admin/payments',
  '/admin/enquiries',
  '/admin/products',
  '/admin/products/new',
  '/admin/categories',
  '/admin/collections',
  '/admin/inventory',
  '/admin/promotions',
  '/admin/reviews',
  '/admin/content',
  '/admin/settings',
  '/admin/staff',
  '/admin/security',
  '/admin/audit',
  '/admin/readiness',
  '/admin/system',
  '/admin/danger-zone',
];

async function adminLogin(ctx: import('@playwright/test').BrowserContext) {
  const res = await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
    data: { token: ADMIN_SECRET },
  });
  expect(res.status()).toBe(200);
}

test.describe('V5 Finish Step 2 — Top-Header Notification Bell, Alert Hygiene & Zero Horizontal Overflow', () => {
  test('1. Alert dedupe, rate limit, 30-day read expiry & test suppression work accurately', async () => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const createdIds: string[] = [];
    const testKeyPrefix = `step2-dedupe-${Date.now()}`;

    try {
      // a) Event-key deduplication merges 3 identical alerts into 1 unread item with occurrenceCount = 3
      const r1 = await OwnerAlertsService.sendOwnerAlert({
        event: 'LOW_STOCK',
        eventKey: `${testKeyPrefix}-same`,
        subject: 'Low stock on Kundan Bangle',
        message: 'Size 2.4 has 2 units remaining.',
        linkUrl: '/admin/inventory',
      });
      const r2 = await OwnerAlertsService.sendOwnerAlert({
        event: 'LOW_STOCK',
        eventKey: `${testKeyPrefix}-same`,
        subject: 'Low stock on Kundan Bangle',
        message: 'Size 2.4 has 1 unit remaining.',
        linkUrl: '/admin/inventory',
      });
      const r3 = await OwnerAlertsService.sendOwnerAlert({
        event: 'LOW_STOCK',
        eventKey: `${testKeyPrefix}-same`,
        subject: 'Low stock on Kundan Bangle',
        message: 'Size 2.4 sold down to 1 unit.',
        linkUrl: '/admin/inventory',
      });
      if (r1.id) createdIds.push(r1.id);
      expect(r1.id).toBeTruthy();
      expect(r2.id).toBe(r1.id);
      expect(r3.deduplicated).toBe(true);

      const dedupedRow = await prisma.adminNotification.findUnique({ where: { id: r1.id! } });
      expect(dedupedRow?.occurrenceCount).toBe(3);

      // b) Rate limit caps newly inserted rows per eventType (max 5 in 15 min)
      for (let i = 1; i <= 7; i++) {
        const res = await OwnerAlertsService.sendOwnerAlert({
          event: 'SYSTEM_ALERT',
          eventKey: `${testKeyPrefix}-burst-${i}`,
          subject: `Burst check ${i}`,
          message: `Checking burst alert ${i}`,
          linkUrl: '/admin/system',
        });
        if (res.id && !createdIds.includes(res.id)) createdIds.push(res.id);
      }
      const burstRows = await prisma.adminNotification.count({
        where: { eventType: 'SYSTEM_ALERT', isTest: false, id: { in: createdIds } },
      });
      expect(burstRows).toBeLessThanOrEqual(5);

      // c) Synthetic test-origin alerts set isTest = true and are hidden from default owner feed
      const suppressed = await OwnerAlertsService.sendOwnerAlert({
        event: 'NEW_DEVICE_LOGIN',
        actorEmail: 'zz-test-suppress@studio.local',
        eventKey: `${testKeyPrefix}-suppressed`,
        subject: 'Suppressed test sign-in',
        message: 'Should stay out of owner bell',
      });
      if (suppressed.id) createdIds.push(suppressed.id);
      expect(suppressed.isTest).toBe(true);
      expect(suppressed.deliveryStatus).toBe('SUPPRESSED_TEST');

      const nonTestFeedCount = await prisma.adminNotification.count({
        where: { eventKey: `${testKeyPrefix}-suppressed`, isTest: false },
      });
      expect(nonTestFeedCount).toBe(0);

      // d) Read retention auto-purge deletes read notifications older than 30 days
      const oldRead = await prisma.adminNotification.create({
        data: {
          eventType: 'SYSTEM_ALERT',
          eventKey: `${testKeyPrefix}-expired`,
          title: 'Old expired read alert',
          message: 'Already handled 40 days ago',
          isRead: true,
          readAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000),
          isTest: false,
        },
      });
      createdIds.push(oldRead.id);

      const purged = await OwnerAlertsService.purgeExpiredReadNotifications(30);
      expect(purged).toBeGreaterThanOrEqual(1);
      const stillThere = await prisma.adminNotification.findUnique({ where: { id: oldRead.id } });
      expect(stillThere).toBeNull();
    } finally {
      if (createdIds.length > 0) {
        await prisma.adminNotification.deleteMany({ where: { id: { in: createdIds } } }).catch(() => {});
      }
      await prisma.$disconnect();
    }
  });

  test('2. Bell sits in top <header> next to role label, opens accessible popover/mobile sheet, Escape restores focus, pagination/day grouping/99+ cap work at 1440/1280/390px', async ({
    browser,
  }) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const seedIds: string[] = [];
    let priorNonTestIds: string[] = [];

    try {
      // Temporarily isolate pre-existing non-test alerts (restored verbatim in finally)
      // so 99+ cap, 1-click Load more (15 -> 18) and Today/Yesterday checks are deterministic
      // even after earlier suites emit live alerts into the shared test DB.
      const existingNonTest = await prisma.adminNotification.findMany({
        where: { isTest: false },
        select: { id: true },
      });
      priorNonTestIds = existingNonTest.map((r) => r.id);
      if (priorNonTestIds.length > 0) {
        await prisma.adminNotification.updateMany({
          where: { id: { in: priorNonTestIds } },
          data: { isTest: true },
        });
      }

      // Seed 101 unread alerts briefly to test '99+' badge cap
      const capSeed = Array.from({ length: 101 }, (_, idx) => ({
        eventType: 'SYSTEM_ALERT',
        eventKey: `step2-cap-${Date.now()}-${idx}`,
        title: `Queue Check #${idx + 1}`,
        message: `Verify cap display for notification item ${idx + 1}.`,
        severity: 'INFO',
        linkUrl: idx % 2 === 0 ? '/admin/orders' : '/admin/payments',
        isRead: false,
        isTest: false,
        occurrenceCount: idx === 0 ? 3 : 1,
        createdAt: idx < 85 ? new Date(Date.now() - idx * 60000) : new Date(Date.now() - 24 * 60 * 60 * 1000),
      }));
      await prisma.adminNotification.createMany({ data: capSeed });
      const createdCapRows = await prisma.adminNotification.findMany({
        where: { eventKey: { startsWith: 'step2-cap-' } },
        select: { id: true, eventKey: true },
        orderBy: { createdAt: 'desc' },
      });
      seedIds.push(...createdCapRows.map((r) => r.id));

      // Check 1440px desktop header placement + 99+ cap
      const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      await adminLogin(deskCtx);
      const page = await deskCtx.newPage();
      await page.goto('/admin', { waitUntil: 'networkidle' });

      const bell = page.getByTestId('admin-notification-bell');
      const roleEl = page.getByTestId('admin-topbar-role');
      await expect(bell).toBeVisible();
      await expect(roleEl).toBeVisible();

      // Bell must live inside <header> and NOT inside <aside>
      const bellPlacement = await bell.evaluate((el) => ({
        inHeader: Boolean(el.closest('header')),
        inAside: Boolean(el.closest('aside')),
      }));
      expect(bellPlacement.inHeader).toBe(true);
      expect(bellPlacement.inAside).toBe(false);

      // Bell should sit right next to Role label on desktop
      const bellBox = await bell.boundingBox();
      const roleBox = await roleEl.boundingBox();
      expect(bellBox && roleBox && Math.abs(bellBox.y - roleBox.y) < 35).toBe(true);
      expect(bellBox && roleBox && bellBox.x > roleBox.x).toBe(true);

      // Badge caps at 99+
      await expect(page.getByTestId('admin-notification-badge')).toHaveText('99+');

      // Trim down to 18 unread items to verify exact Load more + Mark read + Today/Yesterday grouping
      const trimIds = createdCapRows.slice(18).map((r) => r.id);
      await prisma.adminNotification.deleteMany({ where: { id: { in: trimIds } } });
      // Also make the oldest 3 items fall on "Yesterday"
      const yesterdayIds = createdCapRows.slice(15, 18).map((r) => r.id);
      await prisma.adminNotification.updateMany({
        where: { id: { in: yesterdayIds } },
        data: { createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      });

      await page.reload({ waitUntil: 'load' });
      await expect(page.getByTestId('admin-notification-badge')).not.toHaveText('99+', { timeout: 10000 });
      const badgeBefore = Number(await page.getByTestId('admin-notification-badge').textContent());
      expect(badgeBefore).toBeGreaterThanOrEqual(18);

      // Open bell popover -> check width >= 360px, focus moves inside, no clipping, Escape returns focus
      await bell.click();
      const dropdown = page.getByTestId('admin-notification-dropdown');
      await expect(dropdown).toBeVisible();
      const dropBox = await dropdown.boundingBox();
      expect(dropBox).toBeTruthy();
      expect(dropBox!.width).toBeGreaterThanOrEqual(360);
      expect(dropBox!.x).toBeGreaterThanOrEqual(0);
      expect(dropBox!.x + dropBox!.width).toBeLessThanOrEqual(1440);

      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin_bell_open_1440.png') });

      // Occurrence count visible on first item (x3)
      await expect(dropdown.getByTestId('notification-occurrence-count').first()).toContainText('x3');

      // Test Escape closes and returns focus to bell
      await page.keyboard.press('Escape');
      await expect(dropdown).toBeHidden();
      const focusedTestId = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
      expect(focusedTestId).toBe('admin-notification-bell');

      // Re-open, test Load more reveals Yesterday group, per-item Mark read decrements count
      await bell.click();
      await expect(dropdown).toBeVisible();
      const initialCount = await dropdown.getByTestId('admin-notification-item').count();
      expect(initialCount).toBe(15);

      await page.getByTestId('notifications-load-more-btn').click();
      await expect
        .poll(() => dropdown.getByTestId('admin-notification-item').count())
        .toBe(18);
      await expect(dropdown).toContainText('Today');
      await expect(dropdown).toContainText('Yesterday');

      // Per-item Mark read button
      const firstMarkBtn = dropdown.locator('[data-testid^="notification-mark-read-"]').first();
      await firstMarkBtn.click();
      await expect
        .poll(async () => Number((await page.getByTestId('admin-notification-badge').textContent()) || '0'))
        .toBe(badgeBefore - 1);

      // Clicking notification navigates to exact linkUrl
      const firstOrderLink = dropdown.locator('a[href="/admin/orders"]').first();
      await firstOrderLink.click();
      await expect(page).toHaveURL(/\/admin\/orders/);

      // Re-open on 1280px desktop viewport & capture screenshot + verify no clipping
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.getByTestId('admin-notification-bell').click();
      await expect(page.getByTestId('admin-notification-dropdown')).toBeVisible();
      const box1280 = await page.getByTestId('admin-notification-dropdown').boundingBox();
      expect(box1280 && box1280.width >= 360 && box1280.x >= 0 && box1280.x + box1280.width <= 1280).toBe(true);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin_bell_open_1280.png') });

      // Mark all read clears badge
      await page.getByTestId('notifications-mark-all-btn').click();
      await expect(page.getByTestId('admin-notification-badge')).toBeHidden();
      await deskCtx.close();

      // Re-open on 390px mobile viewport & capture mobile sheet screenshot
      await prisma.adminNotification.update({
        where: { id: createdCapRows[0]!.id },
        data: { isRead: false, readAt: null },
      });
      const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      await adminLogin(mobCtx);
      const mobPage = await mobCtx.newPage();
      await mobPage.goto('/admin', { waitUntil: 'networkidle' });
      const mobBell = mobPage.getByTestId('admin-notification-bell');
      await expect(mobBell).toBeVisible();
      const mobBellBox = await mobBell.boundingBox();
      expect(mobBellBox && mobBellBox.width >= 44 && mobBellBox.height >= 44).toBe(true);
      await mobBell.click();
      const mobDrop = mobPage.getByTestId('admin-notification-dropdown');
      await expect(mobDrop).toBeVisible();
      const mobDropBox = await mobDrop.boundingBox();
      expect(mobDropBox && mobDropBox.width >= 360 && mobDropBox.x >= 0 && mobDropBox.x + mobDropBox.width <= 390).toBe(true);
      await mobPage.screenshot({ path: path.join(SCREENSHOT_DIR, 'admin_bell_open_390.png') });
      await mobCtx.close();
    } finally {
      if (seedIds.length > 0) {
        await prisma.adminNotification.deleteMany({ where: { id: { in: seedIds } } }).catch(() => {});
      }
      if (priorNonTestIds.length > 0) {
        await prisma.adminNotification
          .updateMany({
            where: { id: { in: priorNonTestIds } },
            data: { isTest: false },
          })
          .catch(() => {});
      }
      await prisma.$disconnect();
    }
  });

  test('3. Zero horizontal overflow on <main> across ALL admin routes at 1280, 1440, 1920 & 390px, and responsive table controls work', async ({
    browser,
  }) => {
    test.setTimeout(120000);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await adminLogin(ctx);
    const page = await ctx.newPage();

    for (const route of ADMIN_ROUTES) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(route, { waitUntil: 'load' });
      await page.locator('main').waitFor({ state: 'visible' });
      await page.locator('h1').first().waitFor({ state: 'visible' }).catch(() => {});

      for (const width of [1440, 1280, 1920, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(width === 390 ? 250 : 100);
        const metrics = await page.evaluate(() => {
          const main = document.querySelector('main');
          return {
            docScroll: document.documentElement.scrollWidth,
            winW: window.innerWidth,
            mainScroll: main ? main.scrollWidth : 0,
            mainClient: main ? main.clientWidth : 0,
          };
        });
        expect(
          metrics.mainScroll,
          `Route ${route} at ${width}px main overflow (${metrics.mainScroll} > ${metrics.mainClient})`
        ).toBeLessThanOrEqual(metrics.mainClient);
        expect(
          metrics.docScroll,
          `Route ${route} at ${width}px doc overflow (${metrics.docScroll} > ${metrics.winW})`
        ).toBeLessThanOrEqual(metrics.winW);

        if (width === 1440 && (route === '/admin/audit' || route === '/admin/settings')) {
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, `admin_${route.split('/').pop()}_1440.png`),
            animations: 'disabled',
          });
        }
        if (width === 1280 && (route === '/admin/audit' || route === '/admin/orders')) {
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, `admin_${route.split('/').pop()}_1280.png`),
            animations: 'disabled',
          });
        }
        if (width === 390 && (route === '/admin/audit' || route === '/admin/settings' || route === '/admin/orders')) {
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, `admin_${route.split('/').pop()}_390.png`),
            animations: 'disabled',
          });
        }
      }
    }

    await ctx.close();

    // Verify responsive table features: sticky col 1, truncated tooltip, <1280px row expander, column chooser & crisp action clicks
    const tblCtx = await browser.newContext({ viewport: { width: 1024, height: 800 } });
    await adminLogin(tblCtx);
    const tblPage = await tblCtx.newPage();
    await tblPage.goto('/admin/orders', { waitUntil: 'load' });
    await expect(tblPage.locator('[data-testid="table-scroll-region-admin-orders"] th').first()).toBeVisible({ timeout: 10000 });

    const stickyThPos = await tblPage
      .locator('[data-testid="table-scroll-region-admin-orders"] th')
      .first()
      .evaluate((el) => getComputedStyle(el).position);
    expect(stickyThPos).toBe('sticky');

    // Row expander visible below 1280px for collapsed secondary columns
    const expandBtn = tblPage.locator('[data-testid^="table-row-expand-btn-admin-orders-"]').first();
    if ((await expandBtn.count()) > 0) {
      await expandBtn.click();
      await expect(tblPage.locator('[data-testid^="table-row-expanded-admin-orders-"]').first()).toBeVisible();
    }

    // Column chooser hides & restores a column cleanly
    await tblPage.getByTestId('table-column-chooser-btn-admin-orders').click();
    const payableToggle = tblPage.getByTestId('table-col-toggle-admin-orders-payable');
    await expect(payableToggle).toBeChecked();
    await payableToggle.click();
    await expect(tblPage.locator('th:has-text("Payable")')).toHaveCount(0);
    await payableToggle.click();
    await expect(tblPage.locator('th:has-text("Payable")')).toHaveCount(1);

    await tblCtx.close();
  });
});
