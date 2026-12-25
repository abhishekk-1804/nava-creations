import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from '../lib/customer-auth';
import { cleanupTestOrders } from './helpers/cleanup';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadEnvTest, verifyTestDatabaseSafeguards } = require(path.resolve(__dirname, '../../../scripts/test-db-guard'));
verifyTestDatabaseSafeguards();
const env = loadEnvTest();
Object.assign(process.env, env);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('@nava/db');

const BASE = 'http://127.0.0.1:3000';
const ADMIN_EMAIL = 'admin@nava-creations.internal';
const ADMIN_PASS = 'Admin@Nava2026!';
const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || '';
const SHOT_DIR = path.resolve(process.cwd(), '../../docs/screenshots/v5-payment-notifications');

async function saveShotSafely(page: Page, destPath: string) {
  await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}.png`;
  await page.screenshot({ path: tmpPath, fullPage: false });
  await fs.promises.unlink(destPath).catch(() => {});
  await fs.promises.rename(tmpPath, destPath);
}

async function loginAdmin(page: Page, email = ADMIN_EMAIL, password = ADMIN_PASS) {
  await page.goto(`${BASE}/admin/login`, { waitUntil: 'domcontentloaded' });
  await page.fill('input[type="email"]', email);
  await page.fill('input[type="password"]', password);
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

function makeOrderPayload(
  suffix: string,
  paymentMethod: 'UPI_MERCHANT_QR' | 'COD' = 'UPI_MERCHANT_QR',
  email?: string
) {
  const numSuffix = suffix.replace(/\D/g, '').slice(-6).padStart(6, '0');
  const phone = `+919845${numSuffix}`;
  return {
    items: [{ variantId: 'var-1-24', quantity: 1 }],
    customer: {
      name: `Test Patron ${suffix}`,
      phone,
      email: email || `notif.patron.${suffix}@example.in`,
    },
    shippingAddress: {
      name: `Test Patron ${suffix}`,
      phone,
      email: email || `notif.patron.${suffix}@example.in`,
      addressLine1: `88 Residency Atelier Lane ${suffix}`,
      addressLine2: 'Ashok Nagar',
      city: 'Bengaluru',
      stateCode: '29',
      stateName: 'Karnataka',
      postalCode: '560025',
    },
    paymentMethod,
  };
}

async function attachGuestOrderCookies(
  context: BrowserContext,
  orderNumber: string,
  setCookieHeader: string
) {
  const apiCookie = setCookieHeader.match(new RegExp(`nava_order_${orderNumber}=([^;]+)`))?.[1];
  const viewCookie = setCookieHeader.match(new RegExp(`nava_order_view_${orderNumber}=([^;]+)`))?.[1];
  const intentCookie = setCookieHeader.match(new RegExp(`nava_intent_${orderNumber}=([^;]+)`))?.[1];
  const cookiesToAdd: any[] = [];
  if (apiCookie) {
    cookiesToAdd.push({
      name: `nava_order_${orderNumber}`,
      value: apiCookie,
      domain: '127.0.0.1',
      path: `/api/orders/${orderNumber}`,
    });
  }
  if (viewCookie) {
    cookiesToAdd.push({
      name: `nava_order_view_${orderNumber}`,
      value: viewCookie,
      domain: '127.0.0.1',
      path: `/orders/${orderNumber}`,
    });
  }
  if (intentCookie) {
    cookiesToAdd.push({
      name: `nava_intent_${orderNumber}`,
      value: intentCookie,
      domain: '127.0.0.1',
      path: '/api/payments/create-intent',
    });
  }
  if (cookiesToAdd.length > 0) {
    await context.addCookies(cookiesToAdd);
  }
  return { apiCookie: apiCookie || '', viewCookie: viewCookie || '' };
}

test.describe('NAVA V5 — Mobile UPI App Redirects & Transactional Multi-Channel Notifications', () => {
  test.describe.configure({ mode: 'serial' });
  const createdOrders: string[] = [];
  const tempUserIds: string[] = [];

  test.beforeAll(() => {
    if (!fs.existsSync(SHOT_DIR)) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
    }
  });

  test.afterAll(async () => {
    if (createdOrders.length > 0) {
      await prisma.notificationDelivery
        .deleteMany({ where: { orderNumber: { in: createdOrders } } })
        .catch(() => {});
      await cleanupTestOrders(createdOrders);
    }
    if (tempUserIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: tempUserIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  test('1. Mobile UPI app deep links, desktop hiding, honest 3-step UX, right-column shipping card & 390/1440 screenshots', async ({
    browser,
  }) => {
    const suffix = `${Date.now().toString().slice(-6)}11`;
    const guestCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    try {
      const createRes = await guestCtx.request.post(`${BASE}/api/orders`, {
        data: makeOrderPayload(suffix, 'UPI_MERCHANT_QR'),
      });
      expect(createRes.status()).toBe(201);
      const createJson = await createRes.json();
      const orderNumber = createJson.order.orderNumber as string;
      const guestToken = createJson.order.guestAccessToken as string | undefined;
      createdOrders.push(orderNumber);
      await attachGuestOrderCookies(guestCtx, orderNumber, createRes.headers()['set-cookie'] || '');

      // Verify initial ORDER_CREATED_UPI_PENDING customer deliveries persisted honestly (never fake SENT when unconfigured; email uses safe isolated capture)
      await expect
        .poll(
          async () => {
            const rows = await prisma.notificationDelivery.findMany({
              where: {
                orderNumber,
                eventType: 'ORDER_CREATED_UPI_PENDING',
                recipientType: 'CUSTOMER',
              },
            });
            return rows.length === 3 && rows.every((r: any) => !['PENDING', 'PROCESSING_CLAIM'].includes(r.status));
          },
          { timeout: 10000 }
        )
        .toBe(true);
      const pendingLogs = await prisma.notificationDelivery.findMany({
        where: {
          orderNumber,
          eventType: 'ORDER_CREATED_UPI_PENDING',
          recipientType: 'CUSTOMER',
        },
      });
      expect(pendingLogs.length).toBe(3); // EMAIL, WHATSAPP, SMS
      for (const row of pendingLogs) {
        expect(row.status).not.toBe('SENT');
        expect(row.status).toBe('TEST_CAPTURED');
        expect((row.payloadPreview || '').toLowerCase()).not.toContain('order confirmed');
        if (guestToken) {
          expect(row.payloadPreview || '').not.toContain(guestToken);
        }
        expect(row.payloadPreview || '').not.toContain('token=');
      }

      // Check SMS preview length strictly <= 160 chars
      const smsLog = pendingLogs.find((r: any) => r.channel === 'SMS');
      expect((smsLog?.payloadPreview || '').length).toBeLessThanOrEqual(160);

      // Mobile 390x844 view
      const page = await guestCtx.newPage();
      await page.goto(`${BASE}/orders/${orderNumber}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('open-upi-app-btn')).toBeVisible();
      await expect(page.getByTestId('mobile-open-upi-apps')).toBeVisible();
      await expect(page.getByTestId('upi-manual-fallback-copy')).toBeVisible();
      await expect(page.getByTestId('honest-payment-instructions')).toContainText('1. Pay');
      await expect(page.getByTestId('honest-payment-instructions')).toContainText('2. Copy the 12-digit UTR');
      await expect(page.getByTestId('honest-payment-instructions')).toContainText('3. Enter it below');
      await expect(page.getByText('GPay: UPI Transaction ID')).toBeVisible();

      const gpayHref = await page.getByTestId('gpay-deep-link').getAttribute('href');
      const phonepeHref = await page.getByTestId('phonepe-deep-link').getAttribute('href');
      const paytmHref = await page.getByTestId('paytm-deep-link').getAttribute('href');
      const bhimHref = await page.getByTestId('bhim-deep-link').getAttribute('href');

      expect(gpayHref).toMatch(/^tez:\/\/upi\/pay\?/);
      expect(phonepeHref).toMatch(/^phonepe:\/\/pay\?/);
      expect(paytmHref).toMatch(/^paytmmp:\/\/pay\?/);
      expect(bhimHref).toMatch(/^upi:\/\/pay\?/);
      for (const href of [gpayHref, phonepeHref, paytmHref, bhimHref]) {
        expect(href).toContain(`tn=${orderNumber}`);
        expect(href).not.toContain(`NAVA-${orderNumber}`);
        expect(href).not.toContain('+');
        expect(href).toContain('%20');
      }

      const mobileOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(mobileOverflow).toBe(false);
      await saveShotSafely(page, path.join(SHOT_DIR, 'order-upi-mobile-390px.png'));

      // Desktop 1440x900 view: hide mobile launcher buttons + mobile fallback line, Shipping Destination in right column below Order Breakdown
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(page.getByTestId('open-upi-app-btn')).toBeHidden();
      await expect(page.getByTestId('mobile-open-upi-apps')).toBeHidden();
      await expect(page.getByTestId('upi-manual-fallback-copy')).toBeHidden();

      const shippingCard = page.getByTestId('shipping-destination-card');
      await expect(shippingCard).toBeVisible();
      const desktopBox = await shippingCard.boundingBox();
      expect(desktopBox?.x || 0).toBeGreaterThan(700); // Resides in right-hand column lg:col-span-5
      const desktopOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(desktopOverflow).toBe(false);
      await saveShotSafely(page, path.join(SHOT_DIR, 'order-upi-desktop-1440px.png'));

      // Also verify /track?order= prefill
      await page.goto(`${BASE}/track?order=${orderNumber}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('track-order-number-input')).toHaveValue(orderNumber);
    } finally {
      await guestCtx.close();
    }
  });

  test('2. Full order lifecycle notifications, masked UTR, idempotency, COD & cancellation triggers', async ({
    browser,
    request,
  }) => {
    const suffix = `${Date.now().toString().slice(-6)}22`;
    const adminRes = await request.post(`${BASE}/api/admin/auth`, {
      data: { secretKey: ADMIN_SECRET },
    });
    expect(adminRes.ok()).toBe(true);
    const adminCookie = (adminRes.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1] || '';

    const guestCtx = await browser.newContext();
    try {
      const createRes = await guestCtx.request.post(`${BASE}/api/orders`, {
        data: makeOrderPayload(suffix, 'UPI_MERCHANT_QR'),
      });
      expect(createRes.status()).toBe(201);
      const createJson = await createRes.json();
      const order = createJson.order;
      const orderNumber = order.orderNumber as string;
      const guestToken = order.guestAccessToken as string | undefined;
      createdOrders.push(orderNumber);
      const { apiCookie } = await attachGuestOrderCookies(
        guestCtx,
        orderNumber,
        createRes.headers()['set-cookie'] || ''
      );

      // Submit UTR (552233446677 -> masked ••••••••6677)
      const rawUtr = `552233${suffix.slice(-6).padStart(6, '7')}`;
      const last4 = rawUtr.slice(-4);
      const utrRes = await guestCtx.request.post(`${BASE}/api/orders/${orderNumber}/submit-utr`, {
        headers: { Cookie: `nava_order_${orderNumber}=${apiCookie}` },
        data: { claimedUtr: rawUtr },
      });
      expect(utrRes.ok()).toBe(true);

      await expect
        .poll(
          async () => {
            const rows = await prisma.notificationDelivery.findMany({
              where: { orderNumber, eventType: 'PAYMENT_UTR_SUBMITTED' },
            });
            return rows.length === 3 && rows.every((r: any) => !['PENDING', 'PROCESSING_CLAIM'].includes(r.status));
          },
          { timeout: 10000 }
        )
        .toBe(true);
      const utrLogs = await prisma.notificationDelivery.findMany({
        where: { orderNumber, eventType: 'PAYMENT_UTR_SUBMITTED' },
      });
      expect(utrLogs.length).toBe(3);
      for (const row of utrLogs) {
        expect(row.payloadPreview || '').not.toContain(rawUtr);
        if (row.channel === 'EMAIL' || row.channel === 'WHATSAPP') {
          expect(row.payloadPreview || '').toContain(`••••${last4}`);
        }
        if (guestToken) expect(row.payloadPreview || '').not.toContain(guestToken);
      }

      // Admin verify payment -> PAYMENT_VERIFIED_CONFIRMED
      const verifyRes = await request.post(`${BASE}/api/admin/orders/${order.id}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { verifiedTransactionId: rawUtr, amountPaise: order.totalPaise },
      });
      expect(verifyRes.ok()).toBe(true);

      const verifiedLogs = await prisma.notificationDelivery.findMany({
        where: { orderNumber, eventType: 'PAYMENT_VERIFIED_CONFIRMED' },
      });
      expect(verifiedLogs.length).toBe(3);

      // Advance to PROCESSING then Dispatch -> ORDER_DISPATCHED (with courier AWB)
      const processingRes = await request.patch(`${BASE}/api/admin/orders/${order.id}`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { status: 'PROCESSING' },
      });
      expect(processingRes.ok()).toBe(true);

      const awb = `BD${suffix.slice(-8)}`;
      const dispatchRes = await request.patch(`${BASE}/api/admin/orders/${order.id}`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { status: 'SHIPPED', courierAwb: awb },
      });
      expect(dispatchRes.ok()).toBe(true);

      await expect
        .poll(
          async () => {
            const rows = await prisma.notificationDelivery.findMany({
              where: { orderNumber, eventType: 'ORDER_DISPATCHED' },
            });
            return rows.length === 3 && rows.every((r: any) => !['PENDING', 'PROCESSING_CLAIM'].includes(r.status));
          },
          { timeout: 10000 }
        )
        .toBe(true);
      const dispatchLogs = await prisma.notificationDelivery.findMany({
        where: { orderNumber, eventType: 'ORDER_DISPATCHED' },
      });
      expect(dispatchLogs.length).toBe(3);
      expect(dispatchLogs.some((r: any) => (r.payloadPreview || '').includes(awb))).toBe(true);

      // Out for Delivery (idempotent for ORDER_DISPATCHED) -> Delivered -> ORDER_DELIVERED
      const outForDeliveryRes = await request.patch(`${BASE}/api/admin/orders/${order.id}`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { status: 'OUT_FOR_DELIVERY' },
      });
      expect(outForDeliveryRes.ok()).toBe(true);
      const dispatchLogsAfterOfd = await prisma.notificationDelivery.findMany({
        where: { orderNumber, eventType: 'ORDER_DISPATCHED' },
      });
      expect(dispatchLogsAfterOfd.length).toBe(3); // Idempotent: never duplicates on OUT_FOR_DELIVERY

      const deliveredRes = await request.patch(`${BASE}/api/admin/orders/${order.id}`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { status: 'DELIVERED' },
      });
      expect(deliveredRes.ok()).toBe(true);
      const deliveredLogs = await prisma.notificationDelivery.findMany({
        where: { orderNumber, eventType: 'ORDER_DELIVERED' },
      });
      expect(deliveredLogs.length).toBe(3);

      // Secondary order: post-UTR cancellation request + payment rejection triggers
      const suffix2 = `${Date.now().toString().slice(-6)}33`;
      const create2 = await guestCtx.request.post(`${BASE}/api/orders`, {
        data: makeOrderPayload(suffix2, 'UPI_MERCHANT_QR'),
      });
      expect(create2.status()).toBe(201);
      const order2 = (await create2.json()).order;
      createdOrders.push(order2.orderNumber);
      const { apiCookie: apiCookie2 } = await attachGuestOrderCookies(
        guestCtx,
        order2.orderNumber,
        create2.headers()['set-cookie'] || ''
      );

      const rawUtr2 = `882233${suffix2.slice(-6).padStart(6, '8')}`;
      const utr2Res = await guestCtx.request.post(
        `${BASE}/api/orders/${order2.orderNumber}/submit-utr`,
        {
          headers: { Cookie: `nava_order_${order2.orderNumber}=${apiCookie2}` },
          data: { claimedUtr: rawUtr2 },
        }
      );
      expect(utr2Res.ok()).toBe(true);

      const cancelReqRes = await guestCtx.request.post(
        `${BASE}/api/orders/${order2.orderNumber}/cancel-request`,
        {
          headers: { Cookie: `nava_order_${order2.orderNumber}=${apiCookie2}` },
          data: { reason: 'Entered wrong size by mistake' },
        }
      );
      expect(cancelReqRes.ok()).toBe(true);
      await expect
        .poll(
          async () => {
            const rows = await prisma.notificationDelivery.findMany({
              where: {
                orderNumber: order2.orderNumber,
                eventType: 'CANCELLATION_REQUESTED',
                recipientType: 'CUSTOMER',
              },
            });
            return rows.length === 3 && rows.every((r: any) => !['PENDING', 'PROCESSING_CLAIM'].includes(r.status));
          },
          { timeout: 10000 }
        )
        .toBe(true);
      const cancelReqLogs = await prisma.notificationDelivery.findMany({
        where: {
          orderNumber: order2.orderNumber,
          eventType: 'CANCELLATION_REQUESTED',
          recipientType: 'CUSTOMER',
        },
      });
      expect(cancelReqLogs.length).toBe(3);
      expect(cancelReqLogs.some((r: any) => (r.payloadPreview || '').includes('refund'))).toBe(true);

      const rejectRes = await request.post(`${BASE}/api/admin/orders/${order2.id}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { action: 'REJECT', reason: 'Bank credit not matched' },
      });
      expect(rejectRes.ok()).toBe(true);
      const rejectedLogs = await prisma.notificationDelivery.findMany({
        where: { orderNumber: order2.orderNumber, eventType: 'PAYMENT_REJECTED' },
      });
      expect(rejectedLogs.length).toBe(3);
    } finally {
      await guestCtx.close();
    }
  });

  test('3. Admin Order Notifications card, rate-limited resend, wa.me quick-send, payment queue WA, Settings chips & RBAC 403', async ({
    browser,
    request,
  }) => {
    const suffix = `${Date.now().toString().slice(-6)}44`;
    const hex = crypto.randomBytes(2).toString('hex');
    const editorEmail = `zz-test-notif-editor-${hex}@nava-creations.internal`;
    const editorPass = 'EditorNotif@2026!';
    const editorUser = await prisma.user.create({
      data: {
        email: editorEmail,
        name: `zz-test-NotifEditor-${hex}`,
        role: 'CATALOG_EDITOR',
        passwordHash: await hashPassword(editorPass),
      },
    });
    tempUserIds.push(editorUser.id);

    const guestCtx = await browser.newContext();
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });

    try {
      // Create order + submit UTR so it sits in Payment Queue AND Order Detail
      const createRes = await guestCtx.request.post(`${BASE}/api/orders`, {
        data: makeOrderPayload(suffix, 'UPI_MERCHANT_QR'),
      });
      expect(createRes.status()).toBe(201);
      const order = (await createRes.json()).order;
      createdOrders.push(order.orderNumber);
      const { apiCookie } = await attachGuestOrderCookies(
        guestCtx,
        order.orderNumber,
        createRes.headers()['set-cookie'] || ''
      );
      const utr3Res = await guestCtx.request.post(`${BASE}/api/orders/${order.orderNumber}/submit-utr`, {
        headers: { Cookie: `nava_order_${order.orderNumber}=${apiCookie}` },
        data: { claimedUtr: `991122${suffix.slice(-6).padStart(6, '9')}` },
      });
      expect(utr3Res.ok()).toBe(true);

      const adminPage = await adminCtx.newPage();
      await loginAdmin(adminPage);

      // 1. Admin Order Detail -> Customer Notifications Card
      await adminPage.goto(`${BASE}/admin/orders/${order.id}`, { waitUntil: 'load' });
      const main = adminPage.getByRole('main');
      const card = main.getByTestId('admin-order-notifications-card');
      await expect(card).toBeVisible();
      await expect(card).toContainText('Captured (Test)');
      await expect(card.getByTestId('wa-quick-send-payment_reminder')).toHaveAttribute(
        'href',
        /https:\/\/wa\.me\/919845/
      );
      await expect(card.getByTestId('wa-quick-send-confirmation')).toHaveAttribute(
        'href',
        /track%3Forder%3D/
      );

      // Click Resend Email -> honest isolated test capture feedback (never sends live email in tests)
      await card.getByTestId('resend-order-email-btn').click();
      await expect(card.getByTestId('notification-resend-feedback')).toContainText(
        'Captured safely in isolated test mode'
      );
      await saveShotSafely(adminPage, path.join(SHOT_DIR, 'admin-order-notifications-1440px.png'));

      // 2. Payment Queue has 1-tap WhatsApp quick-send link
      await adminPage.goto(`${BASE}/admin/payments`, { waitUntil: 'load' });
      await expect(
        main.getByTestId(`payment-queue-wa-${order.orderNumber}`)
      ).toHaveAttribute(
        'href',
        /https:\/\/wa\.me\/919845/
      );

      // 3. Settings -> WhatsApp & Alerts tab shows honest Channel Status chips
      await adminPage.goto(`${BASE}/admin/settings?tab=alerts`, { waitUntil: 'load' });
      const statusCard = main.getByTestId('messaging-channel-status-card');
      await expect(statusCard).toBeVisible();
      await expect(main.getByTestId('channel-status-email')).toContainText('Not Configured');
      await expect(main.getByTestId('channel-status-whatsapp')).toContainText('Manual Quick-Send Active');
      await expect(main.getByTestId('channel-status-sms')).toContainText('Not Configured');
      await saveShotSafely(adminPage, path.join(SHOT_DIR, 'admin-settings-alerts-1440px.png'));

      // 4. RBAC check: CATALOG_EDITOR gets 403 on resend-notification
      const editorAuth = await request.post(`${BASE}/api/admin/auth`, {
        data: { email: editorEmail, password: editorPass },
      });
      expect(editorAuth.ok()).toBe(true);
      const editorCookie = (editorAuth.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1] || '';

      const forbiddenRes = await request.post(
        `${BASE}/api/admin/orders/${order.id}/resend-notification`,
        {
          headers: { Cookie: `nava_admin_session=${editorCookie}` },
          data: { channel: 'EMAIL' },
        }
      );
      expect(forbiddenRes.status()).toBe(403);
    } finally {
      await guestCtx.close();
      await adminCtx.close();
    }
  });
});
