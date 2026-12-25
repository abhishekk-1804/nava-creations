import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import { hashPassword } from '../lib/customer-auth';
import { cleanupTestOrders } from './helpers/cleanup';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadEnvTest, verifyTestDatabaseSafeguards } = require(path.resolve(__dirname, '../../../scripts/test-db-guard'));
verifyTestDatabaseSafeguards();
Object.assign(process.env, loadEnvTest());

const prisma = new PrismaClient();
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const ADMIN_EMAIL = 'admin@nava-creations.internal';
const ADMIN_PASS = 'Admin@Nava2026!';
const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || '';
const SHOT_DIR = path.resolve(process.cwd(), '../../docs/screenshots/v5-owner-alerts');

async function saveShotSafely(page: Page, destPath: string) {
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}.png`;
  await page.screenshot({ path: tmpPath, fullPage: false });
  await fs.promises.unlink(destPath).catch(() => {});
  await fs.promises.rename(tmpPath, destPath);
}

async function getAdminCookie(request: import('@playwright/test').APIRequestContext): Promise<string> {
  const res = await request.post(`${BASE}/api/admin/auth`, {
    data: { secretKey: ADMIN_SECRET },
  });
  expect(res.status()).toBe(200);
  const m = /nava_admin_session=([^;]+)/.exec(res.headers()['set-cookie'] || '');
  expect(m?.[1]).toBeTruthy();
  return m![1] as string;
}

test.describe('V5 Part C: Zero-PII Telegram Owner Alerts, Delivery Health & Test-Alert Controls', () => {
  const createdOrderNumbers: string[] = [];
  const tempUserIds: string[] = [];
  const stockToRestore: Array<{ variantId: string; availableQty: number }> = [];
  const createdNotifEventKeys: string[] = [];

  test.afterAll(async () => {
    if (createdNotifEventKeys.length > 0) {
      await prisma.adminNotification
        .deleteMany({ where: { eventKey: { in: createdNotifEventKeys } } })
        .catch(() => {});
    }
    if (createdOrderNumbers.length > 0) {
      await prisma.notificationDelivery
        .deleteMany({ where: { orderNumber: { in: createdOrderNumbers } } })
        .catch(() => {});
      await cleanupTestOrders(createdOrderNumbers);
    }
    await prisma.notificationDelivery
      .deleteMany({ where: { eventType: 'TEST_ALERT', recipientType: 'OWNER' } })
      .catch(() => {});
    for (const s of stockToRestore) {
      await prisma.inventoryItem
        .update({ where: { variantId: s.variantId }, data: { availableQty: s.availableQty } })
        .catch(() => {});
    }
    if (tempUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: tempUserIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  test('1. Zero-PII owner alert captures on New Order, UTR Submitted & Cancellation Request + safe deep-link login redirect', async ({
    browser,
  }) => {
    const suffix = `${Date.now()}`;
    const customerName = `SecretPatronName${suffix.slice(-4)}`;
    const customerPhone = `9845${suffix.slice(-6)}`;
    const streetAddress = `404 Private Penthouse ${suffix.slice(-4)}`;
    const rawUtr = `776655${suffix.slice(-6)}`;

    const inv24 = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
    if (inv24) stockToRestore.push({ variantId: 'var-1-24', availableQty: inv24.availableQty });

    const guestCtx = await browser.newContext();
    try {
      // Place UPI order (triggers NEW_ORDER owner alert)
      const createRes = await guestCtx.request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ variantId: 'var-1-24', quantity: 1 }],
          customer: { name: customerName, phone: customerPhone, email: `owner.alert.${suffix}@example.in` },
          shippingAddress: {
            name: customerName,
            phone: customerPhone,
            email: `owner.alert.${suffix}@example.in`,
            addressLine1: streetAddress,
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560025',
          },
          paymentMethod: 'UPI_MERCHANT_QR',
        },
      });
      expect(createRes.status()).toBe(201);
      const orderNum = (await createRes.json()).order.orderNumber as string;
      const setCookie = createRes.headers()['set-cookie'] || '';
      const apiCookie = setCookie.match(new RegExp(`nava_order_${orderNum}=([^;]+)`))?.[1] || '';
      expect(apiCookie).toBeTruthy();
      createdOrderNumbers.push(orderNum);
      createdNotifEventKeys.push(`order-created:${orderNum}`);

      // Submit UTR (triggers Urgent UTR_SUBMITTED owner alert)
      const utrRes = await guestCtx.request.post(`${BASE}/api/orders/${orderNum}/submit-utr`, {
        headers: { Cookie: `nava_order_${orderNum}=${apiCookie}` },
        data: { claimedUtr: rawUtr },
      });
      expect(utrRes.ok()).toBe(true);
      const dbOrder = await prisma.order.findUnique({ where: { orderNumber: orderNum }, include: { payments: true } });
      const payId = dbOrder?.payments[0]?.id || 'pay';
      const utrEventKey = `OWNER:UTR_SUBMITTED:${dbOrder!.id}:${payId}:${rawUtr.slice(-4)}`;
      createdNotifEventKeys.push(utrEventKey);

      // Submit post-UTR cancellation request (triggers Urgent CANCELLATION_REQUESTED owner alert)
      const cancelReqRes = await guestCtx.request.post(`${BASE}/api/orders/${orderNum}/cancel-request`, {
        headers: { Cookie: `nava_order_${orderNum}=${apiCookie}` },
        data: { reason: `Call me at ${customerPhone} my name is ${customerName}` },
      });
      expect(cancelReqRes.ok()).toBe(true);
      createdNotifEventKeys.push(`cancel-request-${orderNum}`);

      // Verify owner alert deliveries in notification_deliveries are TEST_CAPTURED and strictly ZERO-PII
      const ownerDeliveries = await prisma.notificationDelivery.findMany({
        where: { orderNumber: orderNum, recipientType: 'OWNER' },
      });
      expect(ownerDeliveries.length).toBeGreaterThanOrEqual(2);
      const tgDeliveries = ownerDeliveries.filter((d) => d.channel === 'TELEGRAM');
      expect(tgDeliveries.length).toBeGreaterThanOrEqual(1);

      for (const row of ownerDeliveries) {
        expect(row.status).toBe('TEST_CAPTURED');
        expect(row.status).not.toBe('SENT');
        const preview = row.payloadPreview || '';
        expect(preview).not.toContain(customerName);
        expect(preview).not.toContain(customerPhone);
        expect(preview).not.toContain(streetAddress);
        expect(preview).not.toContain(rawUtr);
        expect(preview.toLowerCase()).not.toContain('wa.me');
        expect(preview).not.toContain('token=');
      }

      // Verify admin bell rows contain safe /admin/* deep links and ZERO PII
      const bellRows = await prisma.adminNotification.findMany({
        where: { eventKey: { in: [utrEventKey, `cancel-request-${orderNum}`] } },
      });
      expect(bellRows.length).toBeGreaterThanOrEqual(1);
      for (const b of bellRows) {
        expect(b.linkUrl || '').toMatch(/^\/admin\/(payments|orders)/);
        expect(b.message).not.toContain(customerName);
        expect(b.message).not.toContain(customerPhone);
        expect(b.message).not.toContain(rawUtr);
        expect(b.message.toLowerCase()).not.toContain('wa.me');
      }
    } finally {
      await guestCtx.close();
    }

    // Verify deep link redirect through /admin/login lands safely on /admin/payments
    const redirectCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      const page = await redirectCtx.newPage();
      await page.goto(`${BASE}/admin/payments`, { waitUntil: 'domcontentloaded' });
      await expect(page).toHaveURL(/\/admin\/login\?redirect=%2Fadmin%2Fpayments/);
      await page.fill('input[type="email"]', ADMIN_EMAIL);
      await page.fill('input[type="password"]', ADMIN_PASS);
      await page.click('button:has-text("Authenticate Studio Session")');
      await expect(page).toHaveURL(/\/admin\/payments$/, { timeout: 15000 });
    } finally {
      await redirectCtx.close();
    }
  });

  test('2. Dashboard Delivery Health card (1440/390 overflow-free), Settings Telegram chip & Send Test Alert RBAC (403 CATALOG_EDITOR)', async ({
    browser,
    request,
  }) => {
    const hex = crypto.randomBytes(2).toString('hex');
    const editorEmail = `zz-test-tg-editor-${hex}@nava-creations.internal`;
    const editorPass = 'EditorTg@2026!';
    const editorUser = await prisma.user.create({
      data: {
        email: editorEmail,
        name: `zz-test-TgEditor-${hex}`,
        role: 'CATALOG_EDITOR',
        passwordHash: await hashPassword(editorPass),
      },
    });
    tempUserIds.push(editorUser.id);

    const adminCookie = await getAdminCookie(request);

    // A) Desktop 1440px: /admin Delivery Health card + /admin/settings?tab=alerts Telegram chip + Test Alert buttons
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      await desktopCtx.addCookies([{ name: 'nava_admin_session', value: adminCookie, url: BASE }]);
      const page = await desktopCtx.newPage();
      await page.goto(`${BASE}/admin`, { waitUntil: 'load' });
      const main = page.getByRole('main');
      const healthCard = main.getByTestId('dashboard-delivery-health-card');
      await expect(healthCard).toBeVisible();
      await expect(healthCard).toContainText('Message & Email Health');
      await expect(healthCard).toContainText(/message(s)? sent today/);
      await expect(healthCard).toContainText('Telegram Alerts:');
      const overflow1440 = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow1440).toBeLessThanOrEqual(1);
      await healthCard.scrollIntoViewIfNeeded();
      await saveShotSafely(page, path.join(SHOT_DIR, 'admin-dashboard-delivery-health-1440px.png'));

      await page.goto(`${BASE}/admin/settings?tab=alerts`, { waitUntil: 'load' });
      const tgChip = main.getByTestId('channel-status-telegram');
      await expect(tgChip).toBeVisible();
      await expect(tgChip).toContainText('Owner Telegram Push');
      await expect(tgChip).toContainText('Not Configured');
      await expect(main.getByTestId('send-test-email-alert-btn')).toBeVisible();
      await expect(main.getByTestId('send-test-telegram-alert-btn')).toBeVisible();

      // Click Send Test Telegram Alert -> honest capture mode feedback
      await main.getByTestId('send-test-telegram-alert-btn').click();
      await expect(main.getByTestId('test-alert-feedback')).toContainText(
        'Captured safely in isolated test mode'
      );

      // Click Send Test Email Alert -> honest capture mode feedback
      await main.getByTestId('send-test-email-alert-btn').click();
      await expect(main.getByTestId('test-alert-feedback')).toContainText(
        'Captured safely in isolated test mode'
      );
      await saveShotSafely(page, path.join(SHOT_DIR, 'admin-settings-telegram-alerts-1440px.png'));
    } finally {
      await desktopCtx.close();
    }

    // B) Mobile 390px: zero horizontal overflow on Delivery Health card
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      await mobileCtx.addCookies([{ name: 'nava_admin_session', value: adminCookie, url: BASE }]);
      const page = await mobileCtx.newPage();
      await page.goto(`${BASE}/admin`, { waitUntil: 'load' });
      const mobileHealthCard = page.getByRole('main').getByTestId('dashboard-delivery-health-card');
      await expect(mobileHealthCard).toBeVisible();
      const overflow390 = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow390).toBeLessThanOrEqual(1);
      await mobileHealthCard.scrollIntoViewIfNeeded();
      await saveShotSafely(page, path.join(SHOT_DIR, 'admin-dashboard-delivery-health-390px.png'));
    } finally {
      await mobileCtx.close();
    }

    // C) RBAC: CATALOG_EDITOR cannot view Delivery Health card & gets 403 on POST /api/admin/settings/test-alert
    const editorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      const editorAuth = await editorCtx.request.post(`${BASE}/api/admin/auth`, {
        data: { email: editorEmail, password: editorPass },
      });
      expect(editorAuth.status()).toBe(200);
      const editorCookie = (editorAuth.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1] || '';

      const forbiddenTg = await editorCtx.request.post(`${BASE}/api/admin/settings/test-alert`, {
        headers: { Cookie: `nava_admin_session=${editorCookie}` },
        data: { channel: 'TELEGRAM' },
      });
      expect(forbiddenTg.status()).toBe(403);

      const forbiddenEmail = await editorCtx.request.post(`${BASE}/api/admin/settings/test-alert`, {
        headers: { Cookie: `nava_admin_session=${editorCookie}` },
        data: { channel: 'EMAIL' },
      });
      expect(forbiddenEmail.status()).toBe(403);

      await editorCtx.addCookies([{ name: 'nava_admin_session', value: editorCookie, url: BASE }]);
      const editorPage = await editorCtx.newPage();
      await editorPage.goto(`${BASE}/admin`, { waitUntil: 'load' });
      await expect(editorPage.getByTestId('dashboard-delivery-health-card')).toHaveCount(0);
    } finally {
      await editorCtx.close();
    }
  });
});
