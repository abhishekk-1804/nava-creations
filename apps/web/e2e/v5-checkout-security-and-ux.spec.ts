import { test, expect, type BrowserContext } from '@playwright/test';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanupTestOrders } from './helpers/cleanup';

// Load isolated test DB environment safely
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadEnvTest, verifyTestDatabaseSafeguards } = require(path.resolve(__dirname, '../../../scripts/test-db-guard'));
verifyTestDatabaseSafeguards();
const env = loadEnvTest();
Object.assign(process.env, env);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('@nava/db');

const BASE = 'http://127.0.0.1:3000';
const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || '';
const SHOT_DIR = path.resolve(process.cwd(), '../../docs/screenshots/v5-payment-clean');

function makeGuestOrderPayload(suffix: string, email?: string) {
  const numSuffix = suffix.replace(/\D/g, '').slice(-6).padStart(6, '0');
  const phone = `+919845${numSuffix}`;
  return {
    items: [{ variantId: 'var-1-24', quantity: 1 }],
    customer: {
      name: `Patron ${suffix}`,
      phone,
      email: email || `patron.${suffix}@example.in`,
    },
    shippingAddress: {
      name: `Patron ${suffix}`,
      phone,
      email: email || `patron.${suffix}@example.in`,
      addressLine1: `42 Atelier Lane Suite ${suffix}`,
      addressLine2: 'Indiranagar 100ft Rd',
      city: 'Bengaluru',
      stateCode: '29',
      stateName: 'Karnataka',
      postalCode: '560038',
    },
    paymentMethod: 'UPI_MERCHANT_QR' as const,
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

test.describe('NAVA V5 — Checkout Payment De-Slop, Security Hardening & Anti-Hoarding', () => {
  const createdOrders: string[] = [];

  test.beforeAll(() => {
    if (!fs.existsSync(SHOT_DIR)) {
      fs.mkdirSync(SHOT_DIR, { recursive: true });
    }
  });

  test.afterAll(async () => {
    if (createdOrders.length > 0) {
      await cleanupTestOrders(createdOrders);
    }
  });

  test('1. Device-aware UPI payment UX, honest 5-stage lifecycle, clean NAV- note & 1440/1280/390 screenshots', async ({
    browser,
    request,
  }) => {
    const suffix = Date.now().toString();
    const res = await request.post(`${BASE}/api/orders`, {
      data: makeGuestOrderPayload(`ux${suffix}`),
    });
    expect(res.status()).toBe(201);
    const json = await res.json();
    expect(json.order.guestAccessToken).toBeUndefined();
    const orderNumber: string = json.order.orderNumber;
    createdOrders.push(orderNumber);
    const setCookie = res.headers()['set-cookie'] || '';

    // A. Desktop 1440px verification
    const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const desktopPage = await desktopCtx.newPage();
    try {
      await attachGuestOrderCookies(desktopCtx, orderNumber, setCookie);
      await desktopPage.goto(`${BASE}/orders/${orderNumber}`, { waitUntil: 'domcontentloaded' });

      // Honest unpaid header: NEVER "Order Confirmed" or "Placed on ... Handcrafted in Bengaluru"
      await expect(desktopPage.locator('h1')).toContainText('Complete Payment to Confirm Order', {
        timeout: 10000,
      });
      await expect(desktopPage.getByTestId('order-number-value')).toContainText(orderNumber);
      await expect(desktopPage.getByTestId('order-status-badge')).toHaveText('Awaiting your payment');
      await expect(desktopPage.getByTestId('payment-step-indicator')).toContainText('1. Details');
      await expect(desktopPage.getByTestId('payment-step-indicator')).toContainText('2. Complete Payment');
      await expect(desktopPage.getByTestId('payment-step-indicator')).toContainText('3. Studio Verification');
      const unpaidBody = await desktopPage.locator('body').innerText();
      expect(unpaidBody).not.toContain('Order Confirmed');
      expect(unpaidBody).not.toContain('Handcrafted in Bengaluru');

      // Clean NAV- payment note (no NAVA-NAV-) and distinct labels
      await expect(desktopPage.getByTestId('payment-note-value')).toHaveText(orderNumber);
      expect(unpaidBody).not.toContain(`NAVA-${orderNumber}`);
      expect(unpaidBody).toMatch(/UPI ID/i);
      expect(unpaidBody).toMatch(/Exact Amount/i);
      expect(unpaidBody).toMatch(/Payment Note/i);

      // Desktop hides dead Open UPI App button, keeps QR prominent & deletes redundant accordion
      await expect(desktopPage.getByTestId('upi-qr-image')).toBeVisible();
      await expect(desktopPage.getByTestId('open-upi-app-btn')).toBeHidden();
      await expect(desktopPage.getByTestId('mobile-open-upi-apps')).toBeHidden();
      await expect(desktopPage.getByTestId('payment-details-toggle')).toHaveCount(0);
      await expect(desktopPage.getByTestId('modal-utr-input')).toBeVisible();

      // Inline copy buttons >= 44px & zero horizontal overflow at 1440px
      const overflow1440 = await desktopPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow1440).toBeLessThanOrEqual(2);

      const copyBox = await desktopPage.getByTestId('copy-upi-id-btn').boundingBox();
      expect(copyBox && copyBox.height).toBeGreaterThanOrEqual(44);

      // Redact shipping address & phone before saving review screenshot
      await desktopPage.evaluate(() => {
        document.querySelectorAll('.select-all, span').forEach((el) => {
          if (el.textContent && /\+919845\d+/.test(el.textContent)) {
            el.textContent = '+91 ••••••0000';
          }
          if (el.textContent && el.textContent.includes('Atelier Lane')) {
            el.textContent = '[Redacted Address]';
          }
        });
      });
      await desktopPage.screenshot({
        path: path.join(SHOT_DIR, 'order-payment-1440px.png'),
        fullPage: false,
      });

      // B. Desktop 1280px check
      await desktopPage.setViewportSize({ width: 1280, height: 800 });
      await expect(desktopPage.getByTestId('open-upi-app-btn')).toBeHidden();
      const overflow1280 = await desktopPage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow1280).toBeLessThanOrEqual(2);
      await desktopPage.screenshot({
        path: path.join(SHOT_DIR, 'order-payment-1280px.png'),
        fullPage: false,
      });
    } finally {
      await desktopCtx.close();
    }

    // C. Mobile 390px verification
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mobilePage = await mobileCtx.newPage();
    try {
      await attachGuestOrderCookies(mobileCtx, orderNumber, setCookie);
      await mobilePage.goto(`${BASE}/orders/${orderNumber}`, { waitUntil: 'domcontentloaded' });

      await expect(mobilePage.getByTestId('open-upi-app-btn')).toBeVisible({ timeout: 10000 });
      await expect(mobilePage.getByTestId('mobile-open-upi-apps')).toBeVisible();
      await expect(mobilePage.getByTestId('upi-qr-image')).toBeVisible();
      await expect(mobilePage.getByTestId('modal-utr-input')).toBeVisible();

      const appHref = (await mobilePage.getByTestId('open-upi-app-btn').getAttribute('href')) || '';
      expect(appHref).toContain('upi://pay?');
      expect(appHref).not.toContain('+');
      expect(appHref).not.toContain('NAVA-NAV-');
      expect(new URLSearchParams(appHref.split('?')[1]).get('tn')).toBe(orderNumber);

      // Mobile input >= 16px & >= 44px target, zero horizontal overflow
      const utrFontPx = await mobilePage
        .getByTestId('modal-utr-input')
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(utrFontPx).toBeGreaterThanOrEqual(16);

      const overflow390 = await mobilePage.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow390).toBeLessThanOrEqual(2);

      // Redact phone/address in DOM before mobile screenshot
      await mobilePage.evaluate(() => {
        document.querySelectorAll('span').forEach((el) => {
          if (el.textContent && /\+919845\d+/.test(el.textContent)) {
            el.textContent = '+91 ••••••0000';
          }
          if (el.textContent && el.textContent.includes('Atelier Lane')) {
            el.textContent = '[Redacted Address]';
          }
        });
      });
      await mobilePage.screenshot({
        path: path.join(SHOT_DIR, 'order-payment-390px.png'),
        fullPage: true,
      });

      // Submit UTR -> honest Stage 2 "Payment Under Verification"
      const utr = `5412${suffix.slice(-8)}`;
      await mobilePage.getByTestId('modal-utr-input').fill(utr);
      await mobilePage.getByTestId('modal-utr-submit-btn').click();
      await expect(mobilePage.locator('h1')).toContainText('Payment Under Verification', {
        timeout: 10000,
      });
      await expect(mobilePage.getByTestId('payment-under-review-card')).toBeVisible();
    } finally {
      await mobileCtx.close();
    }
  });

  test('2. Fail-closed anti-IDOR, multi-order capability isolation, revocation/expiry, CSRF, & invoice auth', async ({
    browser,
    request,
    playwright,
  }) => {
    const suffix = Date.now().toString();
    const ord1Res = await request.post(`${BASE}/api/orders`, {
      data: makeGuestOrderPayload(`sec1${suffix}`),
    });
    const ord2Res = await request.post(`${BASE}/api/orders`, {
      data: makeGuestOrderPayload(`sec2${suffix}`),
    });
    expect(ord1Res.status()).toBe(201);
    expect(ord2Res.status()).toBe(201);
    const ord1Num: string = (await ord1Res.json()).order.orderNumber;
    const ord2Num: string = (await ord2Res.json()).order.orderNumber;
    createdOrders.push(ord1Num, ord2Num);

    const setCookie1 = ord1Res.headers()['set-cookie'] || '';
    const setCookie2 = ord2Res.headers()['set-cookie'] || '';
    const tok1 = setCookie1.match(new RegExp(`nava_order_${ord1Num}=([^;]+)`))?.[1] || '';
    const tok2 = setCookie2.match(new RegExp(`nava_order_${ord2Num}=([^;]+)`))?.[1] || '';
    expect(tok1).toMatch(/^[0-9a-f]{64}$/);
    expect(tok2).toMatch(/^[0-9a-f]{64}$/);
    expect(tok1).not.toBe(tok2);

    // Cookies satisfy HttpOnly, SameSite=Lax, tight Path, Secure
    expect(setCookie1.toLowerCase()).toContain('httponly');
    expect(setCookie1.toLowerCase()).toContain('samesite=lax');
    expect(setCookie1.toLowerCase()).toContain('secure');
    expect(setCookie1).toContain(`Path=/api/orders/${ord1Num}`);
    expect(setCookie1).toContain(`Path=/orders/${ord1Num}`);

    // DB stores ONLY SHA-256 hash, never raw token
    const dbCap1 = await prisma.guestOrderCapability.findFirst({
      where: { order: { orderNumber: ord1Num } },
    });
    expect(dbCap1).toBeTruthy();
    expect(dbCap1.tokenHash).toBe(crypto.createHash('sha256').update(tok1).digest('hex'));
    expect(dbCap1.tokenHash).not.toBe(tok1);

    // Multi-order cookie isolation: Order 1 token CANNOT read or mutate Order 2
    const crossRead = await request.get(`${BASE}/api/orders/${ord2Num}`, {
      headers: { 'x-guest-order-token': tok1 },
    });
    expect([401, 403]).toContain(crossRead.status());

    // Both cookies work concurrently in same context
    const ctxBoth = await browser.newContext();
    await attachGuestOrderCookies(ctxBoth, ord1Num, setCookie1);
    await attachGuestOrderCookies(ctxBoth, ord2Num, setCookie2);
    const pageBoth = await ctxBoth.newPage();
    await pageBoth.goto(`${BASE}/orders/${ord1Num}`, { waitUntil: 'domcontentloaded' });
    await expect(pageBoth.getByTestId('order-number-value')).toContainText(ord1Num, { timeout: 10000 });
    await pageBoth.goto(`${BASE}/orders/${ord2Num}`, { waitUntil: 'domcontentloaded' });
    await expect(pageBoth.getByTestId('order-number-value')).toContainText(ord2Num, { timeout: 10000 });
    await ctxBoth.close();

    // Bare context without cookie -> SSR shows redacted access gate, ZERO PII; all endpoints return 401
    const unauthCtx = await browser.newContext();
    const unauthPage = await unauthCtx.newPage();
    await unauthPage.goto(`${BASE}/orders/${ord1Num}`, { waitUntil: 'domcontentloaded' });
    await expect(unauthPage.getByTestId('order-access-gate')).toBeVisible({ timeout: 10000 });
    const unauthText = await unauthPage.locator('body').innerText();
    expect(unauthText).not.toContain('Atelier Lane');
    expect(unauthText).not.toContain(`+919845`);
    await unauthCtx.close();

    const anonReq = await playwright.request.newContext();
    try {
      const probes = await Promise.all([
        anonReq.get(`${BASE}/api/orders/${ord1Num}`),
        anonReq.get(`${BASE}/api/orders/NAV-DOES-NOT-EXIST-999`),
        anonReq.post(`${BASE}/api/orders/${ord1Num}/submit-utr`, { data: { claimedUtr: '511122223333' } }),
        anonReq.post(`${BASE}/api/orders/${ord1Num}/cancel`, {
          data: {
            phone: makeGuestOrderPayload(`sec1${suffix}`).customer.phone,
            email: makeGuestOrderPayload(`sec1${suffix}`).customer.email,
            reason: 'Raw contact IDOR attempt',
          },
        }),
        anonReq.post(`${BASE}/api/orders/${ord1Num}/return-request`, {
          data: {
            phone: makeGuestOrderPayload(`sec1${suffix}`).customer.phone,
            reason: 'Raw contact return IDOR attempt',
          },
        }),
        anonReq.get(`${BASE}/api/orders/${ord1Num}/invoice`),
        anonReq.post(`${BASE}/api/payments/create-intent`, { data: { orderNumber: ord1Num } }),
      ]);
      for (const p of probes) {
        expect(p.status()).toBe(401);
        const bodyTxt = await p.text();
        expect(bodyTxt).not.toContain('Atelier Lane');
        expect(bodyTxt).not.toContain('+919845');
      }
    } finally {
      await anonReq.dispose();
    }

    // Cross-site CSRF header on cookie-authenticated mutation MUST fail 403
    const csrfCtx = await playwright.request.newContext({
      extraHTTPHeaders: {
        Cookie: `nava_order_${ord2Num}=${tok2}`,
        Origin: 'https://evil-attacker.example',
        'Sec-Fetch-Site': 'cross-site',
      },
    });
    try {
      const csrfRes = await csrfCtx.post(`${BASE}/api/orders/${ord2Num}/cancel`, {
        data: { reason: 'CSRF attack' },
      });
      expect(csrfRes.status()).toBe(403);
    } finally {
      await csrfCtx.dispose();
    }

    // Security headers present
    const hdrRes = await request.get(`${BASE}/api/orders/${ord1Num}`);
    expect(hdrRes.headers()['x-content-type-options']).toBe('nosniff');
    expect(hdrRes.headers()['x-frame-options']).toBe('DENY');
    expect(hdrRes.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(hdrRes.headers()['referrer-policy']).toBe('no-referrer');

    // Invoice route blocks unpaid order with 403 even when authorized; succeeds 200 after admin payment verify
    const unpaidInvRes = await request.get(`${BASE}/api/orders/${ord1Num}/invoice`, {
      headers: { 'x-guest-order-token': tok1 },
    });
    expect(unpaidInvRes.status()).toBe(403);

    const adminAuth = await request.post(`${BASE}/api/admin/auth`, { data: { token: ADMIN_SECRET } });
    const adminCookie = (adminAuth.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1] || '';
    const dbOrd1 = await prisma.order.findUnique({ where: { orderNumber: ord1Num } });
    const verRes = await request.post(`${BASE}/api/admin/orders/${ord1Num}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: `5900${suffix.slice(-8)}`, amountPaise: dbOrd1.totalPaise },
    });
    expect(verRes.status()).toBe(200);

    const paidInvRes = await request.get(`${BASE}/api/orders/${ord1Num}/invoice`, {
      headers: { 'x-guest-order-token': tok1 },
    });
    expect(paidInvRes.status()).toBe(200);
    const invJson = await paidInvRes.json();
    expect(invJson.invoice.orderNumber).toBe(ord1Num);

    // Revoking capability in DB immediately rejects subsequent access with 401 (isolated non-admin context)
    await prisma.guestOrderCapability.updateMany({
      where: { orderId: dbOrd1.id },
      data: { revokedAt: new Date() },
    });
    const guestCheckCtx = await playwright.request.newContext();
    try {
      const afterRevoke = await guestCheckCtx.get(`${BASE}/api/orders/${ord1Num}`, {
        headers: { 'x-guest-order-token': tok1 },
      });
      expect(afterRevoke.status()).toBe(401);

      // Expired capability rejects with 401
      await prisma.guestOrderCapability.updateMany({
        where: { orderId: dbOrd1.id },
        data: { revokedAt: null, expiresAt: new Date(Date.now() - 10_000) },
      });
      const afterExpiry = await guestCheckCtx.get(`${BASE}/api/orders/${ord1Num}`, {
        headers: { 'x-guest-order-token': tok1 },
      });
      expect(afterExpiry.status()).toBe(401);
    } finally {
      await guestCheckCtx.dispose();
    }
  });

  test('3. Cross-device /track enforces ORDER_TRACK OTP, anti-enumeration parity & strict TRACK_READ isolation', async ({
    browser,
    request,
    playwright,
  }) => {
    const suffix = Date.now().toString();
    const payload = makeGuestOrderPayload(`trk${suffix}`);
    const createRes = await request.post(`${BASE}/api/orders`, { data: payload });
    expect(createRes.status()).toBe(201);
    const orderNumber: string = (await createRes.json()).order.orderNumber;
    createdOrders.push(orderNumber);

    // Submit UTR so order has claimedUtr in DB — verify /track never leaks claimedUtr!
    const fakeUtr = `5511${suffix.slice(-8)}`;
    await request.post(`${BASE}/api/orders/${orderNumber}/submit-utr`, {
      data: { claimedUtr: fakeUtr },
    });

    const cleanReq = await playwright.request.newContext();
    try {
      // Old 1-step lookup without OTP rejected 401
      const noOtpRes = await cleanReq.post(`${BASE}/api/orders/track-lookup`, {
        data: { orderNumber, identifier: payload.customer.phone },
      });
      expect(noOtpRes.status()).toBe(401);

      // Anti-enumeration parity: real order vs fake order return identical 200 shape on OTP send
      const [sendReal, sendFake] = await Promise.all([
        cleanReq.post(`${BASE}/api/orders/track-lookup`, {
          data: { action: 'send', orderNumber, identifier: payload.customer.phone },
        }),
        cleanReq.post(`${BASE}/api/orders/track-lookup`, {
          data: { action: 'send', orderNumber: 'NAV-999999-NOPE', identifier: '+919800000000' },
        }),
      ]);
      expect(sendReal.status()).toBe(200);
      expect(sendFake.status()).toBe(200);
      expect(await sendReal.json()).toEqual(await sendFake.json());
    } finally {
      await cleanReq.dispose();
    }

    // Browser 2-step OTP verify on /track using DB HMAC OTP hash (never exposes raw OTP in HTTP)
    const dbOrd = await prisma.order.findUnique({ where: { orderNumber }, select: { id: true } });
    const validOtp = '618392';
    const signingSecret = (process.env.SESSION_SIGNING_SECRET || ADMIN_SECRET).trim();
    const otpHash = crypto
      .createHmac('sha256', signingSecret)
      .update(`ORDER_TRACK:${orderNumber.toLowerCase()}:${payload.customer.phone.toLowerCase()}:${validOtp}`)
      .digest('hex');

    await prisma.otpVerification.create({
      data: {
        identifier: `${orderNumber.toLowerCase()}:${payload.customer.phone.toLowerCase()}`,
        orderId: dbOrd.id,
        purpose: 'ORDER_TRACK',
        codeHash: otpHash,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
    });

    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      const verifyApiRes = await page.request.post(`${BASE}/api/orders/track-lookup`, {
        data: {
          action: 'verify',
          orderNumber,
          identifier: payload.customer.phone,
          otp: validOtp,
        },
      });
      expect(verifyApiRes.status()).toBe(200);
      const trackJson = await verifyApiRes.json();

      // Strict redaction assertions on /track JSON
      const rawStr = JSON.stringify(trackJson);
      expect(rawStr).not.toContain('Atelier Lane');
      expect(rawStr).not.toContain(payload.customer.phone);
      expect(rawStr).not.toContain(payload.customer.email);
      expect(rawStr).not.toContain(fakeUtr);
      expect(trackJson.order.shippingAddress).toBeUndefined();
      expect(trackJson.order.destinationSummary.city).toBe('Bengaluru');

      // TRACK_READ cookie/token CANNOT access /orders/[orderNumber] detail, /invoice, /cancel, or /submit-utr
      const setTrackCookie = verifyApiRes.headers()['set-cookie'] || '';
      const trackToken = setTrackCookie.match(new RegExp(`nava_track_${orderNumber}=([^;]+)`))?.[1] || '';
      expect(trackToken).toMatch(/^[0-9a-f]{64}$/);
      expect(setTrackCookie).toContain('Path=/api/orders/track-lookup');

      const escalations = await Promise.all([
        page.request.get(`${BASE}/api/orders/${orderNumber}`, { headers: { 'x-guest-order-token': trackToken } }),
        page.request.get(`${BASE}/api/orders/${orderNumber}/invoice`, { headers: { 'x-guest-order-token': trackToken } }),
        page.request.post(`${BASE}/api/orders/${orderNumber}/submit-utr`, {
          headers: { 'x-guest-order-token': trackToken },
          data: { claimedUtr: '552233445566' },
        }),
        page.request.post(`${BASE}/api/orders/${orderNumber}/cancel`, {
          headers: { 'x-guest-order-token': trackToken },
          data: { reason: 'Escalation test' },
        }),
      ]);
      for (const esc of escalations) {
        expect(esc.status()).toBe(403);
      }
    } finally {
      await ctx.close();
    }
  });

  test('4. Session-first stock-hoarding cap blocks 4th unpaid hold per session/contact (429 + Retry-After) while shared IP buyers succeed', async ({
    playwright,
  }) => {
    const suffix = Date.now().toString();
    const sharedNatIp = `203.0.113.${Math.floor(Math.random() * 200) + 10}`;

    // Single hoarder context places 3 active PENDING holds -> succeeds; 4th -> 429 + Retry-After
    const hoarderCtx = await playwright.request.newContext({
      extraHTTPHeaders: { 'x-forwarded-for': sharedNatIp },
    });
    const hoardedNums: string[] = [];
    try {
      for (let i = 1; i <= 3; i++) {
        const res = await hoarderCtx.post(`${BASE}/api/orders`, {
          data: makeGuestOrderPayload(`hd${i}${suffix}`, `hoard.${suffix}@example.in`),
        });
        expect(res.status()).toBe(201);
        const ordNum = (await res.json()).order.orderNumber;
        hoardedNums.push(ordNum);
        createdOrders.push(ordNum);
      }

      const fourthRes = await hoarderCtx.post(`${BASE}/api/orders`, {
        data: makeGuestOrderPayload(`hd4${suffix}`, `hoard.${suffix}@example.in`),
      });
      expect(fourthRes.status()).toBe(429);
      expect(Number(fourthRes.headers()['retry-after'])).toBeGreaterThanOrEqual(30);

      // Cancelling 1 active hold releases slot -> fresh order succeeds cleanly
      const cancelRes = await hoarderCtx.post(`${BASE}/api/orders/${hoardedNums[0]}/cancel`, {
        data: { reason: 'Freeing reservation slot' },
      });
      expect(cancelRes.status()).toBe(200);

      const replacementRes = await hoarderCtx.post(`${BASE}/api/orders`, {
        data: makeGuestOrderPayload(`hd5${suffix}`, `hoard.${suffix}@example.in`),
      });
      expect(replacementRes.status()).toBe(201);
      createdOrders.push((await replacementRes.json()).order.orderNumber);
    } finally {
      await hoarderCtx.dispose();
    }

    // Distinct legitimate shopper sharing exact same NAT IP still succeeds without being blocked!
    const peerBuyerCtx = await playwright.request.newContext({
      extraHTTPHeaders: { 'x-forwarded-for': sharedNatIp },
    });
    try {
      const peerPhoneSuffix = `7${suffix.slice(-5)}`;
      const peerRes = await peerBuyerCtx.post(`${BASE}/api/orders`, {
        data: makeGuestOrderPayload(`nat${peerPhoneSuffix}`, `peer.${suffix}@example.in`),
      });
      expect(peerRes.status()).toBe(201);
      createdOrders.push((await peerRes.json()).order.orderNumber);
    } finally {
      await peerBuyerCtx.dispose();
    }
  });
});
