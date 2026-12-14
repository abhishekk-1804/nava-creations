import { test, expect } from '@playwright/test';
import { createProductTestToken } from '../lib/test-product-link';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';
import { registerAndVerifyCustomerApi } from './helpers/auth-test-helper';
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
  const suiteStart = new Date();

  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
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
    await expect(page.locator('[data-testid="order-number-value"]')).toContainText(orderNumber);

    // Also verify valid expiring signed link grants access cleanly without cookies
    await context.clearCookies();
    const exp = Math.floor(Date.now() / 1000) + 600;
    const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(`v2:${orderNumber}:${exp}`).digest('hex');
    await page.goto(`/orders/${orderNumber}?token=v2.${exp}.${sig}`);
    await expect(page.locator('[data-testid="order-access-gate"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="order-number-value"]')).toContainText(orderNumber);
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

    // 5b. DB Idempotency-Key deduplicates identical checkout submissions
    const idemKey = `idem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const identicalPayload = makeOrderPayload(`${Date.now()}5`);
    const firstOrderRes = await request.post('/api/orders', {
      headers: { 'Idempotency-Key': idemKey },
      data: identicalPayload,
    });
    const secondOrderRes = await request.post('/api/orders', {
      headers: { 'Idempotency-Key': idemKey },
      data: identicalPayload,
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

    // 5d. Duplicate 12-digit UTR claim across orders is preserved with DUPLICATE_RRN_COLLISION flag,
    // while allocating the same verified bank credit to two orders is strictly rejected with 409 Conflict (C6).
    const dupAttempt = await request.post(`/api/orders/${firstNum}/submit-utr`, {
      data: { claimedUtr: lateUtr },
    });
    expect(dupAttempt.status()).toBe(200);
    const dupBody = await dupAttempt.json();
    expect(dupBody.order.payment.isDuplicateClaim).toBe(true);
    expect(dupBody.order.payment.collisionFlag).toBe('DUPLICATE_RRN_COLLISION');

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

    // Approve per-row via UI modal — must require typing matched bank reference
    await page.click(`[data-testid="approve-payment-btn-${lateOrderNum}"]`);
    await page.click('[data-testid="confirm-review-decision-btn"]');
    await expect(page.locator('[data-testid="payment-review-modal-error"]')).toBeVisible();

    await page.fill('[data-testid="approve-bank-ref-input"]', lateUtr);
    await page.fill('[data-testid="approve-note-input"]', 'Matched BharatPe bank credit line');
    await page.click('[data-testid="confirm-review-decision-btn"]');
    await expect(page.locator(`[data-testid="review-row-${lateOrderNum}"]`)).toHaveCount(0, { timeout: 10000 });

    const approvedOrderDb = await prisma.order.findUnique({ where: { id: lateDbOrder.id } });
    expect(approvedOrderDb.paymentState).toBe('paid');

    const approvedPayment = await prisma.payment.findFirst({
      where: { orderId: lateDbOrder.id, status: 'VERIFIED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(approvedPayment).toBeTruthy();

    const verifiedAudit = await prisma.auditLog.findFirst({
      where: { entity: 'Payment', entityId: approvedPayment!.id, action: 'PAYMENT_VERIFIED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(verifiedAudit).toBeTruthy();
    expect((verifiedAudit.newValues as any).verifiedTransactionId).toBe(lateUtr);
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

  test('7. Phase 2.5: Approval requires bank ref (422 if missing) & ORDER_OPERATOR is read-only (403 on decide)', async ({
    request,
    page,
    context,
  }) => {
    // 7a. Create order + UTR for approval validation
    const createRes = await request.post('/api/orders', {
      data: makeOrderPayload(`${Date.now()}7`),
    });
    expect(createRes.status()).toBe(201);
    const orderNumber = (await createRes.json()).order.orderNumber;
    const utr = `4388${Date.now().toString().slice(-8)}`;
    await request.post(`/api/orders/${orderNumber}/submit-utr`, {
      data: { claimedUtr: utr },
    });

    // 7b. Approve without verifiedTransactionId MUST return 422
    const adminCookie = await getAdminCookie(request);
    const missingRefRes = await request.post(`/api/admin/orders/${orderNumber}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: '' },
    });
    expect(missingRefRes.status()).toBe(422);

    // 7c. Seed ORDER_OPERATOR user cleanly and verify read-only queue + 403 on approve/reject
    const opEmail = `operator_${Date.now()}@nava-creations.internal`;
    const opPassword = 'Operator@Nava2026!';
    const opSaltBuf = crypto.randomBytes(16);
    const opHashBuf = crypto.scryptSync(opPassword, opSaltBuf, 64, { N: 16384, r: 8, p: 1 });
    await prisma.user.create({
      data: {
        email: opEmail,
        phone: `+9198862${Date.now().toString().slice(-5)}`,
        name: 'Queue Viewer Operator',
        role: 'ORDER_OPERATOR',
        isActive: true,
        passwordHash: `scrypt:${opSaltBuf.toString('hex')}:${opHashBuf.toString('hex')}`,
      },
    });

    const opAuthRes = await request.post('/api/admin/auth', {
      data: { account: opEmail, password: opPassword },
    });
    expect(opAuthRes.status()).toBe(200);
    const opCookie = (opAuthRes.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1] || '';
    expect(opCookie).toBeTruthy();

    // Operator cannot decide via API
    const opApproveRes = await request.post(`/api/admin/orders/${orderNumber}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${opCookie}` },
      data: { verifiedTransactionId: utr },
    });
    expect(opApproveRes.status()).toBe(403);

    // Operator sees read-only banner and disabled controls on /admin/payments
    await context.clearCookies();
    await context.addCookies([
      { name: 'nava_admin_session', value: opCookie, domain: '127.0.0.1', path: '/' },
    ]);
    await page.goto('/admin/payments');
    await expect(page.locator('[data-testid="readonly-operator-banner"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator(`[data-testid="approve-payment-btn-${orderNumber}"]`)).toBeDisabled();
  });

  test('8. Phase 2.5: Users with null passwordHash cannot authenticate via password login', async ({ request }) => {
    const nullPwEmail = `nullpw_${Date.now()}@example.in`;
    await prisma.user.create({
      data: {
        email: nullPwEmail,
        phone: `+9198863${Date.now().toString().slice(-5)}`,
        name: 'OTP Only User',
        role: 'CUSTOMER',
        isActive: true,
        passwordHash: null,
      },
    });

    const loginRes = await request.post('/api/auth/login', {
      data: { identifier: nullPwEmail, password: 'AnyPassword123!' },
    });
    expect(loginRes.status()).toBe(401);
  });

  test('9. Phase 2.5: Webhook enforces bad signature (401), wrong amount (422), and idempotent replay (once only)', async ({
    request,
  }) => {
    const createRes = await request.post('/api/orders', {
      data: makeOrderPayload(`${Date.now()}9`),
    });
    expect(createRes.status()).toBe(201);
    const order = (await createRes.json()).order;
    const webhookSecret = process.env.UPI_WEBHOOK_SECRET || ADMIN_SECRET;
    const utr = `4377${Date.now().toString().slice(-8)}`;

    // Bad signature -> 401
    const badSig = await request.post('/api/webhooks/upi-credit', {
      headers: { 'x-upi-webhook-secret': 'wrong-webhook-secret-0000' },
      data: { orderNumber: order.orderNumber, amountPaise: order.totalPaise, utr },
    });
    expect(badSig.status()).toBe(401);

    // Wrong amount -> 422
    const wrongAmt = await request.post('/api/webhooks/upi-credit', {
      headers: { 'x-upi-webhook-secret': webhookSecret },
      data: { orderNumber: order.orderNumber, amountPaise: order.totalPaise - 500, utr },
    });
    expect(wrongAmt.status()).toBe(422);

    // Exact amount -> 200 processed
    const okRes = await request.post('/api/webhooks/upi-credit', {
      headers: { 'x-upi-webhook-secret': webhookSecret },
      data: { orderNumber: order.orderNumber, amountPaise: order.totalPaise, utr },
    });
    expect(okRes.status()).toBe(200);

    // Replay same UTR -> 200 idempotent { alreadyProcessed: true }
    const replayRes = await request.post('/api/webhooks/upi-credit', {
      headers: { 'x-upi-webhook-secret': webhookSecret },
      data: { orderNumber: order.orderNumber, amountPaise: order.totalPaise, utr },
    });
    expect(replayRes.status()).toBe(200);
    const replayData = await replayRes.json();
    expect(replayData.alreadyProcessed).toBe(true);
  });

  test('10. Phase 2.5: Paid cancel -> refund_pending -> refunded, deferred cashback post-delivery, & cron health', async ({
    request,
    page,
    context,
  }) => {
    // 10a. Register fresh customer and place & pay order
    const suffix = Date.now().toString();
    const custEmail = `refund_cust_${suffix}@example.in`;
    const custPhone = `+9198864${suffix.slice(-5)}`;
    const { sessionCookie: custCookie } = await registerAndVerifyCustomerApi(request, prisma, {
      name: 'Refund Patron',
      email: custEmail,
      phone: custPhone,
      password: 'Password123!',
    });

    const createRes = await request.post('/api/orders', {
      headers: { Cookie: `nava_customer_session=${custCookie}` },
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Refund Patron', phone: custPhone, email: custEmail },
        shippingAddress: {
          name: 'Refund Patron',
          phone: custPhone,
          email: custEmail,
          addressLine1: '10, Indiranagar 100ft Rd',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560038',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(createRes.status()).toBe(201);
    const ord = (await createRes.json()).order;
    const adminCookie = await getAdminCookie(request);
    const utr = `4366${suffix.slice(-8)}`;

    await request.post(`/api/orders/${ord.orderNumber}/submit-utr`, {
      data: { claimedUtr: utr },
    });
    const verifyRes = await request.post(`/api/admin/orders/${ord.orderNumber}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: utr },
    });
    expect(verifyRes.status()).toBe(200);

    // Cashback MUST NOT be credited right after payment verification (deferred until DELIVERED + returnWindowDays)
    const walletBeforeDelivery = await request.get('/api/customer/wallet', {
      headers: { Cookie: `nava_customer_session=${custCookie}` },
    });
    const walletData = await walletBeforeDelivery.json();
    const hasEarlyCashback = (walletData.wallet?.transactions || []).some(
      (t: any) => t.orderNumber === ord.orderNumber && t.reason === 'ORDER_CASHBACK'
    );
    expect(hasEarlyCashback).toBe(false);

    // 10b. Cancel paid order -> paymentState becomes refund_pending
    const cancelRes = await request.post(`/api/orders/${ord.orderNumber}/cancel`, {
      headers: { Cookie: `nava_customer_session=${custCookie}` },
      data: { reason: 'Changed my mind after payment' },
    });
    expect(cancelRes.status()).toBe(200);
    const afterCancelDb = await prisma.order.findUnique({ where: { orderNumber: ord.orderNumber } });
    expect(afterCancelDb.paymentState).toBe('refund_pending');

    // Refund row opened in PENDING -> Admin settles refund -> paymentState becomes refunded
    const refundsRes = await request.get(`/api/admin/orders/${ord.orderNumber}/refund`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
    });
    const refundsData = await refundsRes.json();
    expect(refundsData.refunds.length).toBeGreaterThan(0);
    const pendingRefundId = refundsData.refunds[0].id;

    const settleRes = await request.post(`/api/admin/orders/${ord.orderNumber}/refund`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: {
        action: 'RECORD_SETTLEMENT',
        refundId: pendingRefundId,
        bankTransactionRef: `IMPS-${suffix.slice(-6)}`,
      },
    });
    expect(settleRes.status()).toBe(200);
    const afterRefundDb = await prisma.order.findUnique({ where: { orderNumber: ord.orderNumber } });
    expect(afterRefundDb.paymentState).toBe('refunded');

    // Customer views honest refunded state
    await context.clearCookies();
    await context.addCookies([
      { name: 'nava_customer_session', value: custCookie, domain: '127.0.0.1', path: '/' },
    ]);
    await page.goto(`/orders/${ord.orderNumber}`);
    await expect(page.locator('[data-testid="order-refund-status-banner"]')).toContainText('Refund Completed');

    // 10c. Trigger cron & verify admin cron health endpoint
    const cronRes = await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    expect(cronRes.status()).toBe(200);
    const healthRes = await request.get('/api/admin/cron/health', {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
    });
    expect(healthRes.status()).toBe(200);
    const healthData = await healthRes.json();
    expect(healthData.lastRunAt).toBeTruthy();
  });

  test('11. Phase 3: Checkout pincode autofill, one primary button, desktop hides intent buttons, mobile sticky bar & COD safeguard', async ({
    page,
  }) => {
    // 11a. Desktop checks (1440px)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/products/regal-kundan-bridal-chuda-kada-set');
    await page.click('button:has-text("Add to Bag")');
    await expect(page.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

    await page.goto('/checkout');
    await expect(page.locator('h1:has-text("Complete Your Order")')).toBeVisible({ timeout: 10000 });

    // Proper pluralization ("1 piece", never "1 pieces"), coupon collapsed by default, Cards/NetBanking removed
    await expect(page.locator('text=Order Summary (1 piece)')).toBeVisible();
    await expect(page.locator('text=Cards / Net Banking')).toHaveCount(0);
    await expect(page.locator('[data-testid="toggle-coupon-btn"]')).toBeVisible();
    await expect(page.locator('input[placeholder*="Enter coupon"]')).toHaveCount(0);

    // Desktop shows QR preview & hides mobile intent buttons
    await expect(page.locator('[data-testid="checkout-desktop-upi-qr"]')).toBeVisible();
    await expect(page.locator('[data-testid="upi-app-gpay"]')).toBeHidden();
    await expect(page.locator('[data-testid="pay-via-upi-app-btn"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="checkout-submit-btn"]')).toHaveCount(1);

    // Pincode autofill: 560038 fills Bengaluru & Karnataka + "Delivers to 560038"
    await page.fill('input[name="postalCode"]', '560038');
    await expect(page.locator('[data-testid="pincode-delivery-estimate"]')).toContainText('Delivers to 560038');
    await expect(page.locator('input[name="city"]')).toHaveValue('Bengaluru', { timeout: 5000 });

    // COD safeguard for ₹3,499 (> ₹2,500 threshold)
    await page.click('input[value="COD"]');
    await expect(page.locator('[data-testid="cod-otp-safeguard-banner"]')).toBeVisible();
    await expect(page.locator('[data-testid="cod-otp-confirm-checkbox"]')).toBeVisible();

    // 11b. Mobile viewport (390px): UPI intent buttons + sticky bottom bar + guest checkout complete
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('input[value="UPI_MERCHANT_QR"]');
    await expect(page.locator('[data-testid="upi-app-gpay"]')).toBeVisible();
    await expect(page.locator('[data-testid="checkout-mobile-sticky-bar"]')).toBeVisible();

    await page.fill('input[name="name"]', 'Kavya Mobile');
    await page.fill('input[name="phone"]', '9845098765');
    await expect(page.locator('[data-testid="phone-looks-valid"]')).toBeVisible();
    await page.fill('input[name="addressLine1"]', '24, 12th Main, Indiranagar');
    await page.click('[data-testid="checkout-mobile-submit-btn"]');
    await expect(page).toHaveURL(/\/orders\/NAV-/, { timeout: 15000 });
  });

  test('12. Phase 4: /orders/[id] server-anchored timer, masked ref, under_review ETA, expired/failed states & Order Receipt GST note', async ({
    page,
    request,
    context,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const phone = `9876${Date.now().toString().slice(-6)}`;
    const createRes = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Roshni Phase4', phone, email: 'roshni.p4@example.com' },
        shippingAddress: {
          name: 'Roshni Phase4',
          phone,
          addressLine1: '15, Indiranagar 100ft Rd',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560038',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(createRes.status()).toBe(201);
    const createdData = await createRes.json();
    const orderNum = createdData.order.orderNumber;

    // Extract view cookie from POST /api/orders response
    const cookieHeader = createRes.headers()['set-cookie'] || '';
    const viewCookie = cookieHeader.match(new RegExp(`nava_order_view_${orderNum}=([^;]+)`))?.[1];
    if (viewCookie) {
      await context.addCookies([
        { name: `nava_order_view_${orderNum}`, value: viewCookie, domain: '127.0.0.1', path: '/' },
      ]);
    }

    // Backdate createdAt & reservation expiry by 4 minutes -> verify countdown is <= 11:30 and does NOT reset on reload
    const dbOrd = await prisma.order.findUnique({ where: { orderNumber: orderNum } });
    const fourMinAgo = new Date(Date.now() - 4 * 60 * 1000);
    const elevenMinLater = new Date(Date.now() + 11 * 60 * 1000);
    await prisma.order.update({ where: { id: dbOrd!.id }, data: { createdAt: fourMinAgo } });
    await prisma.inventoryReservation.updateMany({ where: { orderId: dbOrd!.id }, data: { expiresAt: elevenMinLater } });

    await page.goto(`/orders/${orderNum}`);
    const countdownBanner = page.locator('[data-testid="payment-hold-countdown"]');
    await expect(countdownBanner).toBeVisible({ timeout: 10000 });
    const timerText1 = await countdownBanner.innerText();
    expect(timerText1).toMatch(/(10|11):[0-5]\d/);

    // Redundant accordion removed in Part 1 luxury checkout cleanup; inline Payment Note visible & no vendor jargon anywhere
    await expect(page.locator('[data-testid="payment-details-toggle"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="payment-note-value"]')).toBeVisible();
    await expect(page.locator('[data-testid="delayed-utr-nudge"]')).toBeVisible();
    const pageText = await page.locator('body').innerText();
    expect(pageText).not.toContain('Fast2SMS');
    expect(pageText).not.toContain('Meta Cloud API');
    expect(pageText).not.toContain('Resend');
    expect(pageText).not.toContain('BharatPe');

    await page.reload();
    const timerText2 = await page.locator('[data-testid="payment-hold-countdown"]').innerText();
    expect(timerText2).toMatch(/(09|10|11):[0-5]\d/);

    // Pending UPI screen stays calm and decluttered: delivery timeline & referral card hidden until payment verified
    await expect(page.locator('[data-testid="timeline-stage-1"]')).toHaveCount(0);

    // Submit UTR -> enters under_review with masked ref (••••XXXX) & configurable ETA (expanded by default in Phase 1)
    const testUtr = `4318${Date.now().toString().slice(-8)}`;
    await expect(page.locator('[data-testid="modal-utr-input"]')).toBeVisible({ timeout: 10000 });
    await page.fill('[data-testid="modal-utr-input"]', testUtr);
    await page.click('[data-testid="modal-utr-submit-btn"]');
    await expect(page.locator('[data-testid="payment-under-review-card"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="payment-under-review-card"]')).toContainText('2 to 4 business hours');
    await expect(page.locator('[data-testid="masked-claimed-utr"]')).toHaveText(`••••${testUtr.slice(-4)}`);
    // Raw unmasked UTR must NOT appear anywhere in public customer view
    expect(await page.locator('body').innerText()).not.toContain(testUtr);

    // /checkout/success shows Under Review screen for under_review order (NOT Order Successfully Placed)
    await page.goto(`/checkout/success?order=${orderNum}`);
    await expect(page.locator('[data-testid="success-under-review"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=Order Successfully Placed')).toHaveCount(0);

    // Mark payment VERIFIED via webhook/DB -> /orders/[orderNum] shows masked verified ref & Order Receipt (never Tax Invoice)
    const adminCookie = await getAdminCookie(request);
    const approveRes = await request.post(`/api/admin/orders/${orderNum}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: testUtr, amountPaise: dbOrd!.totalPaise },
    });
    expect(approveRes.status()).toBe(200);

    await page.goto(`/orders/${orderNum}`);
    await expect(page.locator('[data-testid="timeline-stage-1"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="masked-payment-ref"]')).toHaveText(`••••${testUtr.slice(-4)}`);
    await expect(page.locator('[data-testid="printable-order-receipt"]')).toContainText('ORDER RECEIPT');
    await expect(page.locator('[data-testid="printable-order-receipt"]')).toContainText('Handcrafted Atelier Order Receipt');
    expect(await page.locator('body').innerText()).not.toContain('Tax Invoice');
    expect(await page.locator('body').innerText()).not.toContain(testUtr);

    // Expired order renders dedicated expired card
    const expRes = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Expired Patron', phone: `9877${Date.now().toString().slice(-6)}` },
        shippingAddress: {
          name: 'Expired Patron',
          phone: `9877${Date.now().toString().slice(-6)}`,
          addressLine1: '10 Church St',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560001',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    const expOrderNum = (await expRes.json()).order.orderNumber;
    const expCookie = (expRes.headers()['set-cookie'] || '').match(new RegExp(`nava_order_view_${expOrderNum}=([^;]+)`))?.[1];
    if (expCookie) {
      await context.addCookies([
        { name: `nava_order_view_${expOrderNum}`, value: expCookie, domain: '127.0.0.1', path: '/' },
      ]);
    }
    await prisma.order.update({ where: { orderNumber: expOrderNum }, data: { paymentState: 'expired' } });
    await page.goto(`/orders/${expOrderNum}`);
    await expect(page.locator('[data-testid="payment-expired-card"]')).toBeVisible({ timeout: 10000 });
  });

  test('13. Phase 4: /checkout/success requires verified/COD order, renders 2 primary CTAs & tracks order_paid once only', async ({
    page,
    request,
    context,
  }) => {
    const phone = `9878${Date.now().toString().slice(-6)}`;
    const codRes = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Meera COD', phone },
        shippingAddress: {
          name: 'Meera COD',
          phone,
          addressLine1: '88 Koramangala 4th Block',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560034',
        },
        paymentMethod: 'COD',
      },
    });
    const codNum = (await codRes.json()).order.orderNumber;
    const codCookie = (codRes.headers()['set-cookie'] || '').match(new RegExp(`nava_order_view_${codNum}=([^;]+)`))?.[1];
    if (codCookie) {
      await context.addCookies([
        { name: `nava_order_view_${codNum}`, value: codCookie, domain: '127.0.0.1', path: '/' },
      ]);
    }

    let analyticsHits = 0;
    await page.route('**/api/analytics/track', async (route) => {
      const req = route.request();
      const postBody = req.postData() || '';
      if (postBody.includes('"order_paid"')) {
        analyticsHits += 1;
      }
      await route.continue();
    });

    await page.goto(`/checkout/success?order=${codNum}`);
    await expect(page.locator('h1:has-text("Order Successfully Placed")')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=4 business days')).toBeVisible();
    await expect(page.locator('[data-testid="track-order-success-cta"]')).toBeVisible();
    await expect(page.locator('a:has-text("Continue Shopping")')).toBeVisible();
    await page.waitForTimeout(400);
    expect(analyticsHits).toBe(1);

    // Reloading /checkout/success does NOT duplicate order_paid purchase event
    await page.reload();
    await expect(page.locator('h1:has-text("Order Successfully Placed")')).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(400);
    expect(analyticsHits).toBe(1);
  });

  test('14. Phase 5: Home sizing strip & photo category cards, Shop multi-facet filters, PDP gallery zoom + pincode + Cart save-for-later & Admin missing photos', async ({
    page,
    request,
  }) => {
    // 14a. Home sizing strip + category photos + 1024px single-line desktop nav
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/');
    await expect(page.locator('main [data-testid="home-sizing-strip"]')).toBeVisible({ timeout: 10000 });
    const headerScrollOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(headerScrollOverflow).toBeLessThanOrEqual(5);

    await page.click('[data-testid="home-size-btn-2.4"]');
    await expect(page.locator('[data-testid="wrist-size-modal"]')).toBeVisible({ timeout: 10000 });
    await page.click('button[aria-label="Close modal"]');

    // 14b. Shop multi-facet filters + URL sync + active chips
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/shop');
    await page.selectOption('[data-testid="filter-size-select"]', '2.4');
    await expect(page).toHaveURL(/size=2\.4/, { timeout: 10000 });
    await expect(page.locator('[data-testid="active-filter-chips"]')).toContainText('Size: 2.4');
    await page.selectOption('[data-testid="shop-sort-select"]', 'price-asc');
    await expect(page).toHaveURL(/sort=price-asc/, { timeout: 10000 });
    await page.click('[data-testid="clear-all-filters-btn"]');
    await expect(page).toHaveURL(/\/shop$/, { timeout: 10000 });

    // 14c. PDP size comfort tip, zoom modal, pincode check, JSON-LD omits AggregateRating when 0 reviews, & mobile sticky bar
    await page.goto('/products/ruby-jadau-bridal-chuda');
    await expect(page.locator('main [data-testid="pdp-size-tip"]').first()).toBeVisible({ timeout: 10000 });
    const jsonLdRaw = await page.locator('script[data-testid="product-jsonld"]').first().innerText();
    const jsonLd = JSON.parse(jsonLdRaw);
    expect(jsonLd.aggregateRating).toBeUndefined();

    await page.locator('main #pdp-pincode-input').first().fill('560038');
    await page.locator('main [data-testid="pdp-pincode-check-btn"]').first().click();
    await expect(page.locator('main [data-testid="pdp-pincode-result"]').first()).toContainText('Bengaluru');

    await page.locator('main [data-testid="pdp-zoom-trigger"]').first().click();
    await expect(page.locator('[data-testid="pdp-zoom-modal"]').first()).toBeVisible();
    await page.locator('button[aria-label="Close zoom modal"]').first().click();

    // Mobile sticky Add to Bag bar on PDP -> adds item & navigate to /cart save-for-later
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('main [data-testid="pdp-mobile-sticky-bar"]').first()).toBeVisible();
    await page.locator('main [data-testid="pdp-mobile-add-btn"]').first().click();
    await expect(page.locator('text=Piece added to your shopping bag!').first()).toBeVisible();

    await page.goto('/cart');
    await expect(page.locator('main [data-testid="cart-trust-strip"]').first()).toBeVisible({ timeout: 10000 });
    const saveBtn = page.locator('[data-testid^="save-for-later-"]').first();
    await saveBtn.click();
    await expect(page.locator('[data-testid="saved-for-later-section"]')).toBeVisible();
    await page.locator('[data-testid^="move-to-bag-"]').first().click();
    await expect(page.locator('[data-testid="cart-item-size-badge"]').first()).toBeVisible();

    // 14d. Admin /admin/products renders photo count checklist
    await page.setViewportSize({ width: 1440, height: 900 });
    const adminCookie = await getAdminCookie(request);
    await page.context().addCookies([
      { name: 'nava_admin_session', value: adminCookie, domain: '127.0.0.1', path: '/' },
    ]);
    await page.goto('/admin/products');
    await expect(page.locator('th:has-text("Photos")').first()).toBeVisible();
  });

  test('15. Phase 6: Design tokens, WCAG body/hint typography, >= 44px mobile tap targets & zero customer jargon', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    await expect(page.locator('main a[href="/shop"]:visible').first()).toBeVisible({ timeout: 10000 });
    const ctaBox = await page.locator('main a[href="/shop"]:visible').first().boundingBox();
    const metrics = await page.evaluate(() => {
      const rootStyle = getComputedStyle(document.documentElement);
      const bodyStyle = getComputedStyle(document.body);
      return {
        ivoryToken: rootStyle.getPropertyValue('--nava-bg-ivory').trim(),
        focusToken: rootStyle.getPropertyValue('--nava-focus-ring').trim(),
        bodyFontPx: parseFloat(bodyStyle.fontSize),
        bodyLineHeightPx: parseFloat(bodyStyle.lineHeight),
      };
    });

    expect(metrics.ivoryToken.toUpperCase()).toBe('#FDFBF7');
    expect(metrics.focusToken.toUpperCase()).toBe('#7A5813');
    expect(metrics.bodyFontPx).toBeGreaterThanOrEqual(14);
    expect(metrics.bodyLineHeightPx / metrics.bodyFontPx).toBeGreaterThanOrEqual(1.4);
    expect(ctaBox?.height ?? 0).toBeGreaterThanOrEqual(44);

    // Zero customer-facing jargon on /, /track, and /lookbook/bridal-edit-2026
    for (const route of ['/', '/track', '/lookbook/bridal-edit-2026']) {
      await page.goto(route);
      const bodyText = await page.locator('body').innerText();
      expect(bodyText).not.toContain('Sovereign');
      expect(bodyText).not.toContain('Fast2SMS');
      expect(bodyText).not.toContain('Meta Cloud API');
      expect(bodyText).not.toContain('Resend');
      expect(bodyText).not.toContain('BharatPe');
      expect(bodyText).not.toContain('NPCI');
    }
  });

  test('16. Phase 7: SEO sitemap/robots, canonical links, BreadcrumbList JSON-LD & consent-gated analytics', async ({ page, request }) => {
    const sitemapRes = await request.get('/sitemap.xml');
    expect(sitemapRes.status()).toBe(200);
    const sitemapXml = await sitemapRes.text();
    expect(sitemapXml).toContain('/shop');
    expect(sitemapXml).toContain('/lookbook/bridal-edit-2026');

    // Initial HTTP HTML responses for SEO routes MUST include title, meta description, canonical, and JSON-LD without JS streaming
    const shopHtml = await (await request.get('/shop')).text();
    const shopHead = shopHtml.split('</head>')[0] || shopHtml;
    expect(shopHead).toContain('<title>');
    expect(shopHead).toContain('name="description"');
    expect(shopHead).toContain('rel="canonical"');
    expect(shopHead).not.toContain('localhost:3000');

    const pdpHtml = await (await request.get('/products/ruby-jadau-bridal-chuda')).text();
    const pdpHead = pdpHtml.split('</head>')[0] || pdpHtml;
    expect(pdpHead).toContain('<title>');
    expect(pdpHead).toContain('name="description"');
    expect(pdpHead).toContain('rel="canonical"');
    expect(pdpHtml).toContain('"@type":"Product"');

    const robotsRes = await request.get('/robots.txt');
    expect(robotsRes.status()).toBe(200);
    const robotsTxt = await robotsRes.text();
    expect(robotsTxt).toContain('/admin/');
    expect(robotsTxt).toContain('/orders/');

    await page.goto('/categories/handmade-bangles');
    const canonicalCat = await page.locator('link[rel="canonical"]').first().getAttribute('href');
    expect(canonicalCat).toContain('/categories/handmade-bangles');
    const catBreadcrumb = JSON.parse(await page.locator('script[data-testid="category-breadcrumb-jsonld"]').first().innerText());
    expect(catBreadcrumb['@type']).toBe('BreadcrumbList');

    await page.goto('/collections/bridal-edit-2026');
    const canonicalCol = await page.locator('link[rel="canonical"]').first().getAttribute('href');
    expect(canonicalCol).toContain('/collections/bridal-edit-2026');
    const colBreadcrumb = JSON.parse(await page.locator('script[data-testid="collection-breadcrumb-jsonld"]').first().innerText());
    expect(colBreadcrumb['@type']).toBe('BreadcrumbList');

    // Consent gating test: toggle analyticsConsentRequired -> verify banner & zero pre-consent analytics
    const adminCookie = await getAdminCookie(request);
    const enableConsent = await request.patch('/api/admin/settings', {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { analyticsConsentRequired: true },
    });
    expect(enableConsent.status()).toBe(200);
    const enableBody = await enableConsent.json();
    expect(enableBody).toMatchObject({ success: true, settings: { analyticsConsentRequired: true } });

    const publicSettingsRes = await request.get('/api/settings');
    expect(publicSettingsRes.status()).toBe(200);
    const publicSettingsBody = await publicSettingsRes.json();
    expect(publicSettingsBody.settings?.analyticsConsentRequired).toBe(true);

    try {
      const trackedEvents: string[] = [];
      page.on('request', (req) => {
        if (req.url().includes('/api/analytics/track')) {
          trackedEvents.push(req.postData() || 'analytics');
        }
      });

      await page.goto('/shop');
      await expect(page.locator('[data-testid="analytics-consent-banner"]')).toBeVisible({ timeout: 10000 });
      expect(trackedEvents.length).toBe(0);

      await page.click('[data-testid="consent-accept-btn"]');
      await expect(page.locator('[data-testid="analytics-consent-banner"]')).toBeHidden();
      await expect.poll(() => trackedEvents.length, { timeout: 5000 }).toBeGreaterThanOrEqual(1);
    } finally {
      await request.patch('/api/admin/settings', {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { analyticsConsentRequired: false },
      });
    }
  });

  test('17. Phase 8: Photo reviews + admin hide/publish moderation, WhatsApp opt-out & zero-fake-email policy', async ({ page, request }) => {
    // 17a. Verify guest order without email logs 0 synthetic EMAIL notifications
    const noEmailPayload = makeOrderPayload(`${Date.now()}17`, 'COD');
    delete (noEmailPayload.customer as { email?: string }).email;
    delete (noEmailPayload.shippingAddress as { email?: string }).email;
    const noEmailRes = await request.post('/api/orders', {
      data: noEmailPayload,
    });
    expect(noEmailRes.status()).toBe(201);
    const noEmailNum = (await noEmailRes.json()).order.orderNumber;
    const emailLogs = await prisma.auditLog.findMany({
      where: { entity: 'ORDER_NOTIFICATION', entityId: noEmailNum, action: { endsWith: '_EMAIL' } },
    });
    expect(emailLogs.length).toBe(0);

    // 17b. Customer submits photo review on PDP -> photo displays -> Admin hides it -> hidden from PDP -> Admin republishes
    await page.goto('/products/ruby-jadau-bridal-chuda');
    await page.click('[data-testid="toggle-write-review-btn"]');
    const reviewTitle = `Phase 8 Photo Fit Check ${Date.now()}`;
    await page.fill('[data-testid="review-name-input"]', 'Meera Nair');
    await page.fill('[data-testid="review-title-input"]', reviewTitle);
    await page.fill('[data-testid="review-comment-input"]', 'Perfect 2.4 fit and antique finish.');
    await page.fill('[data-testid="review-photo-url-input"]', '/branding/sample-chuda-1.jpg');
    await page.click('[data-testid="submit-review-btn"]');
    await expect(page.locator('[data-testid="review-form-success"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="review-photos-strip"]').first()).toBeVisible();

    const recentRevLogs = await prisma.auditLog.findMany({
      where: { entity: 'PRODUCT_REVIEW', action: { in: ['SUBMIT_REVIEW', 'REVIEW'] } },
      orderBy: { createdAt: 'desc' },
      take: 15,
    });
    const revLog = recentRevLogs.find((l: any) => l.newValues?.title === reviewTitle);
    expect(revLog).toBeTruthy();

    const adminCookie = await getAdminCookie(request);
    try {
      await page.context().addCookies([
        { name: 'nava_admin_session', value: adminCookie, domain: '127.0.0.1', path: '/' },
      ]);
      await page.goto('/admin/reviews');
      await expect(page.locator(`[data-testid="admin-review-row-${revLog!.id}"]`)).toBeVisible({ timeout: 10000 });
      await page.click(`[data-testid="hide-review-btn-${revLog!.id}"]`);
      await expect(page.locator(`[data-testid="publish-review-btn-${revLog!.id}"]`)).toBeVisible({ timeout: 10000 });

      await page.goto('/products/ruby-jadau-bridal-chuda');
      await expect(page.locator(`text=${reviewTitle}`)).toHaveCount(0);

      await page.goto('/admin/reviews');
      await page.click(`[data-testid="publish-review-btn-${revLog!.id}"]`);
      await expect(page.locator(`[data-testid="hide-review-btn-${revLog!.id}"]`)).toBeVisible({ timeout: 10000 });

      // 17c. Customer logs in via /login, toggles WhatsApp opt-out in /account Profile tab -> persisted
      await page.goto('/login');
      await page.fill('input[name="identifier"]', 'customer@nava-creations.in');
      await page.fill('input[name="password"]', 'Password123!');
      await page.click('button[type="submit"]:has-text("Sign In")');
      await expect(page).toHaveURL(/\/account/, { timeout: 10000 });
      await page.getByRole('button', { name: /Profile/i }).first().click();
      await expect(page.locator('[data-testid="whatsapp-opt-out-toggle"]')).toBeVisible({ timeout: 10000 });
      await page.click('[data-testid="whatsapp-opt-out-toggle"]');
      await expect(page.locator('[data-testid="whatsapp-pref-feedback"]')).toContainText('paused');
      // Restore WhatsApp opt-in cleanly
      await page.click('[data-testid="whatsapp-opt-out-toggle"]');
      await expect(page.locator('[data-testid="whatsapp-pref-feedback"]')).toContainText('enabled');
    } finally {
      // Clean up test review & restore WhatsApp opt-in state for stateless back-to-back runs
      await prisma.auditLog.deleteMany({ where: { entity: 'NOTIFICATION_PREFERENCE' } }).catch(() => {});
      if (revLog?.id) {
        await request.patch('/api/admin/reviews', {
          headers: { Cookie: `nava_admin_session=${adminCookie}` },
          data: { reviewId: revLog.id, status: 'REJECTED' },
        });
      }
    }
  });

  test('18. Phase 9: Admin tools — /admin cron banner, /admin/orders search+CSV, /admin/payments filters, DB inventory+RBAC, full /admin/settings & /admin/audit', async ({ page, request }) => {
    const adminCookie = await getAdminCookie(request);
    await page.context().addCookies([
      { name: 'nava_admin_session', value: adminCookie, domain: '127.0.0.1', path: '/' },
    ]);

    // 18a. /admin Cron Health Banner
    await page.goto('/admin');
    await expect(page.locator('[data-testid="admin-cron-health-banner"]')).toBeVisible({ timeout: 10000 });

    // 18b. /admin/orders search, paymentState filter, date filters & CSV export button
    await page.goto('/admin/orders');
    await expect(page.locator('[data-testid="orders-export-csv-btn"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="orders-payment-state-filter"]')).toBeVisible();
    await page.fill('[data-testid="orders-search-input"]', 'NAV-8821K9M4P7X2');
    await page.click('[data-testid="orders-search-submit"]');
    await expect(page.locator('td:has-text("NAV-8821K9M4P7X2")').first()).toBeVisible({ timeout: 10000 });

    // 18c. /admin/payments filter pills & search
    await page.goto('/admin/payments');
    await expect(page.locator('[data-testid="payment-queue-filter-late"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="payment-queue-filter-overdue_24h"]')).toBeVisible();
    await expect(page.locator('[data-testid="payment-queue-filter-amount_mismatch"]')).toBeVisible();
    await page.click('[data-testid="payment-queue-filter-amount_mismatch"]');

    // 18d. /admin/inventory live DB rows + filter + ORDER_OPERATOR RBAC 403 check
    await page.goto('/admin/inventory');
    await expect(page.locator('[data-testid="admin-inventory-table"]').first()).toBeVisible({ timeout: 10000 });
    const rowCount = await page.locator('[data-testid="admin-inventory-table"]').first().locator('tbody tr').count();
    expect(rowCount).toBeGreaterThan(5);
    await page.click('[data-testid="inventory-filter-low"]');
    await page.click('[data-testid="inventory-filter-all"]');

    const opEmail = `op.inv.${Date.now()}@nava-creations.internal`;
    const opPassword = 'OperatorPass123!';
    const opSaltBuf = crypto.randomBytes(16);
    const opHashBuf = crypto.scryptSync(opPassword, opSaltBuf, 64, { N: 16384, r: 8, p: 1 });
    const opUser = await prisma.user.create({
      data: {
        email: opEmail,
        phone: `+9198863${Date.now().toString().slice(-5)}`,
        name: 'Order Operator Inventory RBAC',
        role: 'ORDER_OPERATOR',
        passwordHash: `scrypt:${opSaltBuf.toString('hex')}:${opHashBuf.toString('hex')}`,
        isActive: true,
      },
    });
    try {
      const opAuth = await request.post('/api/admin/auth', {
        data: { account: opEmail, password: opPassword },
      });
      expect(opAuth.status()).toBe(200);
      const opCookie = (opAuth.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1];
      expect(opCookie).toBeTruthy();
      const rbacRes = await request.post('/api/admin/inventory/var-1-24', {
        headers: { Cookie: `nava_admin_session=${opCookie}` },
        data: { availableQty: 99 },
      });
      expect(rbacRes.status()).toBe(403);
    } finally {
      await prisma.user.delete({ where: { id: opUser.id } }).catch(() => {});
    }

    // 18e. /admin/settings full settings controls across focused tabs
    await page.goto('/admin/settings');
    await expect(page.locator('[data-testid="settings-under-review-eta-input"]')).toBeVisible({ timeout: 10000 });
    await page.click('[data-testid="settings-tab-contact"]');
    await expect(page.locator('[data-testid="settings-gst-status-select"]')).toBeVisible();
    await page.click('[data-testid="settings-tab-gifting"]');
    await expect(page.locator('[data-testid="settings-consent-toggle"]')).toBeVisible();
    await page.click('[data-testid="settings-tab-shipping"]');
    await expect(page.locator('[data-testid="settings-lead-time-input"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="settings-cod-otp-threshold-input"]')).toBeVisible();
    await expect(page.locator('[data-testid="settings-return-window-input"]')).toBeVisible();
    await page.fill('[data-testid="settings-lead-time-input"]', '5');
    await page.click('button:has-text("Save Configuration")');
    await expect(page.locator('text=Studio configuration updated successfully.')).toBeVisible({ timeout: 10000 });
    await page.reload();
    await page.click('[data-testid="settings-tab-shipping"]');
    await expect(page.locator('[data-testid="settings-lead-time-input"]')).toHaveValue('5', { timeout: 10000 });
    // Restore lead time to 4
    await page.fill('[data-testid="settings-lead-time-input"]', '4');
    await page.click('button:has-text("Save Configuration")');
    await expect(page.locator('text=Studio configuration updated successfully.')).toBeVisible({ timeout: 10000 });

    // 18f. /admin/audit viewer renders and filters
    await page.goto('/admin/audit');
    await expect(page.locator('[data-testid="admin-audit-table"]')).toBeVisible({ timeout: 10000 });
    await page.selectOption('[data-testid="audit-entity-filter"]', 'Payment');
  });

  test('19. Security headers, noindex directives, admin cookie hardening, and a11y header/contrast semantics', async ({ request, page }) => {
    const adminSecret = process.env.ADMIN_AUTH_SECRET || 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

    // 19a. Public storefront security headers
    const homeRes = await request.get('/');
    expect(homeRes.status()).toBe(200);
    expect(homeRes.headers()['x-frame-options']).toBe('DENY');
    expect(homeRes.headers()['x-content-type-options']).toBe('nosniff');
    expect(homeRes.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin');

    // 19b. Sensitive pages enforce noindex, and /orders enforces no-referrer
    const checkoutRes = await request.get('/checkout');
    expect(checkoutRes.headers()['x-robots-tag']).toContain('noindex');

    const exp = Math.floor(Date.now() / 1000) + 600;
    const sig = crypto.createHmac('sha256', adminSecret).update(`v2:NAV-8821K9M4P7X2:${exp}`).digest('hex');
    const orderRes = await request.get(`/orders/NAV-8821K9M4P7X2?token=v2.${exp}.${sig}`);
    expect(orderRes.status()).toBe(200);
    expect(orderRes.headers()['x-robots-tag']).toContain('noindex');
    expect(orderRes.headers()['referrer-policy']).toBe('no-referrer');

    // 19c. Admin cookie HttpOnly & SameSite=Lax hardening
    const authRes = await request.post('/api/admin/auth', {
      data: { secretKey: adminSecret },
    });
    expect(authRes.status()).toBe(200);
    const setCookieHeader = authRes.headers()['set-cookie'] || '';
    expect(setCookieHeader).toContain('nava_admin_session=');
    expect(setCookieHeader).toMatch(/HttpOnly/i);
    expect(setCookieHeader).toMatch(/SameSite=Lax/i);
    expect(setCookieHeader).toContain('Path=/');

    const adminCookie = setCookieHeader.match(/nava_admin_session=([^;]+)/)?.[1] || '';
    const adminRes = await request.get('/admin/payments', {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
    });
    expect(adminRes.status()).toBe(200);
    expect(adminRes.headers()['x-robots-tag']).toContain('noindex');

    // 19d. Header logo & cart accessible names remain valid
    await page.goto('/');
    const logoLink = page.locator('header a[href="/"]').first();
    await expect(logoLink).toBeVisible();
    await expect(logoLink).toContainText('NAVA CREATIONS');
    await expect(logoLink).toContainText('Bengaluru');
  });

  test('20. Section 1: No claimedUtr fallback on approval, unique verifiedTransactionId (409), reject RBAC (403) + audit log, & late stock exhaustion resolution', async ({
    request,
    page,
  }) => {
    const { PaymentService } = await import('../lib/payment-service');
    PaymentService.resetRegistriesForTesting();

    // 20a. PaymentService.verifyUpiPayment refuses fallback to claimedUtr
    expect(() =>
      PaymentService.verifyUpiPayment({
        orderNumber: 'NAV-TEST-NO-FALLBACK',
        claimedUtr: '412345678901',
        verifiedTransactionId: '',
        amountPaise: 10000,
        verifiedByUserId: 'admin-1',
      })
    ).toThrow(/Invalid verified transaction reference/i);

    const adminCookie = await getAdminCookie(request);

    // 20b. Reusing an already-verified admin bank reference across orders returns 409 Conflict
    const orderARes = await request.post('/api/orders', { data: makeOrderPayload(`${Date.now()}1`) });
    const orderBRes = await request.post('/api/orders', { data: makeOrderPayload(`${Date.now()}2`) });
    expect(orderARes.status()).toBe(201);
    expect(orderBRes.status()).toBe(201);
    const orderANum = (await orderARes.json()).order.orderNumber;
    const orderBNum = (await orderBRes.json()).order.orderNumber;
    const sharedBankRef = `4488${Date.now().toString().slice(-8)}`;

    const approveA = await request.post(`/api/admin/orders/${orderANum}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: sharedBankRef, notes: 'Matched bank line A' },
    });
    expect(approveA.status()).toBe(200);

    const approveBDup = await request.post(`/api/admin/orders/${orderBNum}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: sharedBankRef },
    });
    expect(approveBDup.status()).toBe(409);

    // 20c. ORDER_OPERATOR gets 403 on BOTH approve and reject; reject requires reason & writes complete audit log
    const opEmail = `op.reject.${Date.now()}@nava-creations.internal`;
    const opPassword = 'OperatorPass123!';
    const opSalt = crypto.randomBytes(16);
    const opHash = crypto.scryptSync(opPassword, opSalt, 64, { N: 16384, r: 8, p: 1 });
    const opUser = await prisma.user.create({
      data: {
        email: opEmail,
        phone: `+9198864${Date.now().toString().slice(-5)}`,
        name: 'Operator Reject Test',
        role: 'ORDER_OPERATOR',
        passwordHash: `scrypt:${opSalt.toString('hex')}:${opHash.toString('hex')}`,
        isActive: true,
      },
    });
    try {
      const opAuth = await request.post('/api/admin/auth', { data: { account: opEmail, password: opPassword } });
      const opCookie = (opAuth.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1];
      const opApprove = await request.post(`/api/admin/orders/${orderBNum}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${opCookie}` },
        data: { verifiedTransactionId: `4499${Date.now().toString().slice(-8)}` },
      });
      expect(opApprove.status()).toBe(403);
      const opReject = await request.post(`/api/admin/orders/${orderBNum}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${opCookie}` },
        data: { action: 'REJECT', reason: 'Not settled' },
      });
      expect(opReject.status()).toBe(403);
    } finally {
      await prisma.user.delete({ where: { id: opUser.id } }).catch(() => {});
    }

    const blankReject = await request.post(`/api/admin/orders/${orderBNum}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { action: 'REJECT', reason: '   ' },
    });
    expect(blankReject.status()).toBe(422);

    const validReject = await request.post(`/api/admin/orders/${orderBNum}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { action: 'REJECT', reason: 'Credit missing from ICICI statement', notes: 'Checked 18:00 batch' },
    });
    expect(validReject.status()).toBe(200);
    const orderBDb = await prisma.order.findUnique({ where: { orderNumber: orderBNum } });
    const rejectAudit = await prisma.auditLog.findFirst({
      where: { entity: 'Order', entityId: orderBDb!.id, action: 'PAYMENT_REJECTED' },
      orderBy: { createdAt: 'desc' },
    });
    expect(rejectAudit).toBeTruthy();
    expect((rejectAudit!.newValues as any).rejectedBy).toBeTruthy();
    expect((rejectAudit!.newValues as any).decidedAt).toBeTruthy();
    expect((rejectAudit!.newValues as any).reason).toBe('Credit missing from ICICI statement');

    // 20d. Late/expired approval when stock is exhausted -> 409 STOCK_EXHAUSTED, admin chooses REFUND or BACKORDER without oversell
    const invBefore = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
    const lateOrderCRes = await request.post('/api/orders', { data: makeOrderPayload(`${Date.now()}3`) });
    const lateOrderCNum = (await lateOrderCRes.json()).order.orderNumber;
    const lateOrderCDb = await prisma.order.findUnique({ where: { orderNumber: lateOrderCNum } });

    await prisma.inventoryReservation.updateMany({
      where: { orderId: lateOrderCDb!.id },
      data: { expiresAt: new Date(Date.now() - 20 * 60 * 1000) },
    });
    await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });

    // Zero out stock on var-1-24 after reservation expired
    await prisma.inventoryItem.update({ where: { variantId: 'var-1-24' }, data: { availableQty: 0 } });
    try {
      const refC = `4455${Date.now().toString().slice(-8)}`;
      const noChoiceRes = await request.post(`/api/admin/orders/${lateOrderCNum}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { verifiedTransactionId: refC },
      });
      expect(noChoiceRes.status()).toBe(409);
      const noChoiceJson = await noChoiceRes.json();
      expect(noChoiceJson.code).toBe('STOCK_EXHAUSTED');
      expect(noChoiceJson.requiresResolution).toBe(true);

      const invWhileBlocked = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
      expect(invWhileBlocked!.availableQty).toBe(0);

      // Admin chooses REFUND -> paymentState=refund_pending + PENDING refund created, zero negative stock
      const refundChoiceRes = await request.post(`/api/admin/orders/${lateOrderCNum}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { verifiedTransactionId: refC, lateResolution: 'REFUND', notes: 'Sold out during expiry window' },
      });
      expect(refundChoiceRes.status()).toBe(200);
      const refundChoiceJson = await refundChoiceRes.json();
      expect(refundChoiceJson.order.paymentState).toBe('refund_pending');

      const lateRefundRow = await prisma.refund.findFirst({ where: { orderId: lateOrderCDb!.id } });
      expect(lateRefundRow).toBeTruthy();
      expect(lateRefundRow!.status).toBe('PENDING');

      const invAfterRefund = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
      expect(invAfterRefund!.availableQty).toBe(0);

      // Admin UI modal test on another expired out-of-stock order choosing BACKORDER
      await prisma.inventoryItem.update({ where: { variantId: 'var-1-24' }, data: { availableQty: 2 } });
      const lateOrderDRes = await request.post('/api/orders', { data: makeOrderPayload(`${Date.now()}4`) });
      const lateOrderDNum = (await lateOrderDRes.json()).order.orderNumber;
      const lateOrderDDb = await prisma.order.findUnique({ where: { orderNumber: lateOrderDNum } });
      await prisma.inventoryReservation.updateMany({
        where: { orderId: lateOrderDDb!.id },
        data: { expiresAt: new Date(Date.now() - 20 * 60 * 1000) },
      });
      await request.post('/api/cron/release-reservations', {
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      });
      await prisma.order.update({
        where: { id: lateOrderDDb!.id },
        data: { paymentState: 'paid_late' },
      });
      await prisma.inventoryItem.update({ where: { variantId: 'var-1-24' }, data: { availableQty: 0 } });

      await page.context().addCookies([
        { name: 'nava_admin_session', value: adminCookie, domain: '127.0.0.1', path: '/' },
      ]);
      await page.goto('/admin/payments');
      await page.click(`[data-testid="approve-payment-btn-${lateOrderDNum}"]`);
      const refD = `4466${Date.now().toString().slice(-8)}`;
      await page.fill('[data-testid="approve-bank-ref-input"]', refD);
      await page.click('[data-testid="confirm-review-decision-btn"]');
      await expect(page.locator('[data-testid="resolve-late-backorder-btn"]')).toBeVisible({ timeout: 10000 });
      await page.click('[data-testid="resolve-late-backorder-btn"]');
      await expect(page.locator(`[data-testid="review-row-${lateOrderDNum}"]`)).toHaveCount(0, { timeout: 10000 });

      const invAfterBackorder = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
      expect(invAfterBackorder!.availableQty).toBe(0);
    } finally {
      if (invBefore) {
        await prisma.inventoryItem.update({
          where: { variantId: 'var-1-24' },
          data: { availableQty: invBefore.availableQty, reservedQty: invBefore.reservedQty },
        });
      }
    }
  });

  test('21. Section 3: Refund stays refund_pending at creation, requires bank ref on completion, shows honest customer copy, & reverses credited cashback', async ({
    request,
    page,
    context,
  }) => {
    const suffix = Date.now().toString();
    const custEmail = `sec3_refund_${suffix}@example.in`;
    const custPhone = `+9198867${suffix.slice(-5)}`;
    const { sessionCookie: custCookie } = await registerAndVerifyCustomerApi(request, prisma, {
      name: 'Refund Honest Patron',
      email: custEmail,
      phone: custPhone,
      password: 'Password123!',
    });

    const createRes = await request.post('/api/orders', {
      headers: { Cookie: `nava_customer_session=${custCookie}` },
      data: makeOrderPayload(`${suffix}8`),
    });
    expect(createRes.status()).toBe(201);
    const ord = (await createRes.json()).order;

    const adminCookie = await getAdminCookie(request);
    const utr = `4611${suffix.slice(-8)}`;
    const approveRes = await request.post(`/api/admin/orders/${ord.orderNumber}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: utr },
    });
    expect(approveRes.status()).toBe(200);

    // Move order to DELIVERED past returnWindowDays so cashback is credited before refund completion
    await prisma.order.update({
      where: { orderNumber: ord.orderNumber },
      data: { status: 'DELIVERED', paymentState: 'delivered', updatedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) },
    });
    await prisma.auditLog.create({
      data: {
        entity: 'Order',
        entityId: ord.id,
        action: 'ORDER_DELIVERED',
        newValues: { deliveredAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString() },
      },
    });
    await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });

    const walletBeforeRefund = await (
      await request.get('/api/customer/wallet', { headers: { Cookie: `nava_customer_session=${custCookie}` } })
    ).json();
    expect(walletBeforeRefund.wallet.transactions.some((t: any) => t.orderNumber === ord.orderNumber && t.type === 'CREDIT')).toBe(true);

    // Initiate refund (even passing bankTransactionRef on creation must stay PENDING / refund_pending)
    const reqRefundRes = await request.post(`/api/admin/orders/${ord.orderNumber}/refund`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { amountPaise: ord.totalPaise, reason: 'Quality exchange refund', bankTransactionRef: 'SHOULD-NOT-SETTLE-YET' },
    });
    expect(reqRefundRes.status()).toBe(201);
    const reqRefundData = await reqRefundRes.json();
    expect(reqRefundData.refund.status).toBe('PENDING');

    const pendingOrderDb = await prisma.order.findUnique({ where: { orderNumber: ord.orderNumber } });
    expect(pendingOrderDb!.paymentState).toBe('refund_pending');

    await context.clearCookies();
    await context.addCookies([
      { name: 'nava_customer_session', value: custCookie, domain: '127.0.0.1', path: '/' },
    ]);
    await page.goto(`/orders/${ord.orderNumber}`);
    const pendingBanner = page.locator('[data-testid="order-refund-status-banner"]');
    await expect(pendingBanner).toContainText(/Refund Initiated/i);
    await expect(pendingBanner).not.toContainText(/Refund Completed/i);
    await expect(page.locator('body')).not.toContainText(/Refund Processed/i);

    // Completion without bank ref is rejected (422)
    const noRefSettle = await request.post(`/api/admin/orders/${ord.orderNumber}/refund`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { action: 'RECORD_SETTLEMENT', refundId: reqRefundData.refund.id, bankTransactionRef: '' },
    });
    expect(noRefSettle.status()).toBe(422);

    // Completion WITH bank ref transitions to refunded, shows Refund Completed + masked ref, & reverses cashback
    const settleRes = await request.post(`/api/admin/orders/${ord.orderNumber}/refund`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { action: 'RECORD_SETTLEMENT', refundId: reqRefundData.refund.id, bankTransactionRef: 'IMPS-994422' },
    });
    expect(settleRes.status()).toBe(200);
    expect((await settleRes.json()).refund.status).toBe('PROCESSED');

    await page.reload();
    await expect(pendingBanner).toContainText('Refund Completed');
    await expect(pendingBanner).toContainText('••••4422');

    const walletAfterRefund = await (
      await request.get('/api/customer/wallet', { headers: { Cookie: `nava_customer_session=${custCookie}` } })
    ).json();
    expect(
      walletAfterRefund.wallet.transactions.some(
        (t: any) => t.orderNumber === ord.orderNumber && t.type === 'DEBIT' && t.reason === 'CASHBACK_REVERSAL'
      )
    ).toBe(true);
  });

  test('22. Section 4: Content-bound order idempotency (parallel identical -> 1 order; changed cart -> 2nd order; UI double-click -> 1 order)', async ({
    request,
    page,
  }) => {
    const suffix = Date.now().toString();
    const browserKey = `browser_idem_${suffix}`;
    const payloadOne = makeOrderPayload(`${suffix}1`);

    // 22a. Parallel identical requests with same Idempotency-Key create only ONE order
    const [p1, p2] = await Promise.all([
      request.post('/api/orders', { headers: { 'Idempotency-Key': browserKey }, data: payloadOne }),
      request.post('/api/orders', { headers: { 'Idempotency-Key': browserKey }, data: payloadOne }),
    ]);
    expect(p1.status()).toBe(201);
    expect(p2.status()).toBe(201);
    const ord1 = (await p1.json()).order;
    const ord2 = (await p2.json()).order;
    expect(ord2.orderNumber).toBe(ord1.orderNumber);

    // 22b. Changing cart quantity/items under the SAME browser key produces a distinct new order
    const payloadChangedCart = {
      ...payloadOne,
      items: [{ variantId: 'var-1-24', quantity: 2 }],
    };
    const p3 = await request.post('/api/orders', {
      headers: { 'Idempotency-Key': browserKey },
      data: payloadChangedCart,
    });
    expect(p3.status()).toBe(201);
    const ord3 = (await p3.json()).order;
    expect(ord3.orderNumber).not.toBe(ord1.orderNumber);

    // 22c. UI double-click on Pay button creates exactly 1 order
    await page.goto(`/products/nava-1-rupee-upi-trial-bangle?testToken=${createProductTestToken('nava-1-rupee-upi-trial-bangle')}`);
    await page.locator('button:has-text("Add to Bag")').first().click();
    await expect(page.locator('text=Piece added to your shopping bag!').first()).toBeVisible({ timeout: 10000 });
    await page.goto('/checkout');
    await page.fill('input[name="name"]', 'Double Click Tester');
    const dblPhone = `98868${suffix.slice(-5)}`;
    await page.fill('input[name="phone"]', dblPhone);
    await page.fill('input[name="postalCode"]', '560038');
    await page.fill('input[name="addressLine1"]', '22 Double Click Avenue');
    await page.fill('input[name="city"]', 'Bengaluru');

    const submitBtn = page.locator('[data-testid="checkout-submit-btn"]');
    await expect(submitBtn).toBeVisible({ timeout: 10000 });
    await submitBtn.dblclick();
    await expect(page).toHaveURL(/\/orders\/NAV-/, { timeout: 15000 });

    const createdForDbl = await prisma.order.findMany({
      where: {
        shippingAddress: { path: ['name'], equals: 'Double Click Tester' },
      },
    });
    expect(createdForDbl.length).toBe(1);
  });

  test('23. Section 5: wallet_ledger concurrency (parallel duplicate credit -> 1 row, parallel overspend debit -> blocked, 2x cron -> 1 cashback, 2x cancel reversal -> 1 debit)', async ({
    request,
  }) => {
    const { WalletService } = await import('../lib/wallet-service');
    const suffix = Date.now().toString();
    const custEmail = `sec5_wallet_${suffix}@example.in`;
    const custPhone = `+9198869${suffix.slice(-5)}`;

    const { sessionCookie: custCookie, user: verifiedWalletUser } = await registerAndVerifyCustomerApi(
      request,
      prisma,
      {
        name: 'Wallet Concurrency Patron',
        email: custEmail,
        phone: custPhone,
        password: 'Password123!',
      }
    );
    const cid = verifiedWalletUser.id;

    // Seed initial wallet welcome bonus via summary call
    const initSummary = await WalletService.getWalletSummary(cid);
    expect(initSummary.balancePaise).toBe(15000);

    // 23a. Two simultaneous credits with the same idempotencyKey create exactly ONE row
    const sameCreditKey = `conc_credit_${suffix}`;
    const [c1, c2] = await Promise.all([
      WalletService.creditWallet({
        customerId: cid,
        amountPaise: 5000,
        reason: 'MANUAL_CREDIT',
        description: 'Concurrent credit check',
        idempotencyKey: sameCreditKey,
      }),
      WalletService.creditWallet({
        customerId: cid,
        amountPaise: 5000,
        reason: 'MANUAL_CREDIT',
        description: 'Concurrent credit check',
        idempotencyKey: sameCreditKey,
      }),
    ]);
    expect(c1.id).toBe(c2.id);
    const creditRows = await prisma.walletLedger.findMany({ where: { idempotencyKey: sameCreditKey } });
    expect(creditRows.length).toBe(1);

    // Balance is now 20000 paise (15000 welcome + 5000 credit)
    // 23b. Two simultaneous debits of 15000 paise each -> ONLY 1 succeeds, 2nd fails, balance never drops below 0
    const debitResults = await Promise.allSettled([
      WalletService.debitWallet({ customerId: cid, amountPaise: 15000, reason: 'ORDER_REDEMPTION', orderNumber: `CONC-A-${suffix}` }),
      WalletService.debitWallet({ customerId: cid, amountPaise: 15000, reason: 'ORDER_REDEMPTION', orderNumber: `CONC-B-${suffix}` }),
    ]);
    const fulfilledDebits = debitResults.filter((r) => r.status === 'fulfilled');
    const rejectedDebits = debitResults.filter((r) => r.status === 'rejected');
    expect(fulfilledDebits.length).toBe(1);
    expect(rejectedDebits.length).toBe(1);

    const balAfterRace = await WalletService.getWalletSummary(cid);
    expect(balAfterRace.balancePaise).toBe(5000);

    // 23c. Delivered order + cron run twice -> cashback credited ONCE; cancel reversal run twice -> reversed ONCE
    const orderRes = await request.post('/api/orders', {
      headers: { Cookie: `nava_customer_session=${custCookie}` },
      data: makeOrderPayload(`${suffix}9`),
    });
    expect(orderRes.status()).toBe(201);
    const ord = (await orderRes.json()).order;
    const adminCookie = await getAdminCookie(request);
    await request.post(`/api/admin/orders/${ord.orderNumber}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: `4711${suffix.slice(-8)}` },
    });

    await prisma.order.update({
      where: { orderNumber: ord.orderNumber },
      data: { status: 'DELIVERED', paymentState: 'delivered', updatedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) },
    });
    await prisma.auditLog.create({
      data: {
        entity: 'Order',
        entityId: ord.id,
        action: 'ORDER_DELIVERED',
        newValues: { deliveredAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString() },
      },
    });

    // Run cron twice simultaneously/sequentially
    await Promise.all([
      request.post('/api/cron/release-reservations', { headers: { Authorization: `Bearer ${CRON_SECRET}` } }),
      request.post('/api/cron/release-reservations', { headers: { Authorization: `Bearer ${CRON_SECRET}` } }),
    ]);

    const cashbackRows = await prisma.walletLedger.findMany({
      where: { customerId: cid, orderReference: ord.orderNumber, direction: 'CREDIT', reason: 'ORDER_CASHBACK' },
    });
    expect(cashbackRows.length).toBe(1);

    // Concurrent reversal on cancel applies exactly ONCE
    const [r1, r2] = await Promise.all([
      WalletService.reverseOrderRewards(ord.orderNumber, 'ORDER_CANCELLED'),
      WalletService.reverseOrderRewards(ord.orderNumber, 'ORDER_CANCELLED'),
    ]);
    expect(r1 + r2).toBeGreaterThanOrEqual(1);
    const revRows = await prisma.walletLedger.findMany({
      where: { customerId: cid, orderReference: ord.orderNumber, direction: 'DEBIT', reason: 'CASHBACK_REVERSAL' },
    });
    expect(revRows.length).toBe(cashbackRows.length + 1); // cashback + milestone reversal (since order total >= 3499) -> 1 per credit row!
  });

  test('24. Section 6: OTP 5-attempt lockout, 5m expiry, per-order/per-phone rate limits, timing parity, signed link binding, & scoped HttpOnly cookies', async ({
    request,
    page,
    context,
  }) => {
    const suffix = Date.now().toString();
    const orderRes = await request.post('/api/orders', {
      data: makeOrderPayload(`${suffix}241`),
    });
    expect(orderRes.status()).toBe(201);
    const created = await orderRes.json();
    const orderNumber = created.order.orderNumber;

    // 24a. Checkout cookies MUST be HttpOnly, SameSite=Lax, order-scoped Path, and Secure in production
    const rawSetCookie = orderRes.headers()['set-cookie'] || '';
    expect(rawSetCookie).toContain(`nava_order_${orderNumber}=`);
    expect(rawSetCookie).toContain(`nava_order_view_${orderNumber}=`);
    expect(rawSetCookie.toLowerCase()).toContain('httponly');
    expect(rawSetCookie.toLowerCase()).toContain('samesite=lax');
    expect(rawSetCookie).toContain(`Path=/orders/${orderNumber}`);
    expect(rawSetCookie).toContain(`Path=/api/orders/${orderNumber}`);
    expect(rawSetCookie.toLowerCase()).toContain('secure');

    const dbOrder = await prisma.order.findUnique({ where: { orderNumber } });
    const phone = dbOrder.shippingAddress.phone;
    const email = dbOrder.shippingAddress.email;

    // 24b. OTP issuance: 5-minute TTL, hashed storage (never raw OTP logged or returned)
    const send1 = await request.post(`/api/orders/${orderNumber}/otp`, {
      data: { action: 'send', contact: phone },
    });
    expect(send1.status()).toBe(200);
    const send1Text = await send1.text();
    expect(send1Text).not.toMatch(/\b\d{6}\b/);

    const issuedOtp = await prisma.otpVerification.findFirst({
      where: { orderId: dbOrder.id, purpose: 'ORDER_ACCESS', usedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    expect(issuedOtp).toBeTruthy();
    expect(issuedOtp.codeHash).toMatch(/^[a-f0-9]{64}$/);
    const ttlMs = issuedOtp.expiresAt.getTime() - issuedOtp.createdAt.getTime();
    expect(ttlMs).toBeGreaterThanOrEqual(4 * 60 * 1000);
    expect(ttlMs).toBeLessThanOrEqual(5 * 60 * 1000 + 2000);

    // 24c. 5-minute OTP expiry check: expired OTP must fail verification (401)
    const expiredOtpCode = '318492';
    const expiredHash = crypto
      .createHmac('sha256', SIGNING_SECRET)
      .update(`ORDER_ACCESS:${orderNumber.toLowerCase()}:${email.toLowerCase()}:${expiredOtpCode}`)
      .digest('hex');
    await prisma.otpVerification.create({
      data: {
        identifier: `${orderNumber.toLowerCase()}:${email.toLowerCase()}`,
        orderId: dbOrder.id,
        purpose: 'ORDER_ACCESS',
        codeHash: expiredHash,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const expiredVerifyRes = await request.post(`/api/orders/${orderNumber}/otp`, {
      data: { action: 'verify', contact: email, otp: expiredOtpCode },
    });
    expect(expiredVerifyRes.status()).toBe(401);

    // 24d. 5-attempt lockout: 5 wrong tries -> 401; 6th try (even with valid code) -> 429
    const validLockCode = '649281';
    const validLockHash = crypto
      .createHmac('sha256', SIGNING_SECRET)
      .update(`ORDER_ACCESS:${orderNumber.toLowerCase()}:${email.toLowerCase()}:${validLockCode}`)
      .digest('hex');
    await prisma.otpVerification.updateMany({
      where: { identifier: `${orderNumber.toLowerCase()}:${email.toLowerCase()}`, purpose: 'ORDER_ACCESS', usedAt: null },
      data: { usedAt: new Date() },
    });
    await prisma.otpVerification.create({
      data: {
        identifier: `${orderNumber.toLowerCase()}:${email.toLowerCase()}`,
        orderId: dbOrder.id,
        purpose: 'ORDER_ACCESS',
        codeHash: validLockHash,
        attempts: 0,
        maxAttempts: 5,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
    });
    for (let i = 0; i < 5; i++) {
      const badTry = await request.post(`/api/orders/${orderNumber}/otp`, {
        data: { action: 'verify', contact: email, otp: `99999${i}` },
      });
      expect(badTry.status()).toBe(401);
    }
    const lockedTry = await request.post(`/api/orders/${orderNumber}/otp`, {
      data: { action: 'verify', contact: email, otp: validLockCode },
    });
    expect(lockedTry.status()).toBe(429);

    // 24e. Known vs Unknown order: identical JSON response, comparable timing, & identical 429 threshold per order
    const orderBRes = await request.post('/api/orders', {
      data: makeOrderPayload(`${suffix}242`),
    });
    const orderBNum = (await orderBRes.json()).order.orderNumber;
    const orderBDb = await prisma.order.findUnique({ where: { orderNumber: orderBNum } });
    const unknownOrderNum = `NAV-2026-${suffix.slice(-6)}99`;

    const knownTimings: number[] = [];
    const unknownTimings: number[] = [];
    const knownBodies: string[] = [];
    const unknownBodies: string[] = [];

    for (let i = 0; i < 5; i++) {
      const t0 = Date.now();
      const rk = await request.post(`/api/orders/${orderBNum}/otp`, {
        data: { action: 'send', contact: i % 2 === 0 ? orderBDb.shippingAddress.email : `alt${i}_${suffix}@example.in` },
      });
      knownTimings.push(Date.now() - t0);
      expect(rk.status()).toBe(200);
      knownBodies.push(await rk.text());

      const t1 = Date.now();
      const ru = await request.post(`/api/orders/${unknownOrderNum}/otp`, {
        data: { action: 'send', contact: `unknown_${i}_${suffix}@example.in` },
      });
      unknownTimings.push(Date.now() - t1);
      expect(ru.status()).toBe(200);
      unknownBodies.push(await ru.text());
    }
    expect(knownBodies[0]).toBe(unknownBodies[0]);
    const avgKnown = knownTimings.reduce((a, b) => a + b, 0) / knownTimings.length;
    const avgUnknown = unknownTimings.reduce((a, b) => a + b, 0) / unknownTimings.length;
    expect(Math.abs(avgKnown - avgUnknown)).toBeLessThan(500);

    // 6th send per order MUST return 429 identically for both known & unknown orders
    const orderBLimit6 = await request.post(`/api/orders/${orderBNum}/otp`, {
      data: { action: 'send', contact: `sixth_${suffix}@example.in` },
    });
    const unknownLimit6 = await request.post(`/api/orders/${unknownOrderNum}/otp`, {
      data: { action: 'send', contact: `sixth_u_${suffix}@example.in` },
    });
    expect(orderBLimit6.status()).toBe(429);
    expect(unknownLimit6.status()).toBe(429);

    // 24f. Per-phone send rate limit across distinct order numbers (5 allowed -> 6th blocked 429)
    const testPhone = `+9198451${suffix.slice(-5)}`;
    for (let i = 0; i < 5; i++) {
      const pr = await request.post(`/api/orders/NAV-2026-PH${i}${suffix.slice(-4)}/otp`, {
        data: { action: 'send', contact: testPhone },
      });
      expect(pr.status()).toBe(200);
    }
    const phone6 = await request.post(`/api/orders/NAV-2026-PH6${suffix.slice(-4)}/otp`, {
      data: { action: 'send', contact: `0${testPhone.replace('+91', '')}` },
    });
    expect(phone6.status()).toBe(429);

    // 24g. Signed link bound to order, expiring, & tamper-fails
    await context.clearCookies();
    const expFuture = Math.floor(Date.now() / 1000) + 600;
    const expPast = Math.floor(Date.now() / 1000) - 60;
    const sigOrderA = crypto.createHmac('sha256', SIGNING_SECRET).update(`v2:${orderNumber}:${expFuture}`).digest('hex');
    const sigExpiredA = crypto.createHmac('sha256', SIGNING_SECRET).update(`v2:${orderNumber}:${expPast}`).digest('hex');
    const sigTamperedA = `${sigOrderA.slice(0, 60)}ffff`;

    // Wrong order binding -> rejected
    await page.goto(`/orders/${orderBNum}?token=v2.${expFuture}.${sigOrderA}`);
    await expect(page.locator('[data-testid="order-access-gate"]')).toBeVisible();

    // Expired token -> rejected
    await page.goto(`/orders/${orderNumber}?token=v2.${expPast}.${sigExpiredA}`);
    await expect(page.locator('[data-testid="order-access-gate"]')).toBeVisible();

    // Tampered signature -> rejected
    await page.goto(`/orders/${orderNumber}?token=v2.${expFuture}.${sigTamperedA}`);
    await expect(page.locator('[data-testid="order-access-gate"]')).toBeVisible();

    // Valid token for orderA -> unlocks
    await page.goto(`/orders/${orderNumber}?token=v2.${expFuture}.${sigOrderA}`);
    await expect(page.locator('[data-testid="order-access-gate"]')).toHaveCount(0);
  });

  test('25. Section 6: Non-localhost referral URL, email/phone self-referral block, post-delivery return-window cashback + return reversal, & QR expiry stock release vs under_review 24h pause', async ({
    request,
    page,
    context,
  }) => {
    const suffix = Date.now().toString();

    // 25a. Referral URL uses NEXT_PUBLIC_SITE_URL (never localhost)
    const exp = Math.floor(Date.now() / 1000) + 600;
    const refCustEmail = `ref_owner_${suffix}@example.in`;
    const refCustPhone = `+9198452${suffix.slice(-5)}`;
    const { sessionCookie: ownerCookie } = await registerAndVerifyCustomerApi(request, prisma, {
      name: 'Referrer Owner',
      email: refCustEmail,
      phone: refCustPhone,
      password: 'Password123!',
    });

    const ownerWalletRes = await request.get('/api/customer/wallet', {
      headers: { Cookie: `nava_customer_session=${ownerCookie}` },
    });
    expect(ownerWalletRes.status()).toBe(200);
    const ownerWallet = (await ownerWalletRes.json()).wallet;
    expect(ownerWallet.referralUrl).toContain('https://navacreations.com');
    expect(ownerWallet.referralUrl).not.toContain('localhost');
    expect(ownerWallet.referralUrl).not.toContain('127.0.0.1');

    // Public registration with an existing account's normalized phone must NOT create/takeover an account
    const altEmail = `ref_alt_${suffix}@example.in`;
    const regDupPhone = await request.post('/api/auth/register', {
      data: {
        name: 'Same Phone Alt',
        email: altEmail,
        phone: `0${refCustPhone.replace('+91', '')}`,
        password: 'Password123!',
      },
    });
    expect(regDupPhone.status()).toBe(201);
    expect(regDupPhone.headers()['set-cookie']).toBeUndefined();
    expect(await prisma.user.findUnique({ where: { email: altEmail } })).toBeNull();

    // Also verify WalletService blocks self-referral across matching normalized phone on separate DB users
    const { issueCustomerSession } = await import('../lib/customer-auth');
    const altUser = await prisma.user.create({
      data: {
        name: 'Same Phone Alt',
        email: altEmail,
        phone: `0${refCustPhone.replace('+91', '')}`,
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    const dupPhoneSess = await issueCustomerSession(altUser.id);

    const selfRefRes = await request.post('/api/customer/wallet/redeem-referral', {
      headers: { Cookie: `nava_customer_session=${dupPhoneSess.sessionToken}` },
      data: { code: ownerWallet.referralCode },
    });
    expect(selfRefRes.status()).toBeGreaterThanOrEqual(400);
    expect(selfRefRes.status()).toBeLessThan(500);

    // 25b. Post-delivery + return window cashback timing & return reversal
    const buyerEmail = `cashback_buyer_${suffix}@example.in`;
    const buyerPhone = `+9198453${suffix.slice(-5)}`;
    const { sessionCookie: buyerCookie } = await registerAndVerifyCustomerApi(request, prisma, {
      name: 'Cashback Buyer',
      email: buyerEmail,
      phone: buyerPhone,
      password: 'Password123!',
    });
    const buyerSummary = await (
      await request.get('/api/customer/wallet', { headers: { Cookie: `nava_customer_session=${buyerCookie}` } })
    ).json();
    const buyerId = buyerSummary.wallet.customerId;

    const paidOrderRes = await request.post('/api/orders', {
      headers: { Cookie: `nava_customer_session=${buyerCookie}` },
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Cashback Buyer', phone: buyerPhone, email: buyerEmail },
        shippingAddress: {
          name: 'Cashback Buyer',
          phone: buyerPhone,
          email: buyerEmail,
          addressLine1: '21, Koramangala 4th Block',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560034',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(paidOrderRes.status()).toBe(201);
    const paidOrd = (await paidOrderRes.json()).order;
    const adminCookie = await getAdminCookie(request);

    // Verify payment first (V3 Section 2 hides referral-share-card until payment is verified)
    const verifyPaidRes = await request.post(`/api/admin/orders/${paidOrd.orderNumber}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: `4788${suffix.slice(-8)}` },
    });
    expect(verifyPaidRes.status()).toBe(200);

    // Check /orders/[orderNumber] UI referral URL shows NEXT_PUBLIC_SITE_URL (no localhost)
    const sigPaid = crypto.createHmac('sha256', SIGNING_SECRET).update(`v2:${paidOrd.orderNumber}:${exp}`).digest('hex');
    await context.clearCookies();
    await page.goto(`/orders/${paidOrd.orderNumber}?token=v2.${exp}.${sigPaid}`);
    const orderDetailRefText = await page.locator('[data-testid="referral-share-card"]').textContent();
    expect(orderDetailRefText).toContain('https://navacreations.com/shop?ref=');
    expect(orderDetailRefText).not.toContain('localhost');

    // Mark DELIVERED right now (within return window!) -> cron must NOT credit cashback yet
    await prisma.order.update({
      where: { orderNumber: paidOrd.orderNumber },
      data: { status: 'DELIVERED', paymentState: 'delivered', updatedAt: new Date() },
    });
    await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    const earlyCb = await prisma.walletLedger.findFirst({
      where: { customerId: buyerId, orderReference: paidOrd.orderNumber, direction: 'CREDIT', reason: 'ORDER_CASHBACK' },
    });
    expect(earlyCb).toBeNull();

    // Advance past returnWindowDays -> cron credits cashback in wallet_ledger
    await prisma.order.update({
      where: { orderNumber: paidOrd.orderNumber },
      data: { updatedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000) },
    });
    await prisma.auditLog.create({
      data: {
        entity: 'Order',
        entityId: paidOrd.id,
        action: 'ORDER_DELIVERED',
        newValues: { deliveredAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString() },
      },
    });
    await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    const matureCb = await prisma.walletLedger.findFirst({
      where: { customerId: buyerId, orderReference: paidOrd.orderNumber, direction: 'CREDIT', reason: 'ORDER_CASHBACK' },
    });
    expect(matureCb).toBeTruthy();

    // Customer requests return -> credited cashback is REVERSED in wallet_ledger
    const retRes = await request.post(`/api/orders/${paidOrd.orderNumber}/return-request`, {
      headers: { Cookie: `nava_customer_session=${buyerCookie}` },
      data: { reason: 'Wrong size fit', notes: 'Need 2.6', requestedSize: '2.6' },
    });
    expect(retRes.status()).toBe(201);
    const reversedRow = await prisma.walletLedger.findFirst({
      where: { customerId: buyerId, orderReference: paidOrd.orderNumber, direction: 'DEBIT', reason: 'CASHBACK_REVERSAL' },
    });
    expect(reversedRow).toBeTruthy();

    // 25c. QR expiry releases held InventoryItem stock vs under_review pauses expiry up to 24h cap
    const stockBefore = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
    const expOrdRes = await request.post('/api/orders', { data: makeOrderPayload(`${suffix}253`) });
    const expOrdNum = (await expOrdRes.json()).order.orderNumber;
    const expDb = await prisma.order.findUnique({ where: { orderNumber: expOrdNum } });
    const stockHeld = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
    expect(stockHeld.availableQty).toBe(stockBefore.availableQty - 1);
    expect(stockHeld.reservedQty).toBe(stockBefore.reservedQty + 1);

    await prisma.inventoryReservation.updateMany({
      where: { orderId: expDb.id },
      data: { expiresAt: new Date(Date.now() - 20 * 60 * 1000) },
    });
    await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    const stockAfterRelease = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
    const expDbAfter = await prisma.order.findUnique({ where: { id: expDb.id } });
    expect(expDbAfter.paymentState).toBe('expired');
    expect(stockAfterRelease.availableQty).toBe(stockBefore.availableQty);
    expect(stockAfterRelease.reservedQty).toBe(stockBefore.reservedQty);

    // under_review order pauses 15m expiry while within 24h cap
    const pauseOrdRes = await request.post('/api/orders', { data: makeOrderPayload(`${suffix}254`) });
    const pauseOrdNum = (await pauseOrdRes.json()).order.orderNumber;
    await request.post(`/api/orders/${pauseOrdNum}/submit-utr`, {
      data: { claimedUtr: `4899${suffix.slice(-8)}` },
    });
    const pauseDb = await prisma.order.findUnique({ where: { orderNumber: pauseOrdNum } });
    await prisma.inventoryReservation.updateMany({
      where: { orderId: pauseDb.id },
      data: { expiresAt: new Date(Date.now() - 30 * 60 * 1000) },
    });
    await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    const pauseDbAfter = await prisma.order.findUnique({ where: { id: pauseDb.id } });
    expect(pauseDbAfter.paymentState).toBe('under_review');
  });

  test('26. Section 10: Production bundle excludes test credentials, validateEnvironment rejects missing/weak/localhost env, and create-admin guards nava_gateb_test', async () => {
    const { spawnSync } = require('node:child_process');
    const { validateEnvironment } = require('../lib/env-validator');

    // 26a. Verify zero Admin@Nava2026!, Password123!, or @nava-creations.internal in compiled .next JS bundles
    const nextDir = path.resolve(__dirname, '..', '.next');
    const scanDirs = [path.join(nextDir, 'server'), path.join(nextDir, 'static')];
    const forbidden = ['Admin@Nava2026!', 'Password123!', '@nava-creations.internal'];

    function collectJs(dir: string, list: string[] = []): string[] {
      if (!fs.existsSync(dir)) return list;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) collectJs(p, list);
        else if (e.name.endsWith('.js')) list.push(p);
      }
      return list;
    }

    for (const root of scanDirs) {
      for (const file of collectJs(root)) {
        const content = fs.readFileSync(file, 'utf8');
        for (const str of forbidden) {
          expect(content.includes(str), `Found "${str}" in production bundle ${file}`).toBe(false);
        }
      }
    }

    // 26b. validateEnvironment rejects missing SESSION_SIGNING_SECRET, UPI_WEBHOOK_SECRET, or localhost NEXT_PUBLIC_SITE_URL in production
    const baseProdEnv = {
      NODE_ENV: 'production',
      ADMIN_AUTH_SECRET: 'prod_sec_admin_9f8e7d6c5b4a32109f8e7d6c5b4a3210',
      SESSION_SIGNING_SECRET: 'prod_sec_sign_7e6d5c4b3a2910879e8d7c6b5a493827',
      UPI_WEBHOOK_SECRET: 'prod_sec_hook_5c4b3a2910879e8d7c6b5a4938271605',
      CRON_SECRET: 'prod_sec_cron_1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d',
      NEXT_PUBLIC_SITE_URL: 'https://navacreations.com',
      DATABASE_URL: 'postgresql://nava_app:pass@127.0.0.1:5432/nava_prod',
    };

    expect(validateEnvironment(baseProdEnv).isValid).toBe(true);
    expect(validateEnvironment({ ...baseProdEnv, SESSION_SIGNING_SECRET: undefined }).isValid).toBe(false);
    expect(validateEnvironment({ ...baseProdEnv, UPI_WEBHOOK_SECRET: 'short' }).isValid).toBe(false);
    expect(validateEnvironment({ ...baseProdEnv, NEXT_PUBLIC_SITE_URL: 'http://localhost:3000' }).isValid).toBe(false);
    expect(validateEnvironment({ ...baseProdEnv, NEXT_PUBLIC_SITE_URL: '' }).isValid).toBe(false);

    // 26c. scripts/create-admin.js refuses nava_gateb_test unless --allow-test-db is explicitly passed
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const guardRun = spawnSync('node', ['scripts/create-admin.js', '--email', 'realowner@navacreations.com', '--password', 'StrongProdPass!9921', '--role', 'SUPER_ADMIN'], {
      cwd: repoRoot,
      env: { ...process.env, DIRECT_URL: 'postgresql://user:pass@127.0.0.1:5432/nava_gateb_test' },
      encoding: 'utf8',
    });
    expect(guardRun.status).not.toBe(0);
    expect(`${guardRun.stdout}\n${guardRun.stderr}`).toContain('nava_gateb_test');
  });
});
