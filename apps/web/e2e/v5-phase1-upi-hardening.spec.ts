import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import jsQR from 'jsqr';
import { cleanupNotificationsCreatedSince, cleanupOrdersCreatedSince } from './helpers/cleanup';

const BASE = 'http://127.0.0.1:3000';
const ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET ||
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const CRON_SECRET =
  process.env.CRON_SECRET ||
  'c1d2e3f4a5b60718293a4b5c6d7e8f90c1d2e3f4a5b60718293a4b5c6d7e8f90';

async function decodeQrDataUrl(dataUrl: string): Promise<string> {
  const idx = dataUrl.indexOf('base64,');
  if (idx < 0) throw new Error('Invalid data URL');
  const buf = Buffer.from(dataUrl.slice(idx + 7), 'base64');
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const code = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  if (!code?.data) throw new Error('Failed to decode QR image');
  return code.data;
}

async function getAdminCookie(request: import('@playwright/test').APIRequestContext): Promise<string> {
  const authRes = await request.post(`${BASE}/api/admin/auth`, {
    data: { secretKey: ADMIN_SECRET },
  });
  expect(authRes.ok()).toBe(true);
  const setCookie = authRes.headers()['set-cookie'] || '';
  return setCookie.match(/nava_admin_session=([^;]+)/)?.[1] || '';
}

function makeOrderPayload(variantId: string, suffix: string, extra?: Record<string, unknown>) {
  const cleanPhone = `+919845${suffix.replace(/\D/g, '').slice(-6).padStart(6, '0')}`;
  return {
    items: [{ variantId, quantity: 1 }],
    customer: {
      name: `Phase1 Patron ${suffix}`,
      phone: cleanPhone,
      email: `p1_${suffix}@navatest.local`,
    },
    shippingAddress: {
      name: `Phase1 Patron ${suffix}`,
      phone: cleanPhone,
      email: `p1_${suffix}@navatest.local`,
      addressLine1: '24 Residency Road, Ashok Nagar',
      city: 'Bengaluru',
      stateCode: '29',
      stateName: 'Karnataka',
      postalCode: '560025',
    },
    paymentMethod: 'UPI_MERCHANT_QR',
    ...extra,
  };
}

test.describe('Phase 1 — UPI Payment Hardening, Canonical QR, Collision Preservation & Cancellation Lock', () => {
  test.describe.configure({ mode: 'serial' });
  const suiteStart = new Date();
  let variantId = '';
  let origAvail = 0;
  let origResv = 0;

  test.beforeAll(async () => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    try {
      const variant = await prisma.productVariant.findFirst({
        where: { id: { not: 'var-1-26' }, isActive: true, product: { status: 'PUBLISHED', isTest: false } },
        include: { inventoryItem: true },
      });
      expect(variant).toBeTruthy();
      variantId = variant!.id;
      origAvail = variant!.inventoryItem?.availableQty ?? 20;
      origResv = variant!.inventoryItem?.reservedQty ?? 0;
      await prisma.inventoryItem.update({
        where: { variantId },
        data: { availableQty: Math.max(origAvail, 25), reservedQty: origResv },
      });
    } finally {
      await prisma.$disconnect();
    }
  });

  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
    await cleanupNotificationsCreatedSince(suiteStart);
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    try {
      if (variantId) {
        await prisma.inventoryItem.update({
          where: { variantId },
          data: { availableQty: origAvail, reservedQty: origResv },
        });
      }
    } finally {
      await prisma.$disconnect();
    }
  });

  test('1. Standard UPI VPA vs Verified Merchant mode, canonical URI encoding, QR payload decode & immutable snapshots', async ({
    browser,
    request,
  }) => {
    const adminCookie = await getAdminCookie(request);
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(2).toString('hex');
    const stdVpa = `nava.std${hex}@okicici`;
    const mercVpa = `nava.merc${hex}@icici`;
    const createdOrders: string[] = [];
    const createdVersionIds: string[] = [];
    const prevActive = await prisma.paymentConfigVersion.findFirst({ where: { verificationStatus: 'ACTIVE' } });

    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addCookies([{ name: 'nava_admin_session', value: adminCookie, domain: '127.0.0.1', path: '/' }]);
    const page = await ctx.newPage();

    try {
      // Configure STANDARD_VPA draft -> verify -> activate via Admin Payment Config Centre UI
      await page.goto(`${BASE}/admin/payments`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('open-create-payment-version-btn').first().click();
      await page.getByTestId('draft-upi-mode-select').first().selectOption('STANDARD_VPA');
      await page.getByTestId('draft-upi-vpa-input').first().fill(stdVpa);
      await page.getByTestId('draft-merchant-name-input').first().fill('NAVA Studio & Atelier');
      await page.getByTestId('draft-upi-instructions-input').first().fill('Pay using the QR code and submit your 12-digit RRN.');
      await page.getByTestId('draft-reason-input').first().fill('Enable standard VPA checkout config');
      await page.getByTestId('draft-reauth-password').first().fill('Admin@Nava2026!');
      await page.getByTestId('submit-payment-draft-btn').first().click();
      await expect(page.getByTestId('payment-config-feedback').first()).toContainText('Created Draft', { timeout: 10000 });

      const vStd = await prisma.paymentConfigVersion.findFirst({
        where: { upiVpa: stdVpa },
        orderBy: { versionNumber: 'desc' },
      });
      expect(vStd).toBeTruthy();
      createdVersionIds.push(vStd!.id);

      await page.getByTestId(`verify-version-v${vStd!.versionNumber}`).first().click();
      await page.getByTestId('transition-password-input').first().fill('Admin@Nava2026!');
      await page.getByTestId('transition-submit-btn').first().click();
      await expect(page.getByTestId(`payment-version-status-v${vStd!.versionNumber}`).first()).toContainText('VERIFIED');

      await page.getByTestId(`activate-version-v${vStd!.versionNumber}`).first().click();
      await page.getByTestId('transition-confirm-destination').first().fill(stdVpa);
      await page.getByTestId('transition-password-input').first().fill('Admin@Nava2026!');
      await page.getByTestId('transition-submit-btn').first().click();
      await expect(page.getByTestId(`payment-version-status-v${vStd!.versionNumber}`).first()).toContainText('ACTIVE');

      // Place Order 1 under STANDARD_VPA
      const buyerCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const buyerPage = await buyerCtx.newPage();
      try {
        const res1 = await buyerPage.request.post(`${BASE}/api/orders`, {
          data: makeOrderPayload(variantId, `std${hex}`),
        });
        expect(res1.status()).toBe(201);
        const ord1 = (await res1.json()).order;
        createdOrders.push(ord1.orderNumber);

        const setCookie = res1.headers()['set-cookie'] || '';
        const viewCookie = setCookie.match(new RegExp(`nava_order_view_${ord1.orderNumber}=([^;]+)`))?.[1];
        const apiCookie = setCookie.match(new RegExp(`nava_order_${ord1.orderNumber}=([^;]+)`))?.[1];
        if (viewCookie && apiCookie) {
          await buyerCtx.addCookies([
            { name: `nava_order_view_${ord1.orderNumber}`, value: viewCookie, domain: '127.0.0.1', path: '/' },
            { name: `nava_order_${ord1.orderNumber}`, value: apiCookie, domain: '127.0.0.1', path: `/api/orders/${ord1.orderNumber}` },
          ]);
        }

        const intentStdRes = await buyerPage.request.post(`${BASE}/api/payments/create-intent`, {
          data: { orderNumber: ord1.orderNumber },
        });
        expect(intentStdRes.status()).toBe(200);
        const intentStd = await intentStdRes.json();

        // Standard mode MUST NOT invent mc, mode, orgid, sign, or tr
        const stdParams = new URLSearchParams(intentStd.upiUri.split('?')[1]);
        expect(stdParams.get('pa')).toBe(stdVpa);
        expect(stdParams.get('pn')).toBe('NAVA Studio & Atelier');
        expect(stdParams.get('cu')).toBe('INR');
        expect(stdParams.get('am')).toBe((ord1.totalPaise / 100).toFixed(2));
        expect(stdParams.get('tn')).toBe(`NAVA-${ord1.orderNumber}`);
        expect(stdParams.has('mc')).toBe(false);
        expect(stdParams.has('mode')).toBe(false);
        expect(stdParams.has('orgid')).toBe(false);
        expect(stdParams.has('sign')).toBe(false);

        // Decoded PNG QR matches exact canonical UPI URI
        const decodedQrUri = await decodeQrDataUrl(intentStd.qrDataUrl);
        expect(decodedQrUri).toBe(intentStd.upiUri);

        // Check mobile 390px and 430px viewports on /orders/[orderNumber]
        await buyerPage.goto(`${BASE}/orders/${ord1.orderNumber}`, { waitUntil: 'domcontentloaded' });
        await expect(buyerPage.getByTestId('upi-qr-image')).toBeVisible({ timeout: 10000 });
        await expect(buyerPage.getByTestId('copy-upi-id-btn')).toBeVisible();
        await expect(buyerPage.getByTestId('copy-upi-amount-btn')).toBeVisible();
        await expect(buyerPage.getByTestId('copy-order-ref-btn')).toBeVisible();
        await expect(buyerPage.getByTestId('open-upi-app-btn')).toBeVisible();
        await expect(buyerPage.getByTestId('upi-manual-fallback-copy')).toBeVisible();
        await expect(buyerPage.getByTestId('utr-submission-section')).toBeVisible();

        const openAppHref = (await buyerPage.getByTestId('open-upi-app-btn').getAttribute('href')) || '';
        expect(openAppHref).toBe(intentStd.upiUri);

        // Removed misleading auto-confirm copy + honest verification copy visible
        const bodyText = await buyerPage.locator('body').innerText();
        expect(bodyText).not.toContain('This page confirms automatically once received');
        expect(bodyText).toContain('A submitted reference number is not confirmed payment');

        // Verify copy toast feedback and 0 horizontal overflow on 390px and 430px
        await buyerPage.getByTestId('copy-upi-amount-btn').click();
        await expect(buyerPage.getByTestId('payment-copy-toast')).toContainText((ord1.totalPaise / 100).toFixed(2));

        const overflow390 = await buyerPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow390).toBeLessThanOrEqual(2);

        const shotDir = path.resolve(process.cwd(), '../../docs/screenshots/v5-phase1');
        fs.mkdirSync(shotDir, { recursive: true });
        const shotPath = path.join(shotDir, 'order-payment-390px.png');
        const tmpShotPath = `${shotPath}.tmp-${Date.now()}.png`;
        await buyerPage.screenshot({ path: tmpShotPath, fullPage: false }).catch(() => {});
        if (fs.existsSync(tmpShotPath)) {
          fs.renameSync(tmpShotPath, shotPath);
        }

        await buyerPage.setViewportSize({ width: 430, height: 932 });
        await expect(buyerPage.getByTestId('upi-qr-image')).toBeVisible();
        const overflow430 = await buyerPage.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow430).toBeLessThanOrEqual(2);

        // Now rotate admin config to VERIFIED_MERCHANT with explicit MCC 5944 + new VPA
        await page.getByTestId('open-create-payment-version-btn').first().click();
        await page.getByTestId('draft-upi-mode-select').first().selectOption('VERIFIED_MERCHANT');
        await page.getByTestId('draft-upi-mcc-input').first().fill('5944');
        await page.getByTestId('draft-upi-vpa-input').first().fill(mercVpa);
        await page.getByTestId('draft-reason-input').first().fill('Activate verified merchant UPI with MCC 5944');
        await page.getByTestId('draft-reauth-password').first().fill('Admin@Nava2026!');
        await page.getByTestId('submit-payment-draft-btn').first().click();
        await expect(page.getByTestId('payment-config-feedback').first()).toContainText('Created Draft', { timeout: 10000 });

        const vMerc = await prisma.paymentConfigVersion.findFirst({
          where: { upiVpa: mercVpa },
          orderBy: { versionNumber: 'desc' },
        });
        expect(vMerc).toBeTruthy();
        createdVersionIds.push(vMerc!.id);

        await page.getByTestId(`verify-version-v${vMerc!.versionNumber}`).first().click();
        await page.getByTestId('transition-password-input').first().fill('Admin@Nava2026!');
        await page.getByTestId('transition-submit-btn').first().click();
        await expect(page.getByTestId(`payment-version-status-v${vMerc!.versionNumber}`).first()).toContainText('VERIFIED');

        await page.getByTestId(`activate-version-v${vMerc!.versionNumber}`).first().click();
        await page.getByTestId('transition-confirm-destination').first().fill(mercVpa);
        await page.getByTestId('transition-password-input').first().fill('Admin@Nava2026!');
        await page.getByTestId('transition-submit-btn').first().click();
        await expect(page.getByTestId(`payment-version-status-v${vMerc!.versionNumber}`).first()).toContainText('ACTIVE');

        // Existing Order 1 snapshot MUST STAY locked to stdVpa (STANDARD_VPA, no mc=5944)
        const intentOrd1AfterRotate = await buyerPage.request.post(`${BASE}/api/payments/create-intent`, {
          data: { orderNumber: ord1.orderNumber },
        });
        const afterData = await intentOrd1AfterRotate.json();
        expect(afterData.upiVpa).toBe(stdVpa);
        expect(afterData.upiMode).toBe('STANDARD_VPA');
        expect(afterData.upiUri).not.toContain('mc=5944');

        // New Order 2 picks up VERIFIED_MERCHANT snapshot cleanly
        const res2 = await buyerPage.request.post(`${BASE}/api/orders`, {
          data: makeOrderPayload(variantId, `merc${hex}`),
        });
        expect(res2.status()).toBe(201);
        const ord2 = (await res2.json()).order;
        createdOrders.push(ord2.orderNumber);
        const setCookie2 = res2.headers()['set-cookie'] || '';
        const apiCookie2 = setCookie2.match(new RegExp(`nava_order_${ord2.orderNumber}=([^;]+)`))?.[1];
        if (apiCookie2) {
          await buyerCtx.addCookies([
            { name: `nava_order_${ord2.orderNumber}`, value: apiCookie2, domain: '127.0.0.1', path: `/api/orders/${ord2.orderNumber}` },
          ]);
        }
        const intentMercRes = await buyerPage.request.post(`${BASE}/api/payments/create-intent`, {
          data: { orderNumber: ord2.orderNumber },
        });
        const intentMerc = await intentMercRes.json();
        expect(intentMerc.upiVpa).toBe(mercVpa);
        expect(intentMerc.upiMode).toBe('VERIFIED_MERCHANT');
        const mercParams = new URLSearchParams(intentMerc.upiUri.split('?')[1]);
        expect(mercParams.get('mc')).toBe('5944');
        expect(mercParams.get('tr')).toBe(ord2.orderNumber);
        expect(mercParams.has('orgid')).toBe(false);
        expect(mercParams.has('sign')).toBe(false);
      } finally {
        await buyerCtx.close();
      }
    } finally {
      await cleanupOrdersCreatedSince(suiteStart);
      if (createdVersionIds.length > 0) {
        await prisma.paymentConfigVersion.deleteMany({ where: { id: { in: createdVersionIds } } }).catch(() => {});
      }
      if (prevActive) {
        await prisma.paymentConfigVersion
          .update({ where: { id: prevActive.id }, data: { verificationStatus: 'ACTIVE' } })
          .catch(() => {});
        await request
          .post(`${BASE}/api/admin/reauth`, {
            headers: { Cookie: `nava_admin_session=${adminCookie}` },
            data: { password: 'Admin@Nava2026!' },
          })
          .catch(() => {});
        await request
          .patch(`${BASE}/api/admin/settings`, {
            headers: { Cookie: `nava_admin_session=${adminCookie}` },
            data: {
              upiVpa: prevActive.upiVpa,
              upiMode: prevActive.upiMode || 'STANDARD_VPA',
              merchantCategoryCode: prevActive.merchantCategoryCode || '',
              isMerchantConfirmed: true,
            },
          })
          .catch(() => {});
      }
      await ctx.close().catch(() => {});
      await prisma.$disconnect();
    }
  });

  test('2. Expanded UTR validation + double-click guard, C6 DUPLICATE_RRN_COLLISION evidence preservation vs single credit lock, & C8 cancellation block + race', async ({
    browser,
    request,
  }) => {
    const adminCookie = await getAdminCookie(request);
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(2).toString('hex');
    const sharedRrn = `5129${Date.now().toString().slice(-8)}`;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    try {
      // 1. Place Order A & Order B
      const resA = await ctx.request.post(`${BASE}/api/orders`, {
        data: makeOrderPayload(variantId, `colA${hex}`),
      });
      expect(resA.status()).toBe(201);
      const ordA = (await resA.json()).order;

      const resB = await ctx.request.post(`${BASE}/api/orders`, {
        data: makeOrderPayload(variantId, `colB${hex}`),
      });
      expect(resB.status()).toBe(201);
      const ordB = (await resB.json()).order;

      // Visit Order A UI -> verify inline UTR error on short input, inputMode="numeric", maxLength=12, then valid submit
      await page.goto(`${BASE}/orders/${ordA.orderNumber}`, { waitUntil: 'domcontentloaded' });
      const utrInput = page.getByTestId('modal-utr-input');
      await expect(utrInput).toBeVisible({ timeout: 10000 });
      expect(await utrInput.getAttribute('inputmode')).toBe('numeric');
      expect(await utrInput.getAttribute('maxlength')).toBe('12');

      await utrInput.fill('12345');
      await page.getByTestId('modal-utr-submit-btn').click();
      await expect(page.getByTestId('utr-inline-error')).toContainText('12-digit numeric');

      await utrInput.fill(sharedRrn);
      await page.getByTestId('modal-utr-submit-btn').click();
      await expect(page.getByTestId('payment-under-review-card')).toBeVisible({ timeout: 10000 });

      // C8 Frontend check: one-click cancel-order-btn MUST NOT be visible in Payment Under Verification
      await expect(page.getByTestId('cancel-order-btn')).toHaveCount(0);
      await expect(page.getByTestId('request-cancellation-btn')).toBeVisible();

      // C8 Backend API check: Direct cancel on Order A returns 409 Conflict
      const directCancelRes = await ctx.request.post(`${BASE}/api/orders/${ordA.orderNumber}/cancel`, {
        data: { reason: 'Attempt bypass cancel after UTR submission' },
      });
      expect(directCancelRes.status()).toBe(409);

      // C8 Cancellation Request flow works cleanly and preserves payment evidence
      await page.getByTestId('request-cancellation-btn').click();
      await page.getByTestId('cancel-request-reason-input').fill('Accidentally chose wrong ring/bangle finish');
      await page.getByTestId('submit-cancel-request-btn').click();
      await expect(page.getByTestId('cancellation-requested-banner')).toBeVisible({ timeout: 10000 });

      // 2. Submit SAME sharedRrn on Order B -> C6 preserves BOTH submissions with DUPLICATE_RRN_COLLISION
      const submitBRes = await ctx.request.post(`${BASE}/api/orders/${ordB.orderNumber}/submit-utr`, {
        data: { claimedUtr: sharedRrn },
      });
      expect(submitBRes.status()).toBe(200);
      const bodyB = await submitBRes.json();
      expect(bodyB.order.payment.claimedUtr).toBe(sharedRrn);
      expect(bodyB.order.payment.isDuplicateClaim).toBe(true);
      expect(bodyB.order.payment.collisionFlag).toBe('DUPLICATE_RRN_COLLISION');

      // 3. Admin opens /admin/payments -> sees rrn-collisions-panel with BOTH orders, NO unrelated email/phone PII
      await page.goto(`${BASE}/admin/login`);
      await page.fill('input[type="email"]', 'admin@nava-creations.internal');
      await page.fill('input[type="password"]', 'Admin@Nava2026!');
      await page.click('button:has-text("Authenticate Studio Session")');
      await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

      await page.goto(`${BASE}/admin/payments`, { waitUntil: 'domcontentloaded' });
      const panel = page.getByTestId(`collision-group-${sharedRrn}`);
      await expect(panel).toBeVisible({ timeout: 10000 });
      const panelText = await panel.innerText();
      expect(panelText).toContain(ordA.orderNumber);
      expect(panelText).toContain(ordB.orderNumber);
      expect(panelText).not.toContain(`p1_colA${hex}`);
      expect(panelText).not.toContain(`p1_colB${hex}`);

      // Resolve collision note with audit log
      await page.getByTestId(`resolve-collision-btn-${ordB.orderNumber}`).click();
      await page.getByTestId('collision-evidence-input').fill('HDFC statement shows only 1 credit for 5129');
      await page.getByTestId('collision-reason-input').fill('Secondary customer contacted for alternate RRN');
      await page.getByTestId('collision-submit-btn').click();
      await expect(page.getByTestId('payment-config-feedback').or(page.locator('text=Collision status updated'))).toBeVisible({
        timeout: 10000,
      });

      // 4. Concurrent double-verification with same bank credit X across Order A & B: ONLY ONE succeeds (200), other strictly fails (409)!
      const [verA, verB] = await Promise.all([
        request.post(`${BASE}/api/admin/orders/${ordA.orderNumber}/verify-payment`, {
          headers: { Cookie: `nava_admin_session=${adminCookie}` },
          data: { verifiedTransactionId: sharedRrn, amountPaise: ordA.totalPaise, notes: 'Bank credit allocated' },
        }),
        request.post(`${BASE}/api/admin/orders/${ordB.orderNumber}/verify-payment`, {
          headers: { Cookie: `nava_admin_session=${adminCookie}` },
          data: { verifiedTransactionId: sharedRrn, amountPaise: ordB.totalPaise, notes: 'Duplicate credit attempt' },
        }),
      ]);
      const verStatuses = [verA.status(), verB.status()].sort();
      expect(verStatuses).toEqual([200, 409]);

      // 5. Simultaneous submit-utr & cancel race on fresh Order C -> invalid state transition cannot win
      const resC = await ctx.request.post(`${BASE}/api/orders`, {
        data: makeOrderPayload(variantId, `raceC${hex}`),
      });
      expect(resC.status()).toBe(201);
      const ordC = (await resC.json()).order;
      const raceRrn = `5130${Date.now().toString().slice(-8)}`;

      const [utrRace, cancelRace] = await Promise.all([
        ctx.request.post(`${BASE}/api/orders/${ordC.orderNumber}/submit-utr`, { data: { claimedUtr: raceRrn } }),
        ctx.request.post(`${BASE}/api/orders/${ordC.orderNumber}/cancel`, { data: { reason: 'Concurrent cancel race test' } }),
      ]);
      const raceOkCount = [utrRace.status(), cancelRace.status()].filter((s) => s === 200).length;
      expect(raceOkCount).toBe(1);
      const dbRaceOrder = await prisma.order.findUnique({ where: { orderNumber: ordC.orderNumber } });
      expect(
        (dbRaceOrder?.status === 'CANCELLED' && dbRaceOrder?.paymentState === 'failed') ||
          (dbRaceOrder?.status === 'AWAITING_PAYMENT_VERIFICATION' && dbRaceOrder?.paymentState === 'under_review')
      ).toBe(true);

      // 6. C7 Late (Post-Hold): expired hold still shows UTR input cleanly & persists evidence as LATE_UTR_REVIEW
      const resLate = await ctx.request.post(`${BASE}/api/orders`, {
        data: makeOrderPayload(variantId, `lateD${hex}`),
      });
      expect(resLate.status()).toBe(201);
      const ordLate = (await resLate.json()).order;
      const dbLate = await prisma.order.findUnique({ where: { orderNumber: ordLate.orderNumber } });
      await prisma.inventoryReservation.updateMany({
        where: { orderId: dbLate!.id },
        data: { expiresAt: new Date(Date.now() - 25 * 60 * 1000) },
      });
      const cronRes = await request.post(`${BASE}/api/cron/release-reservations`, {
        headers: { Authorization: `Bearer ${CRON_SECRET}` },
      });
      expect(cronRes.status()).toBe(200);

      // Open UI on expired order -> UTR form MUST STILL be visible & expanded so late customer can submit RRN
      const setCookieLate = resLate.headers()['set-cookie'] || '';
      const viewLate = setCookieLate.match(new RegExp(`nava_order_view_${ordLate.orderNumber}=([^;]+)`))?.[1];
      const apiLate = setCookieLate.match(new RegExp(`nava_order_${ordLate.orderNumber}=([^;]+)`))?.[1];
      if (viewLate && apiLate) {
        await ctx.addCookies([
          { name: `nava_order_view_${ordLate.orderNumber}`, value: viewLate, domain: '127.0.0.1', path: '/' },
          { name: `nava_order_${ordLate.orderNumber}`, value: apiLate, domain: '127.0.0.1', path: `/api/orders/${ordLate.orderNumber}` },
        ]);
      }
      await page.goto(`${BASE}/orders/${ordLate.orderNumber}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('payment-expired-card')).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId('modal-utr-input')).toBeVisible();

      const lateRrn = `5131${Date.now().toString().slice(-8)}`;
      await page.getByTestId('modal-utr-input').fill(lateRrn);
      await page.getByTestId('modal-utr-submit-btn').click();
      await expect(page.getByTestId('payment-under-review-card')).toBeVisible({ timeout: 10000 });

      const latePayRow = await prisma.payment.findFirst({ where: { orderId: dbLate!.id } });
      expect(latePayRow?.verificationNotes).toContain('LATE_UTR_REVIEW');
      // Verify cron did NOT recreate any PENDING hold on expired late submission
      const pendingResAfterLate = await prisma.inventoryReservation.count({
        where: { orderId: dbLate!.id, status: 'PENDING' },
      });
      expect(pendingResAfterLate).toBe(0);
    } finally {
      await ctx.close();
      await prisma.$disconnect();
    }
  });
});
