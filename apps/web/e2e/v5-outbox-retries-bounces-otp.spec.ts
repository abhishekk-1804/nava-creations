import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import {
  verifyResendSvixSignature,
  verifyBrevoWebhookSignature,
} from '../lib/email-webhook-auth';
import { NotificationService } from '../lib/notification-service';
import { cleanupTestOrders } from './helpers/cleanup';

// Load isolated test DB environment safely
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadEnvTest, verifyTestDatabaseSafeguards } = require(path.resolve(__dirname, '../../../scripts/test-db-guard'));
verifyTestDatabaseSafeguards();
Object.assign(process.env, loadEnvTest());

const prisma = new PrismaClient();
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || '';
const CRON_SECRET = process.env.CRON_SECRET || '';
const RESEND_WEBHOOK_SECRET = process.env.RESEND_WEBHOOK_SECRET || '';
const BREVO_WEBHOOK_SECRET = process.env.BREVO_WEBHOOK_SECRET || '';

async function getAdminCookie(request: import('@playwright/test').APIRequestContext): Promise<string> {
  const res = await request.post(`${BASE}/api/admin/auth`, {
    data: { secretKey: ADMIN_SECRET },
  });
  expect(res.status()).toBe(200);
  const m = /nava_admin_session=([^;]+)/.exec(res.headers()['set-cookie'] || '');
  expect(m?.[1]).toBeTruthy();
  return m![1] as string;
}

function signResendSvixPayload(rawBody: string, secret: string, tsSeconds?: number) {
  const svixId = `msg_${crypto.randomBytes(6).toString('hex')}`;
  const svixTimestamp = String(tsSeconds ?? Math.floor(Date.now() / 1000));
  const rawKey = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const sig = crypto
    .createHmac('sha256', Buffer.from(rawKey, 'base64'))
    .update(`${svixId}.${svixTimestamp}.${rawBody}`, 'utf8')
    .digest('base64');
  return {
    'svix-id': svixId,
    'svix-timestamp': svixTimestamp,
    'svix-signature': `v1,${sig}`,
  };
}

test.describe('V5 Part B: Transactional Outbox, Retries, Stale Suppression, PDF Attachments, Bounce Webhook & Email OTP', () => {
  const createdOrderNumbers: string[] = [];
  const suppressedEmailsToClean: string[] = [];
  const stockToRestore: Array<{ variantId: string; availableQty: number }> = [];

  test.afterAll(async () => {
    await cleanupTestOrders(createdOrderNumbers);
    for (const s of stockToRestore) {
      await prisma.inventoryItem
        .update({ where: { variantId: s.variantId }, data: { availableQty: s.availableQty } })
        .catch(() => {});
    }
    if (suppressedEmailsToClean.length > 0) {
      await prisma.emailSuppression.deleteMany({
        where: { email: { in: suppressedEmailsToClean } },
      });
    }
    await prisma.$disconnect();
  });

  test('1. Webhook signature verifier rejects forged/stale/missing signatures and accepts valid Resend/Brevo HMACs', async () => {
    const body = JSON.stringify({ type: 'email.bounced', data: { to: ['bad@example.com'] } });
    const secret = `whsec_${crypto.randomBytes(32).toString('base64')}`;
    const validHeaders = signResendSvixPayload(body, secret);
    assert.equal(
      verifyResendSvixSignature({
        rawBody: body,
        svixId: validHeaders['svix-id'],
        svixTimestamp: validHeaders['svix-timestamp'],
        svixSignature: validHeaders['svix-signature'],
        secret,
      }),
      true
    );
    // Tampered body
    assert.equal(
      verifyResendSvixSignature({
        rawBody: body + ' ',
        svixId: validHeaders['svix-id'],
        svixTimestamp: validHeaders['svix-timestamp'],
        svixSignature: validHeaders['svix-signature'],
        secret,
      }),
      false
    );
    // Stale timestamp (> 5 min old)
    const staleHeaders = signResendSvixPayload(body, secret, Math.floor(Date.now() / 1000) - 600);
    assert.equal(
      verifyResendSvixSignature({
        rawBody: body,
        svixId: staleHeaders['svix-id'],
        svixTimestamp: staleHeaders['svix-timestamp'],
        svixSignature: staleHeaders['svix-signature'],
        secret,
      }),
      false
    );
    // Brevo HMAC hex
    const brevoSec = crypto.randomBytes(24).toString('hex');
    const brevoSig = crypto.createHmac('sha256', brevoSec).update(body, 'utf8').digest('hex');
    assert.equal(
      verifyBrevoWebhookSignature({
        rawBody: body,
        signatureHeader: brevoSig,
        tokenHeader: null,
        authorizationHeader: null,
        secret: brevoSec,
      }),
      true
    );
    assert.equal(
      verifyBrevoWebhookSignature({
        rawBody: body,
        signatureHeader: '00'.repeat(32),
        tokenHeader: null,
        authorizationHeader: null,
        secret: brevoSec,
      }),
      false
    );
    // Capture mode guard must be strictly disabled when isolated gate is absent
    assert.equal(NotificationService.isCaptureModeActive(), false);
  });

  test('2. Outbox, PDF attachment eligibility, cron auth/stale suppression, bounce webhook + recovery, checkout typo hint, WhatsApp summary & Email OTP fallback', async ({
    browser,
    request,
    page,
  }) => {
    const suffix = `${Date.now()}`;
    const adminCookie = await getAdminCookie(request);
    const bounceEmail = `bounced.${suffix}@example.in`;
    const fixedEmail = `fixed.${suffix}@example.in`;
    suppressedEmailsToClean.push(bounceEmail, fixedEmail);

    const inv24 = await prisma.inventoryItem.findUnique({ where: { variantId: 'var-1-24' } });
    if (inv24) {
      stockToRestore.push({ variantId: 'var-1-24', availableQty: inv24.availableQty });
    }

    // A) Cron endpoint rejects missing/wrong CRON_SECRET with 401
    const unauthCron = await request.post(`${BASE}/api/cron/process-notifications`);
    expect(unauthCron.status()).toBe(401);
    const badCron = await request.post(`${BASE}/api/cron/process-notifications`, {
      headers: { Authorization: 'Bearer wrong-cron-token' },
    });
    expect(badCron.status()).toBe(401);

    // B) Place UPI order -> same-tx outbox rows created; TEST_CAPTURED with NO PDF attachment while unpaid
    const upiRes = await request.post(`${BASE}/api/orders`, {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Outbox Tester', phone: `9845${suffix.slice(-6)}`, email: bounceEmail },
        shippingAddress: {
          name: 'Outbox Tester',
          phone: `9845${suffix.slice(-6)}`,
          email: bounceEmail,
          addressLine1: '12 Residency Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560025',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(upiRes.status()).toBe(201);
    const upiJson = await upiRes.json();
    const upiOrderNum = upiJson.order.orderNumber as string;
    const upiSetCookie = upiRes.headers()['set-cookie'] || '';
    const upiApiCookie = upiSetCookie.match(new RegExp(`nava_order_${upiOrderNum}=([^;]+)`))?.[1] || '';
    const upiViewCookie = upiSetCookie.match(new RegExp(`nava_order_view_${upiOrderNum}=([^;]+)`))?.[1] || '';
    expect(upiApiCookie).toBeTruthy();
    expect(upiViewCookie).toBeTruthy();
    const dbUpiOrder = await prisma.order.findUnique({ where: { orderNumber: upiOrderNum } });
    expect(dbUpiOrder).toBeTruthy();
    createdOrderNumbers.push(upiOrderNum);

    // Run cron worker with valid CRON_SECRET to guarantee flush & record heartbeat
    const cronOk1 = await request.post(`${BASE}/api/cron/process-notifications`, {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    expect(cronOk1.status()).toBe(200);
    const heartbeat = await prisma.systemHeartbeat.findUnique({
      where: { jobName: 'process-notifications' },
    });
    expect(heartbeat).toBeTruthy();

    const unpaidEmailRow = await prisma.notificationDelivery.findFirst({
      where: { orderNumber: upiOrderNum, channel: 'EMAIL', eventType: 'ORDER_CREATED_UPI_PENDING' },
    });
    expect(unpaidEmailRow).toBeTruthy();
    expect(unpaidEmailRow!.status).toBe('TEST_CAPTURED');
    expect(unpaidEmailRow!.hasPdfAttachment).toBe(false);

    // C) Insert a RETRY_PENDING ORDER_CREATED_UPI_PENDING row after verifying payment -> cron must mark SUPPRESSED_STALE
    const verifyRes = await request.post(`${BASE}/api/admin/orders/${upiOrderNum}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: `8899${suffix.slice(-8)}`, amountPaise: dbUpiOrder!.totalPaise },
    });
    expect(verifyRes.status()).toBe(200);

    const staleKey = `notif:${upiOrderNum}:ORDER_CREATED_UPI_PENDING:EMAIL:stale-${suffix}`;
    await prisma.notificationDelivery.create({
      data: {
        orderId: dbUpiOrder!.id,
        orderNumber: upiOrderNum,
        channel: 'EMAIL',
        eventType: 'ORDER_CREATED_UPI_PENDING',
        recipient: bounceEmail,
        status: 'RETRY_PENDING',
        idempotencyKey: staleKey,
        attempts: 1,
        maxAttempts: 3,
        nextRetryAt: new Date(Date.now() - 10_000),
      },
    });

    const cronOk2 = await request.post(`${BASE}/api/cron/process-notifications`, {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    expect(cronOk2.status()).toBe(200);

    const staleRowAfter = await prisma.notificationDelivery.findUnique({
      where: { idempotencyKey: staleKey },
    });
    expect(staleRowAfter!.status).toBe('SUPPRESSED_STALE');

    // Verified UPI email MUST have attached the frozen Part A PDF receipt
    const verifiedEmailRow = await prisma.notificationDelivery.findFirst({
      where: { orderNumber: upiOrderNum, channel: 'EMAIL', eventType: 'PAYMENT_VERIFIED_CONFIRMED' },
    });
    expect(verifiedEmailRow).toBeTruthy();
    expect(verifiedEmailRow!.status).toBe('TEST_CAPTURED');
    expect(verifiedEmailRow!.hasPdfAttachment).toBe(true);
    expect(verifiedEmailRow!.payloadPreview || '').toContain('NAVA-Receipt-');

    // D) Bounce webhook: reject forged (401), accept signed Resend bounce (200) -> marks BOUNCED + suppresses email
    const bounceBody = JSON.stringify({
      type: 'email.bounced',
      data: { email_id: verifiedEmailRow!.providerMessageId || `em_${suffix}`, to: [bounceEmail] },
    });
    const forgedWebhook = await request.post(`${BASE}/api/webhooks/email-events`, {
      headers: {
        'Content-Type': 'application/json',
        'svix-id': 'msg_forged',
        'svix-timestamp': String(Math.floor(Date.now() / 1000)),
        'svix-signature': 'v1,invalidSignature==',
      },
      data: bounceBody,
    });
    expect(forgedWebhook.status()).toBe(401);

    const sigHeaders = signResendSvixPayload(bounceBody, RESEND_WEBHOOK_SECRET);
    const validWebhook = await request.post(`${BASE}/api/webhooks/email-events`, {
      headers: { 'Content-Type': 'application/json', ...sigHeaders },
      data: bounceBody,
    });
    expect(validWebhook.status()).toBe(200);

    const supRow = await prisma.emailSuppression.findUnique({ where: { email: bounceEmail } });
    expect(supRow).toBeTruthy();
    expect(supRow!.suppressed).toBe(true);

    // Admin Order Detail shows plain "Bounced" chip
    await page.context().addCookies([{ name: 'nava_admin_session', value: adminCookie, url: BASE }]);
    await page.goto(`/admin/orders/${dbUpiOrder!.id}`);
    const adminMain = page.getByRole('main');
    await expect(adminMain.getByTestId('admin-order-notifications-card')).toContainText('Bounced');

    // Unauthorized email update strictly rejected (401/403)
    const unauthCtx = await browser.newContext();
    try {
      const unauthPatch = await unauthCtx.request.patch(
        `${BASE}/api/orders/${upiOrderNum}/contact-email`,
        { data: { email: fixedEmail } }
      );
      expect([401, 403]).toContain(unauthPatch.status());
    } finally {
      await unauthCtx.close();
    }

    // Order page shows "Send summary to my WhatsApp" (zero token!) + inline bounce notice -> owner updates email
    const custCtx = await browser.newContext();
    try {
      await custCtx.addCookies([
        {
          name: `nava_order_${upiOrderNum}`,
          value: upiApiCookie,
          domain: '127.0.0.1',
          path: `/api/orders/${upiOrderNum}`,
        },
        {
          name: `nava_order_view_${upiOrderNum}`,
          value: upiViewCookie,
          domain: '127.0.0.1',
          path: `/orders/${upiOrderNum}`,
        },
      ]);
      const custPage = await custCtx.newPage();
      await custPage.goto(`/orders/${upiOrderNum}`);
      const waSummaryBtn = custPage.getByTestId('send-summary-whatsapp-btn');
      await expect(waSummaryBtn).toBeVisible({ timeout: 10000 });
      const waHref = (await waSummaryBtn.getAttribute('href')) || '';
      expect(waHref).toContain('wa.me');
      expect(waHref).not.toContain(upiApiCookie);
      expect(waHref).not.toContain(upiViewCookie);
      expect(waHref).not.toContain('token=');
      expect(waHref).toContain(encodeURIComponent(upiOrderNum));

      await expect(custPage.getByTestId('email-bounced-notice')).toBeVisible();
      await custPage.getByTestId('update-order-email-input').fill(fixedEmail);
      await custPage.getByTestId('update-order-email-btn').click();
      await expect(custPage.getByTestId('email-bounced-notice')).toHaveCount(0, { timeout: 10000 });

      const updatedOrderDb = await prisma.order.findUnique({ where: { orderNumber: upiOrderNum } });
      expect((updatedOrderDb?.shippingAddress as Record<string, unknown>)?.email).toBe(fixedEmail);
      await custPage.close();
    } finally {
      await custCtx.close();
    }

    // E) COD order: NO PDF attachment on ORDER_CREATED_COD_CONFIRMED; attaches PDF on ORDER_DISPATCHED
    const codRes = await request.post(`${BASE}/api/orders`, {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'COD Outbox Test', phone: `9844${suffix.slice(-6)}`, email: fixedEmail },
        shippingAddress: {
          name: 'COD Outbox Test',
          phone: `9844${suffix.slice(-6)}`,
          email: fixedEmail,
          addressLine1: '50 Lavelle Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560001',
        },
        paymentMethod: 'COD',
      },
    });
    expect(codRes.status()).toBe(201);
    const codOrderNum = (await codRes.json()).order.orderNumber as string;
    createdOrderNumbers.push(codOrderNum);

    await request.post(`${BASE}/api/cron/process-notifications`, {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    const codCreatedEmail = await prisma.notificationDelivery.findFirst({
      where: { orderNumber: codOrderNum, channel: 'EMAIL', eventType: 'ORDER_CREATED_COD_CONFIRMED' },
    });
    expect(codCreatedEmail).toBeTruthy();
    expect(codCreatedEmail!.hasPdfAttachment).toBe(false);

    await request.patch(`${BASE}/api/admin/orders/${codOrderNum}`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { status: 'PROCESSING' },
    });
    await request.patch(`${BASE}/api/admin/orders/${codOrderNum}`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { status: 'SHIPPED', courierAwb: `AWB-OB-${suffix}` },
    });
    await request.post(`${BASE}/api/cron/process-notifications`, {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    const codShippedEmail = await prisma.notificationDelivery.findFirst({
      where: { orderNumber: codOrderNum, channel: 'EMAIL', eventType: 'ORDER_DISPATCHED' },
    });
    expect(codShippedEmail).toBeTruthy();
    expect(codShippedEmail!.hasPdfAttachment).toBe(true);

    // F) Email OTP fallback end-to-end on /api/orders/track-lookup (no raw OTP exposed in response!)
    const otpSendRes = await request.post(`${BASE}/api/orders/track-lookup`, {
      data: { orderNumber: codOrderNum, identifier: fixedEmail, action: 'send' },
    });
    expect(otpSendRes.status()).toBe(200);
    const otpSendJson = await otpSendRes.json();
    expect(JSON.stringify(otpSendJson)).not.toMatch(/"otp"|"code"|"testOtp"/);

    const otpDbRow = await prisma.otpVerification.findFirst({
      where: { identifier: `${codOrderNum}:${fixedEmail}`.toLowerCase(), purpose: 'ORDER_TRACK' },
      orderBy: { createdAt: 'desc' },
    });
    expect(otpDbRow).toBeTruthy();

    // G) Checkout email typo suggestion (non-blocking 1-click fix)
    await page.goto('/products/ruby-jadau-bridal-chuda');
    await page.click('button:has-text("Add to Bag")');
    await expect(page.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });
    await page.goto('/checkout');
    const emailInput = page.locator('#checkout-email');
    await emailInput.fill('test@gmial.com');
    await expect(page.getByTestId('checkout-email-typo-suggestion')).toBeVisible();
    await page.getByTestId('checkout-email-typo-fix-btn').click();
    await expect(emailInput).toHaveValue('test@gmail.com');

    // Verify Brevo webhook secret works in live HTTP endpoint too
    const brevoBody = JSON.stringify({ event: 'hard_bounce', email: `brevo.${suffix}@example.in` });
    suppressedEmailsToClean.push(`brevo.${suffix}@example.in`);
    const brevoSig = crypto.createHmac('sha256', BREVO_WEBHOOK_SECRET).update(brevoBody, 'utf8').digest('hex');
    const brevoRes = await request.post(`${BASE}/api/webhooks/email-events`, {
      headers: { 'Content-Type': 'application/json', 'x-brevo-signature': brevoSig },
      data: brevoBody,
    });
    expect(brevoRes.status()).toBe(200);
  });
});
