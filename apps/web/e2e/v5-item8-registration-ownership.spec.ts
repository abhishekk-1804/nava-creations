import { test, expect } from '@playwright/test';
import { WalletService } from '../lib/wallet-service';
import { ReviewService } from '../lib/review-service';
import {
  prepareSignedEmailVerificationUrl,
  prepareTestRegistrationOtp,
  registerAndVerifyCustomerApi,
  verifyRegistrationUiStep,
} from './helpers/auth-test-helper';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';

const { prisma } = require('@nava/db');

function makeGuestOrderPayload(suffix: string, contact: { name: string; email: string; phone: string }) {
  return {
    items: [{ variantId: 'var-1-24', quantity: 1 }],
    customer: {
      name: contact.name,
      phone: contact.phone,
      email: contact.email,
    },
    shippingAddress: {
      name: contact.name,
      phone: contact.phone,
      email: contact.email,
      addressLine1: `44 Silk Loom Lane, Suite ${suffix}`,
      city: 'Bengaluru',
      stateCode: '29',
      stateName: 'Karnataka',
      postalCode: '560001',
    },
    paymentMethod: 'COD' as const,
  };
}

test.describe('Item 8 — Customer Registration Ownership Verification & Anti-Enumeration', () => {
  const suiteStart = new Date();

  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });

  test('1. Registering with someone else email/phone keeps uniform anti-enumeration response, rate limits, and never issues a takeover session', async ({
    request,
  }) => {
    const ts = Date.now();
    const victimEmail = `victim_takeover_${ts}@example.in`;
    const victimPhone = `+919844${ts.toString().slice(-6)}`;
    const { user: victim, sessionCookie: victimCookie } = await registerAndVerifyCustomerApi(
      request,
      prisma,
      {
        name: 'Victim Account Owner',
        identifier: victimEmail,
        password: 'VictimPassword123!',
      },
      { 'x-forwarded-for': '198.51.100.10' }
    );

    // Attach a verified phone and an order to victim account
    await prisma.user.update({
      where: { id: victim.id },
      data: { phone: victimPhone },
    });
    const orderRes = await request.post('/api/orders', {
      headers: { Cookie: `nava_customer_session=${victimCookie}` },
      data: makeGuestOrderPayload(`${ts}a`, {
        name: 'Victim Account Owner',
        email: victimEmail,
        phone: victimPhone,
      }),
    });
    expect(orderRes.status()).toBe(201);

    const beforeVictim = await prisma.user.findUnique({ where: { id: victim.id } });

    // Attacker tries registering with victim's email AND a brand new unused email from separate IPs
    const dupEmailRes = await request.post('/api/auth/register', {
      headers: { 'x-forwarded-for': '198.51.100.11' },
      data: {
        name: 'Attacker Overwrite',
        identifier: victimEmail,
        password: 'AttackerPassword999!',
      },
    });
    const freshEmailRes = await request.post('/api/auth/register', {
      headers: { 'x-forwarded-for': '198.51.100.12' },
      data: {
        name: 'Attacker Overwrite',
        identifier: `fresh_probe_${ts}@example.in`,
        password: 'AttackerPassword999!',
      },
    });

    // Uniform HTTP status, zero Set-Cookie, identical JSON body
    expect(dupEmailRes.status()).toBe(201);
    expect(freshEmailRes.status()).toBe(201);
    expect(dupEmailRes.headers()['set-cookie']).toBeUndefined();
    expect(freshEmailRes.headers()['set-cookie']).toBeUndefined();
    const dupEmailBody = await dupEmailRes.json();
    const freshEmailBody = await freshEmailRes.json();
    expect(dupEmailBody).toEqual(freshEmailBody);
    expect(dupEmailBody.verificationRequired).toBe(true);
    expect(dupEmailBody.user).toBeUndefined();

    // Attacker tries registering with victim's normalized-variant phone (0 + 10 digits)
    const dupPhoneRes = await request.post('/api/auth/register', {
      headers: { 'x-forwarded-for': '198.51.100.13' },
      data: {
        name: 'Phone Probe Attacker',
        identifier: `0${victimPhone.replace('+91', '')}`,
        password: 'AttackerPassword999!',
      },
    });
    const freshPhoneRes = await request.post('/api/auth/register', {
      headers: { 'x-forwarded-for': '198.51.100.14' },
      data: {
        name: 'Phone Probe Attacker',
        identifier: `+919843${ts.toString().slice(-6)}`,
        password: 'AttackerPassword999!',
      },
    });
    expect(dupPhoneRes.status()).toBe(201);
    expect(freshPhoneRes.status()).toBe(201);
    expect(dupPhoneRes.headers()['set-cookie']).toBeUndefined();
    expect(freshPhoneRes.headers()['set-cookie']).toBeUndefined();
    expect(await dupPhoneRes.json()).toEqual(await freshPhoneRes.json());

    // Victim DB record untouched & attacker cannot complete verify-registration against victim
    const afterVictim = await prisma.user.findUnique({ where: { id: victim.id } });
    expect(afterVictim?.passwordHash).toBe(beforeVictim?.passwordHash);
    expect(afterVictim?.name).toBe('Victim Account Owner');

    const bogusVerify = await request.post('/api/auth/verify-registration', {
      headers: { 'x-forwarded-for': '198.51.100.15' },
      data: { identifier: victimEmail, otp: '123456' },
    });
    expect(bogusVerify.status()).toBe(401);
    expect(bogusVerify.headers()['set-cookie']).toBeUndefined();

    // Per-identifier rate limit blocks flooding on 6th attempt
    let hit429 = false;
    for (let i = 0; i < 7; i++) {
      const rlRes = await request.post('/api/auth/register', {
        headers: { 'x-forwarded-for': `198.51.100.${20 + i}` },
        data: {
          name: 'Rate Limit Probe',
          identifier: `ratelimit_${ts}@example.in`,
          password: 'Password123!',
        },
      });
      if (rlRes.status() === 429) {
        hit429 = true;
        break;
      }
    }
    expect(hit429).toBe(true);
  });

  test('2. Unverified registration/user never links or exposes guest orders, addresses, wallet cashback, or verified-purchase reviews', async ({
    request,
  }) => {
    const ts = Date.now();
    const victimGuestEmail = `guest_isolation_${ts}@example.in`;
    const victimGuestPhone = `+919842${ts.toString().slice(-6)}`;

    // 1. Place guest order and age it past delivery return window
    const guestOrdRes = await request.post('/api/orders', {
      data: makeGuestOrderPayload(`${ts}b`, {
        name: 'Real Guest Patron',
        email: victimGuestEmail,
        phone: victimGuestPhone,
      }),
    });
    expect(guestOrdRes.status()).toBe(201);
    const guestOrderNumber = (await guestOrdRes.json()).order.orderNumber;
    const regProducts = await prisma.product.findUnique({
      where: { slug: 'ruby-jadau-bridal-chuda' },
      select: { id: true, slug: true },
    });

    await prisma.order.update({
      where: { orderNumber: guestOrderNumber },
      data: {
        status: 'DELIVERED',
        paymentState: 'delivered',
        updatedAt: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
      },
    });

    // 2. Initiate unverified registration -> NO user created, NO order linked, NO cashback attributed
    const initReg = await request.post('/api/auth/register', {
      headers: { 'x-forwarded-for': '198.51.100.30' },
      data: {
        name: 'Unverified Registrant',
        identifier: victimGuestEmail,
        password: 'Password123!',
      },
    });
    expect(initReg.status()).toBe(201);
    expect(initReg.headers()['set-cookie']).toBeUndefined();

    const userBeforeVerify = await prisma.user.findFirst({ where: { email: victimGuestEmail } });
    expect(userBeforeVerify).toBeNull();

    const orderBeforeVerify = await prisma.order.findUnique({ where: { orderNumber: guestOrderNumber } });
    expect(orderBeforeVerify?.userId).toBeNull();

    // Cashback attribution must refuse unlinked/unverified match
    const cashbackBefore = await WalletService.creditOrderCashbackIfEligible(guestOrderNumber);
    expect(cashbackBefore.credited).toBe(false);

    // Anonymous review claiming guest email/phone without verified session must NOT earn verifiedPurchase
    const anonRevRes = await request.post('/api/products/ruby-jadau-bridal-chuda/reviews', {
      data: {
        rating: 5,
        reviewerName: 'Unverified Spoof',
        reviewerEmail: victimGuestEmail,
        reviewerPhone: victimGuestPhone,
        title: 'Unverified attempt',
        comment: 'Should not auto-verify without verified ownership.',
        isTest: true,
      },
    });
    expect(anonRevRes.status()).toBe(201);
    const anonRevBody = await anonRevRes.json();
    expect(anonRevBody.review.verifiedPurchase).toBe(false);
    if (anonRevBody.review?.id) {
      await prisma.auditLog.deleteMany({ where: { id: anonRevBody.review.id } });
    }

    // 3. Even if an unverified User row exists directly in DB (without CONTACT_VERIFIED audit log),
    // logging in with password must NOT auto-link, claim without token, get cashback, or verify reviews!
    const { hashPassword } = await import('../lib/customer-auth');
    const unverifiedEmail = `unverified_db_${ts}@example.in`;
    const unverifiedUser = await prisma.user.create({
      data: {
        name: 'Unverified DB User',
        email: unverifiedEmail,
        phone: victimGuestPhone,
        passwordHash: await hashPassword('Password123!'),
        role: 'CUSTOMER',
        isActive: true,
      },
    });
    // Place another guest order matching unverifiedEmail
    const guestOrd2Res = await request.post('/api/orders', {
      data: makeGuestOrderPayload(`${ts}c`, {
        name: 'Real Guest Two',
        email: unverifiedEmail,
        phone: `+919841${ts.toString().slice(-6)}`,
      }),
    });
    const guestOrder2Number = (await guestOrd2Res.json()).order.orderNumber;

    const loginRes = await request.post('/api/auth/login', {
      headers: { 'x-forwarded-for': '198.51.100.31' },
      data: {
        identifier: unverifiedEmail,
        password: 'Password123!',
      },
    });
    expect(loginRes.status()).toBe(200);
    const setCookieHeader = loginRes.headers()['set-cookie'] || '';
    const sessionMatch = setCookieHeader.match(/nava_customer_session=([^;]+)/);
    expect(sessionMatch?.[1]).toBeTruthy();
    const unverifiedCookieHeader = `nava_customer_session=${sessionMatch![1]}`;

    const ordersRes = await request.get('/api/customer/orders', {
      headers: { Cookie: unverifiedCookieHeader },
    });
    expect(ordersRes.status()).toBe(200);
    expect((await ordersRes.json()).orders).toHaveLength(0);

    const addressesRes = await request.get('/api/customer/addresses', {
      headers: { Cookie: unverifiedCookieHeader },
    });
    expect(addressesRes.status()).toBe(200);
    expect((await addressesRes.json()).addresses).toHaveLength(0);

    const claimWithoutToken = await request.post('/api/customer/orders/claim', {
      headers: { Cookie: unverifiedCookieHeader },
      data: { orderNumber: guestOrder2Number },
    });
    expect(claimWithoutToken.status()).toBe(422);

    const stillUnverifiedOrder = await prisma.order.findUnique({ where: { orderNumber: guestOrder2Number } });
    expect(stillUnverifiedOrder?.userId).toBeNull();

    const verifiedPurchaseViaUnverified = await ReviewService.verifyPurchase({
      productId: regProducts!.id,
      productSlug: regProducts!.slug,
      userId: unverifiedUser.id,
      email: unverifiedEmail,
      phone: victimGuestPhone,
      verifiedContacts: false,
    });
    expect(verifiedPurchaseViaUnverified).toBe(false);
  });

  test('3. Browser Email registration verifies via single-use signed link and links ONLY verified email guest orders', async ({
    browser,
    request,
  }) => {
    const ts = Date.now();
    const emailAddr = `signed_link_${ts}@example.in`;
    const unrelatedPhone = `+919840${ts.toString().slice(-6)}`;

    // Guest order matching emailAddr (should link after signed email link verification)
    const emailGuestOrd = await request.post('/api/orders', {
      data: makeGuestOrderPayload(`${ts}d`, {
        name: 'Email Guest Patron',
        email: emailAddr,
        phone: `+919839${ts.toString().slice(-6)}`,
      }),
    });
    const emailOrderNumber = (await emailGuestOrd.json()).order.orderNumber;

    // Guest order matching ONLY another phone (must NOT link)
    const otherGuestOrd = await request.post('/api/orders', {
      data: makeGuestOrderPayload(`${ts}e`, {
        name: 'Other Patron',
        email: `other_${ts}@example.in`,
        phone: unrelatedPhone,
      }),
    });
    const otherOrderNumber = (await otherGuestOrd.json()).order.orderNumber;

    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto('/login');
    await page.locator('[data-testid="login-mode-register-tab"]').click();
    await page.fill('#reg-name', 'Signed Link Patron');
    await page.fill('#reg-identifier', emailAddr);
    await page.fill('#reg-password', 'Secret123!');
    await page.locator('form button[type="submit"]').click();

    await expect(page.locator('[data-testid="registration-verification-notice"]')).toBeVisible({
      timeout: 10000,
    });
    // Must stay unauthenticated on /login before link click
    await expect(page).toHaveURL(/\/login/);

    const verifyUrl = await prepareSignedEmailVerificationUrl(prisma, emailAddr, '/account');
    await page.goto(verifyUrl);
    await expect(page).toHaveURL(/\/account/, { timeout: 15000 });
    await expect(page.locator('h1')).toContainText('Signed Link Patron');

    // Only email-matched guest order was linked
    const ordersRes = await ctx.request.get('/api/customer/orders');
    expect(ordersRes.status()).toBe(200);
    const linkedNumbers = ((await ordersRes.json()).orders || []).map((o: any) => o.orderNumber);
    expect(linkedNumbers).toContain(emailOrderNumber);
    expect(linkedNumbers).not.toContain(otherOrderNumber);

    // Replaying the same signed link a 2nd time fails cleanly (single-use)
    const replayRes = await request.get(verifyUrl);
    expect(replayRes.status()).toBe(401);

    await ctx.close();
  });

  test('4. Browser Phone registration verifies via 6-digit OTP (rejecting wrong code) and links ONLY verified phone guest orders', async ({
    browser,
    request,
  }) => {
    const ts = Date.now();
    const mobile = `+919838${ts.toString().slice(-6)}`;

    const phoneGuestOrd = await request.post('/api/orders', {
      data: makeGuestOrderPayload(`${ts}f`, {
        name: 'Phone Guest Patron',
        email: `phone_guest_${ts}@example.in`,
        phone: mobile,
      }),
    });
    const phoneOrderNumber = (await phoneGuestOrd.json()).order.orderNumber;

    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto('/login');
    await page.locator('[data-testid="login-mode-register-tab"]').click();
    await page.fill('#reg-name', 'Phone Verified Patron');
    await page.fill('#reg-identifier', mobile);
    await page.fill('#reg-password', 'Secret123!');
    await page.locator('form button[type="submit"]').click();

    await expect(page.locator('[data-testid="registration-verification-notice"]')).toBeVisible({
      timeout: 10000,
    });
    await prepareTestRegistrationOtp(prisma, mobile, '778899');

    // Wrong OTP must fail cleanly and NOT authenticate
    await page.locator('[data-testid="reg-verify-otp-input"]').fill('000000');
    await page.locator('[data-testid="reg-verify-submit-btn"]').click();
    await expect(page.locator('[data-testid="login-error-banner"]')).toBeVisible({ timeout: 10000 });
    await expect(page).toHaveURL(/\/login/);

    // Valid OTP completes verified registration & links phone guest order
    await verifyRegistrationUiStep(page, prisma, mobile, '778899');
    await expect(page.locator('h1')).toContainText('Phone Verified Patron');

    const ordersRes = await ctx.request.get('http://127.0.0.1:3000/api/customer/orders');
    expect(ordersRes.status()).toBe(200);
    const linkedNumbers = ((await ordersRes.json()).orders || []).map((o: any) => o.orderNumber);
    expect(linkedNumbers).toContain(phoneOrderNumber);

    await ctx.close();
  });
});
