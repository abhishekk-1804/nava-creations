import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const { prisma } = require('@nava/db');

const ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET ||
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const SIGNING_SECRET =
  process.env.SESSION_SIGNING_SECRET || ADMIN_SECRET;
const CRON_SECRET =
  process.env.CRON_SECRET ||
  'c1d2e3f4a5b60718293a4b5c6d7e8f90c1d2e3f4a5b60718293a4b5c6d7e8f90';

async function getAdminCookie(request: any): Promise<string> {
  const authRes = await request.post('/api/admin/auth', {
    data: { secretKey: ADMIN_SECRET },
  });
  const setCookie = authRes.headers()['set-cookie'] || '';
  const match = setCookie.match(/nava_admin_session=([^;]+)/);
  return match ? match[1] : '';
}

function makeOrderPayload(suffix: string, paymentMethod: 'UPI_MERCHANT_QR' | 'COD' = 'UPI_MERCHANT_QR') {
  return {
    items: [{ variantId: 'var-1-24', quantity: 1 }],
    customer: {
      name: `Test Patron ${suffix}`,
      phone: `+9198861${suffix.slice(-5).padStart(5, '0')}`,
      email: `patron_${suffix}@example.in`,
    },
    shippingAddress: {
      name: `Test Patron ${suffix}`,
      phone: `+9198861${suffix.slice(-5).padStart(5, '0')}`,
      email: `patron_${suffix}@example.in`,
      addressLine1: '10, Indiranagar 100ft Rd',
      city: 'Bengaluru',
      stateCode: '29',
      stateName: 'Karnataka',
      postalCode: '560038',
    },
    paymentMethod,
  };
}

test.describe('NAVA v2 — Security Lockdown & Payment State Machine Certification', () => {
  test('1. Client CANNOT mark an order paid (/confirm-upi blocked 403, no sandbox buttons, UTR goes to under_review)', async ({
    request,
    page,
  }) => {
    const createRes = await request.post('/api/orders', {
      data: makeOrderPayload(`${Date.now()}1`),
    });
    expect(createRes.status()).toBe(201);
    const created = await createRes.json();
    const orderNumber = created.order.orderNumber;
    expect(created.order.paymentState).toBe('awaiting_payment');

    // Attempt direct client confirm-upi exploit
    const exploitRes = await request.post(`/api/orders/${orderNumber}/confirm-upi`, {
      data: { utr: '431200001111', isSandbox: true },
    });
    expect(exploitRes.status()).toBe(403);

    // Submit 12-digit UTR -> strictly moves to under_review (NOT paid/verified)
    const uniqueUtr = `4312${Date.now().toString().slice(-8)}`;
    const utrRes = await request.post(`/api/orders/${orderNumber}/submit-utr`, {
      data: { claimedUtr: uniqueUtr },
    });
    expect(utrRes.status()).toBe(200);
    const utrData = await utrRes.json();
    expect(utrData.order.paymentState).toBe('under_review');
    expect(utrData.order.payment.status).toBe('AWAITING_VERIFICATION');

    // Visit checkout with scoped cookies and ensure sandbox simulation button does not exist
    const setCookie = createRes.headers()['set-cookie'] || '';
    const viewCookie = setCookie.match(new RegExp(`nava_order_view_${orderNumber}=([^;]+)`))?.[1];
    const apiCookie = setCookie.match(new RegExp(`nava_order_${orderNumber}=([^;]+)`))?.[1];
    if (viewCookie && apiCookie) {
      await page.context().addCookies([
        { name: `nava_order_view_${orderNumber}`, value: viewCookie, domain: '127.0.0.1', path: `/orders/${orderNumber}` },
        { name: `nava_order_${orderNumber}`, value: apiCookie, domain: '127.0.0.1', path: `/api/orders/${orderNumber}` },
      ]);
      await page.goto(`/orders/${orderNumber}`);
      await expect(page.locator('[data-testid="simulate-bank-webhook-btn"]')).toHaveCount(0);
      await expect(page.locator('text=TAX INVOICE')).toHaveCount(0);
      await expect(page.locator('text=Print Tax Invoice')).toHaveCount(0);
    }
  });

  test('2. /orders/[id] & legacy sequential links deny unauthorized access and support OTP + short-lived signed links', async ({
    request,
    page,
    context,
  }) => {
    await context.clearCookies();

    // Legacy sequential link MUST NOT leak or open order
    await page.goto('/orders/NAV-2026-8821');
    await expect(page.locator('[data-testid="order-access-gate"]')).toBeVisible();
    const legacyHtml = await page.content();
    expect(legacyHtml).not.toContain('Ananya Rao');
    expect(legacyHtml).not.toContain('42, 4th Cross');

    // Create a fresh order in isolated API context (without browser receiving cookies)
    const res = await request.post('/api/orders', {
      data: makeOrderPayload(`${Date.now()}2`),
    });
    const orderNumber = (await res.json()).order.orderNumber;
    const dbOrder = await prisma.order.findUnique({ where: { orderNumber } });
    expect(dbOrder).toBeTruthy();

    // Unauthenticated browser MUST get gate and ZERO PII
    await context.clearCookies();
    await page.goto(`/orders/${orderNumber}`);
    await expect(page.locator('[data-testid="order-access-gate"]')).toBeVisible();
    const lockedHtml = await page.content();
    expect(lockedHtml).not.toContain('Indiranagar 100ft Rd');

    // Unlock via DB-hashed OTP endpoint using hardcoded-free verification
    const sendOtpRes = await page.request.post(`/api/orders/${orderNumber}/otp`, {
      data: { action: 'send', contact: dbOrder.shippingAddress.email },
    });
    expect(sendOtpRes.status()).toBe(200);

    // Seed known OTP hash via DB to verify OTP flow cleanly without production test bypass
    const realOrderOtp = '719204';
    const orderOtpHash = crypto
      .createHmac('sha256', SIGNING_SECRET)
      .update(`ORDER_ACCESS:${orderNumber.toLowerCase()}:${dbOrder.shippingAddress.email.toLowerCase()}:${realOrderOtp}`)
      .digest('hex');

    await prisma.otpVerification.deleteMany({
      where: {
        identifier: `${orderNumber.toLowerCase()}:${dbOrder.shippingAddress.email.toLowerCase()}`,
        purpose: 'ORDER_ACCESS',
      },
    });

    await prisma.otpVerification.create({
      data: {
        identifier: `${orderNumber.toLowerCase()}:${dbOrder.shippingAddress.email.toLowerCase()}`,
        orderId: dbOrder.id,
        purpose: 'ORDER_ACCESS',
        codeHash: orderOtpHash,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    // Reject '123456' on order OTP endpoint
    const badOtp = await page.request.post(`/api/orders/${orderNumber}/otp`, {
      data: { action: 'verify', contact: dbOrder.shippingAddress.email, otp: '123456' },
    });
    expect(badOtp.status()).toBe(401);

    // Accept valid hashed OTP -> sets scoped HttpOnly cookie and unlocks page
    const goodOtp = await page.request.post(`/api/orders/${orderNumber}/otp`, {
      data: { action: 'verify', contact: dbOrder.shippingAddress.email, otp: realOrderOtp },
    });
    expect(goodOtp.status()).toBe(200);
    await page.reload();
    await expect(page.locator('[data-testid="order-access-gate"]')).toHaveCount(0);
    await expect(page.locator('h1').first()).toContainText(orderNumber);

    // Also verify valid expiring signed link grants access cleanly without cookies
    await context.clearCookies();
    const exp = Math.floor(Date.now() / 1000) + 600;
    const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(`v2:${orderNumber}:${exp}`).digest('hex');
    await page.goto(`/orders/${orderNumber}?token=v2.${exp}.${sig}`);
    await expect(page.locator('[data-testid="order-access-gate"]')).toHaveCount(0);
    await expect(page.locator('h1').first()).toContainText(orderNumber);
  });

  test('3. COD receipt hidden before dispatch and shown as Order Receipt after dispatch', async ({
    request,
    page,
  }) => {
    const res = await request.post('/api/orders', {
      data: makeOrderPayload(`${Date.now()}3`, 'COD'),
    });
    expect(res.status()).toBe(201);
    const setCookie = res.headers()['set-cookie'] || '';
    const orderNumber = (await res.json()).order.orderNumber;

    const viewCookie = setCookie.match(new RegExp(`nava_order_view_${orderNumber}=([^;]+)`))?.[1] || '';
    const apiCookie = setCookie.match(new RegExp(`nava_order_${orderNumber}=([^;]+)`))?.[1] || '';
    await page.context().addCookies([
      { name: `nava_order_view_${orderNumber}`, value: viewCookie, domain: '127.0.0.1', path: `/orders/${orderNumber}` },
      { name: `nava_order_${orderNumber}`, value: apiCookie, domain: '127.0.0.1', path: `/api/orders/${orderNumber}` },
    ]);

    await page.goto(`/orders/${orderNumber}`);
    await expect(page.locator('[data-testid="print-invoice-btn"]')).toHaveCount(0);

    // Transition COD order PENDING_PAYMENT -> PROCESSING -> SHIPPED as admin -> Order Receipt becomes visible
    const adminCookie = await getAdminCookie(request);
    const procRes = await request.patch(`/api/admin/orders/${orderNumber}`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { status: 'PROCESSING' },
    });
    expect(procRes.status()).toBe(200);
    const shipRes = await request.patch(`/api/admin/orders/${orderNumber}`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { status: 'SHIPPED', courierAwb: `BLR-AWB-${Date.now()}` },
    });
    expect(shipRes.status()).toBe(200);

    await page.reload();
    await expect(page.locator('main [data-testid="print-invoice-btn"]')).toBeVisible();
    await expect(page.locator('main [data-testid="print-invoice-btn"]')).toContainText('Print Order Receipt');
    await expect(page.locator('main #printable-tax-invoice')).toContainText(`Receipt #${orderNumber}`);
    await expect(page.locator('main #printable-tax-invoice')).not.toContainText('TAX INVOICE');
  });

  test('4. Open redirect payloads (/\\evil.com, %2F%2Fevil.com, //evil.com, https://evil.com) strictly blocked', async ({
    request,
    page,
  }) => {
    const payloads = [
      '/\\evil.com',
      '//evil.com',
      '%2F%2Fevil.com',
      '%252F%252Fevil.com',
      'https://evil.com',
      'javascript:alert(1)',
    ];

    for (const payload of payloads) {
      const loginRes = await request.post('/api/auth/login', {
        data: {
          identifier: 'customer@nava-creations.in',
          password: 'Password123!',
          redirect: payload,
        },
      });
      expect(loginRes.status()).toBe(200);
      const data = await loginRes.json();
      expect(data.redirectTo).toBe('/account');

      const callbackRes = await request.get(`/auth/callback?next=${encodeURIComponent(payload)}`, {
        maxRedirects: 0,
      });
      const location = callbackRes.headers()['location'] || '';
      expect(location).not.toContain('evil.com');
    }

    await page.goto('/login?redirect=%2F%2Fevil.com');
    await page.fill('input[name="identifier"]', 'customer@nava-creations.in');
    await page.fill('input[name="password"]', 'Password123!');
    await page.click('button[type="submit"]:has-text("Sign In")');
    await expect(page).toHaveURL(/127\.0\.0\.1:3000\/account|localhost:3000\/account/, { timeout: 10000 });
  });

  test('5. Late UTR after 15m expiry moves to under_review; 24h cap triggers admin alert; Admin Queue Approve/Reject works without bulk approve', async ({
    request,
    page,
    context,
  }) => {
    // 5a. Customer cookie cannot access /admin/payments (Server Component role check redirects to /admin/login)
    await context.clearCookies();
    const custLogin = await request.post('/api/auth/login', {
      data: { identifier: 'customer@nava-creations.in', password: 'Password123!' },
    });
    const custCookie = custLogin.headers()['set-cookie']?.match(/nava_customer_session=([^;]+)/)?.[1];
    if (custCookie) {
      await context.addCookies([
        { name: 'nava_customer_session', value: custCookie, domain: '127.0.0.1', path: '/' },
      ]);
    }
    await page.goto('/admin/payments');
    await expect(page).toHaveURL(/\/admin\/login/);

    // 5b. DB Idempotency-Key deduplicates duplicate checkout submissions
    const idemKey = `idem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const firstOrderRes = await request.post('/api/orders', {
      headers: { 'Idempotency-Key': idemKey },
      data: makeOrderPayload(`${Date.now()}5`),
    });
    const secondOrderRes = await request.post('/api/orders', {
      headers: { 'Idempotency-Key': idemKey },
      data: makeOrderPayload(`${Date.now()}5`),
    });
    expect(firstOrderRes.status()).toBe(201);
    const firstNum = (await firstOrderRes.json()).order.orderNumber;
    const secondNum = (await secondOrderRes.json()).order.orderNumber;
    expect(secondNum).toBe(firstNum);

    // 5c. Simulate 15-min expiry on lateOrder -> cron moves to expired; customer submits late UTR -> moves to under_review
    const lateOrderRes = await request.post('/api/orders', {
      data: makeOrderPayload(`${Date.now()}6`),
    });
    const lateOrderNum = (await lateOrderRes.json()).order.orderNumber;
    const lateDbOrder = await prisma.order.findUnique({ where: { orderNumber: lateOrderNum } });

    await prisma.inventoryReservation.updateMany({
      where: { orderId: lateDbOrder.id },
      data: { expiresAt: new Date(Date.now() - 20 * 60 * 1000) },
    });
    const cronRes1 = await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    expect(cronRes1.status()).toBe(200);

    const expiredDb = await prisma.order.findUnique({ where: { id: lateDbOrder.id } });
    expect(expiredDb.paymentState).toBe('expired');

    const lateUtr = `4398${Date.now().toString().slice(-8)}`;
    const lateSubmitRes = await request.post(`/api/orders/${lateOrderNum}/submit-utr`, {
      data: { claimedUtr: lateUtr },
    });
    expect(lateSubmitRes.status()).toBe(200);
    const lateSubmitData = await lateSubmitRes.json();
    expect(lateSubmitData.order.paymentState).toBe('under_review');

    // Also test 24h under_review cap creates ADMIN_ALERT_UNDER_REVIEW_OVERDUE on separate overdue order
    const overdueRes = await request.post('/api/orders', {
      data: makeOrderPayload(`${Date.now()}7`),
    });
    const overdueNum = (await overdueRes.json()).order.orderNumber;
    const overdueUtr = `4399${Date.now().toString().slice(-8)}`;
    await request.post(`/api/orders/${overdueNum}/submit-utr`, {
      data: { claimedUtr: overdueUtr },
    });
    const overdueDb = await prisma.order.findUnique({ where: { orderNumber: overdueNum } });
    await prisma.order.update({
      where: { id: overdueDb.id },
      data: { verificationDeadlineAt: new Date(Date.now() - 60 * 1000) },
    });
    await prisma.inventoryReservation.updateMany({
      where: { orderId: overdueDb.id },
      data: { expiresAt: new Date(Date.now() - 60 * 1000) },
    });
    await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    const overdueAlert = await prisma.auditLog.findFirst({
      where: { entityId: overdueDb.id, action: 'ADMIN_ALERT_UNDER_REVIEW_OVERDUE' },
    });
    expect(overdueAlert).toBeTruthy();

    // 5d. Duplicate 12-digit UTR strictly rejected across ALL orders
    const dupAttempt = await request.post(`/api/orders/${firstNum}/submit-utr`, {
      data: { claimedUtr: lateUtr },
    });
    expect(dupAttempt.status()).toBe(409);

    // 5e. Authenticate Admin & inspect /admin/payments queue UI (Order, Amount, Entered UTR, Time, per-row Approve/Reject, NO Bulk Approve)
    await context.clearCookies();
    const adminCookie = await getAdminCookie(request);
    await context.addCookies([
      { name: 'nava_admin_session', value: adminCookie, domain: '127.0.0.1', path: '/' },
    ]);

    await page.goto('/admin/payments');
    const queueTable = page.locator('[data-testid="under-review-queue-table"]');
    await expect(queueTable).toBeVisible({ timeout: 10000 });
    await expect(queueTable).toContainText('Order');
    await expect(queueTable).toContainText('Amount');
    await expect(queueTable).toContainText('Entered UTR');
    await expect(queueTable).toContainText('Time');
    await expect(page.locator('text=/Bulk Approve/i')).toHaveCount(0);

    const lateRow = page.locator(`[data-testid="review-row-${lateOrderNum}"]`);
    await expect(lateRow).toBeVisible();
    await expect(lateRow).toContainText(lateUtr);

    await page.screenshot({
      path: 'C:/Users/ABHISHEK K/.gemini/antigravity/brain/9ec159bb-b9b7-4f77-aac6-8f64f07d8557/admin_payment_queue.png',
      fullPage: true,
    });

    // Approve per-row via UI modal
    await page.click(`[data-testid="approve-payment-btn-${lateOrderNum}"]`);
    await page.click('[data-testid="confirm-review-decision-btn"]');
    await expect(page.locator(`[data-testid="review-row-${lateOrderNum}"]`)).toHaveCount(0, { timeout: 10000 });

    const approvedOrderDb = await prisma.order.findUnique({ where: { id: lateDbOrder.id } });
    expect(approvedOrderDb.paymentState).toBe('paid');
  });

  test('6. Production build bundles contain zero hardcoded OTP or prototype bypasses', async () => {
    const loginBundlePath = path.resolve(process.cwd(), '.next', 'server', 'app', 'api', 'auth', 'login', 'route.js');
    const adminLoginBundlePath = path.resolve(process.cwd(), '.next', 'server', 'app', 'admin', 'login', 'page.js');

    expect(fs.existsSync(loginBundlePath)).toBe(true);
    expect(fs.existsSync(adminLoginBundlePath)).toBe(true);

    const loginCode = fs.readFileSync(loginBundlePath, 'utf8');
    const adminCode = fs.readFileSync(adminLoginBundlePath, 'utf8');

    expect(loginCode).not.toContain('"123456"');
    expect(loginCode).not.toContain('testOtp');
    expect(adminCode).not.toContain('Use Seed Admin');
  });
});
