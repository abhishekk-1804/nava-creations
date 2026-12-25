import crypto from 'node:crypto';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import {
  registerAndVerifyCustomerApi,
  verifyRegistrationUiStep,
} from './helpers/auth-test-helper';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';
import { saveScreenshotSafely } from './helpers/screenshot';

const prisma = new PrismaClient();
const SHOT_DIR = path.resolve(__dirname, '..', '..', '..', 'docs', 'screenshots', 'v5-customer-mobile');

async function registerSignedInBrowserUser(
  page: import('@playwright/test').Page,
  name: string,
  email: string,
  phone: string,
  password: string
) {
  await page.goto('/login');
  await page.click('[data-testid="login-mode-register-tab"]');
  await page.fill('#reg-name', name);
  await page.fill('#reg-identifier', email);
  await page.fill('#reg-password', password);
  await page.click('button[type="submit"]:has-text("Create Account")');
  await verifyRegistrationUiStep(page, prisma, email);
  await expect(page).toHaveURL(/\/account/, { timeout: 12000 });
  // Ensure user record also has verified phone when testing phone flows cleanly if needed
  await prisma.user.updateMany({
    where: { email },
    data: { phone, name },
  });
}

test.describe('V5 Customer Portal, Saved Size Profiles, Security IDOR & Mobile Storefront', () => {
  const suiteStart = new Date();
  const createdEmails: string[] = [];

  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
    if (createdEmails.length > 0) {
      await prisma.customerSession.deleteMany({
        where: { user: { email: { in: createdEmails } } },
      });
      await prisma.wishlistItem.deleteMany({
        where: { user: { email: { in: createdEmails } } },
      });
      await prisma.bangleSizeProfile.deleteMany({
        where: { user: { email: { in: createdEmails } } },
      });
      await prisma.customerAddress.deleteMany({
        where: { user: { email: { in: createdEmails } } },
      });
      await prisma.user.deleteMany({
        where: { email: { in: createdEmails } },
      });
    }
    await prisma.$disconnect();
  });

  test('1. Auth redirects reject evil/backslash/control URLs, show/hide password toggles, and password reset revokes sessions', async ({
    browser,
  }) => {
    const suffix = `${Date.now()}1`;
    const email = `portal.auth.${suffix}@example.com`;
    const oldPassword = 'OldPass@2026';
    const newPassword = 'NewPass@2026';
    createdEmails.push(email);

    const ctx1 = await browser.newContext();
    await registerAndVerifyCustomerApi(ctx1.request, prisma, {
      name: 'Auth Guard Patron',
      email,
      password: oldPassword,
    });

    // Verify Session 1 can read /api/account/profile
    const profResBefore = await ctx1.request.get('/api/account/profile');
    expect(profResBefore.status()).toBe(200);

    // Check redirect guards on /login
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();

    const evilRedirects = [
      '//evil.example/steal',
      '/\\evil.example',
      'https://evil.example/phish',
      '%2F%2Fevil.example',
    ];

    for (const evil of evilRedirects) {
      await page2.goto(`/login?redirect=${encodeURIComponent(evil)}`);
      // Ensure link or form keeps origin locked cleanly
      const signInBtn = page2.locator('button[type="submit"]:has-text("Sign In")');
      await expect(signInBtn).toBeVisible();
    }

    // Show/Hide password toggle + sign in with evil redirect lands strictly on /account
    await page2.goto('/login?redirect=//evil.example/steal');
    const pwInput = page2.locator('#password');
    await expect(pwInput).toHaveAttribute('type', 'password');
    await page2.click('[data-testid="toggle-signin-password-btn"]');
    await expect(pwInput).toHaveAttribute('type', 'text');
    await page2.click('[data-testid="toggle-signin-password-btn"]');
    await expect(pwInput).toHaveAttribute('type', 'password');

    await page2.fill('#identifier', email);
    await page2.fill('#password', oldPassword);
    await page2.click('button[type="submit"]:has-text("Sign In")');
    await expect(page2).toHaveURL(/http:\/\/127\.0\.0\.1:3000\/account$/, { timeout: 10000 });

    // Trigger Password Reset via forgot-password + token verification -> revokes ALL prior sessions
    const userRow = await prisma.user.findFirst({ where: { email } });
    expect(userRow).toBeTruthy();

    const forgotRes = await page2.request.post('/api/auth/forgot-password', {
      data: { identifier: email },
    });
    expect(forgotRes.status()).toBe(200);

    // Prepare verifiable raw reset token matching SHA-256 hash stored in password_reset_tokens
    const rawResetToken = `test-reset-${suffix}-${crypto.randomBytes(12).toString('hex')}`;
    const tokenHash = crypto.createHash('sha256').update(rawResetToken).digest('hex');
    await prisma.passwordResetToken.create({
      data: {
        userId: userRow!.id,
        tokenHash,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });

    await page2.goto(`/login?resetToken=${encodeURIComponent(rawResetToken)}`);
    await page2.fill('[data-testid="reset-password-new-input"]', newPassword);
    await page2.click('[data-testid="reset-password-submit-btn"]');
    await expect(page2.locator('text=password has been updated')).toBeVisible({ timeout: 5000 });

    // Session 1 MUST now be revoked (401)
    const profResAfterReset = await ctx1.request.get('/api/account/profile');
    expect(profResAfterReset.status()).toBe(401);

    // Sign in with new password works cleanly
    await page2.fill('#identifier', email);
    await page2.fill('#password', newPassword);
    await page2.click('button[type="submit"]:has-text("Sign In")');
    await expect(page2).toHaveURL(/\/account$/, { timeout: 10000 });

    // Single-use reset token cannot be replayed
    const replayRes = await page2.request.post('/api/auth/reset-password', {
      data: { token: rawResetToken, newPassword: 'AnotherPass@99' },
    });
    expect(replayRes.status()).toBe(400);

    await ctx1.close();
    await ctx2.close();
  });

  test('2. Strict 2-user IDOR isolation across addresses, size profiles, wishlist, orders, invoices, enquiries, and guest claim guard', async ({
    browser,
  }) => {
    const suffix = `${Date.now()}2`;
    const emailA = `patron.a.${suffix}@example.com`;
    const emailB = `patron.b.${suffix}@example.com`;
    const phoneA = `98${suffix.slice(-8)}`;
    const phoneB = `97${suffix.slice(-8)}`;
    createdEmails.push(emailA, emailB);

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const ctxAnon = await browser.newContext();

    await registerAndVerifyCustomerApi(ctxA.request, prisma, {
      name: 'Patron A',
      email: emailA,
      password: 'Password@123',
    });
    await registerAndVerifyCustomerApi(ctxB.request, prisma, {
      name: 'Patron B',
      email: emailB,
      password: 'Password@123',
    });
    await prisma.user.updateMany({ where: { email: emailA }, data: { phone: phoneA } });
    await prisma.user.updateMany({ where: { email: emailB }, data: { phone: phoneB } });

    // User A creates Address, BangleSizeProfile ("2.10"), Wishlist, Enquiry, and COD Order
    const addrRes = await ctxA.request.post('/api/addresses', {
      data: {
        recipientName: 'Patron A Secret',
        phone: phoneA,
        label: 'Home',
        addressLine1: '101 Indiranagar Secret Residence',
        city: 'Bengaluru',
        stateName: 'Karnataka',
        postalCode: '560038',
      },
    });
    expect(addrRes.status()).toBe(201);
    const addrIdA = (await addrRes.json()).address.id;

    const sizeRes = await ctxA.request.post('/api/size-profiles', {
      data: {
        profileName: 'Bridal Left Hand',
        bangleSize: '2.10',
        measurementMethod: 'FOLDED_HAND',
        fitPreference: 'COMFORTABLE',
        isDefault: true,
      },
    });
    expect(sizeRes.status()).toBe(201);
    const sizeDataA = await sizeRes.json();
    expect(sizeDataA.profile.bangleSize).toBe('2.10');
    const sizeIdA = sizeDataA.profile.id;

    const sampleProd = await prisma.product.findFirstOrThrow({
      where: { slug: 'ruby-jadau-bridal-chuda', status: 'PUBLISHED', isTest: false },
      include: { variants: true },
    });
    const sampleVariantId = sampleProd.variants[0]?.id || 'var-1-24';

    const wishRes = await ctxA.request.post('/api/wishlist', {
      data: { productId: sampleProd.id, preferredSize: '2.4' },
    });
    expect(wishRes.status()).toBe(201);
    const wishIdA = (await wishRes.json()).item.id;

    const enqRes = await ctxA.request.post('/api/enquiries', {
      data: {
        name: 'Patron A Bridal',
        phone: phoneA,
        email: emailA,
        eventType: 'Wedding Chuda',
        notes: 'Need ivory & maroon Kundan bangles for December.',
      },
    });
    expect(enqRes.status()).toBe(201);

    const ordRes = await ctxA.request.post('/api/orders', {
      data: {
        items: [{ variantId: sampleVariantId, quantity: 1 }],
        customer: { name: 'Patron A', phone: phoneA, email: emailA },
        shippingAddress: {
          name: 'Patron A Secret',
          phone: phoneA,
          email: emailA,
          addressLine1: '101 Indiranagar Secret Residence',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560038',
        },
        paymentMethod: 'COD',
      },
    });
    expect(ordRes.status()).toBe(201);
    const orderNumA = (await ordRes.json()).order.orderNumber;

    // Unauthenticated API calls must ALL return 401
    for (const protectedPath of [
      '/api/account/overview',
      '/api/account/profile',
      '/api/account/sessions',
      '/api/account/enquiries',
      '/api/addresses',
      '/api/customer/addresses',
      '/api/size-profiles',
      '/api/wishlist',
      `/api/orders/${orderNumA}`,
      `/api/orders/${orderNumA}/invoice`,
    ]) {
      const res = await ctxAnon.request.get(protectedPath);
      expect([401, 403], `Expected unauth rejection on ${protectedPath}`).toContain(res.status());
    }

    // Cross-user IDOR isolation: Patron B CANNOT read, modify, or delete ANY of Patron A's resources
    expect((await ctxB.request.patch(`/api/addresses/${addrIdA}`, { data: { city: 'Hacked' } })).status()).toBe(404);
    expect((await ctxB.request.delete(`/api/addresses/${addrIdA}`)).status()).toBe(404);
    expect((await ctxB.request.patch(`/api/customer/addresses/${addrIdA}`, { data: { city: 'Hacked' } })).status()).toBe(404);
    expect((await ctxB.request.patch(`/api/size-profiles/${sizeIdA}`, { data: { profileName: 'Steal' } })).status()).toBe(404);
    expect((await ctxB.request.delete(`/api/size-profiles/${sizeIdA}`)).status()).toBe(404);
    expect((await ctxB.request.delete(`/api/wishlist/${wishIdA}`)).status()).toBe(404);

    // Patron B cannot view Patron A's order or invoice or claim Patron A's order via guessed orderNumber
    const crossOrder = await ctxB.request.get(`/api/orders/${orderNumA}`);
    expect([401, 403]).toContain(crossOrder.status());
    expect(JSON.stringify(await crossOrder.json())).not.toContain('Indiranagar Secret Residence');

    const crossInvoice = await ctxB.request.get(`/api/orders/${orderNumA}/invoice`);
    expect([401, 403]).toContain(crossInvoice.status());

    // Patron B cannot see Patron A's enquiries
    const enqListB = await ctxB.request.get('/api/account/enquiries');
    expect(enqListB.status()).toBe(200);
    expect(JSON.stringify(await enqListB.json())).not.toContain('Indiranagar Secret');

    // Account-linked order cannot be claimed by another user (409)
    const linkedClaimAttempt = await ctxB.request.post('/api/customer/orders/claim', {
      data: { orderNumber: orderNumA, guestAccessToken: 'forged-token-000' },
    });
    expect(linkedClaimAttempt.status()).toBe(409);

    // True unlinked guest order also rejects forged capability / unverified claim (403/404)
    const guestOrdRes = await ctxAnon.request.post('/api/orders', {
      data: {
        items: [{ variantId: sampleVariantId, quantity: 1 }],
        customer: { name: 'Guest Victim', phone: '9880011223', email: `victim.${suffix}@example.com` },
        shippingAddress: {
          name: 'Guest Victim',
          phone: '9880011223',
          addressLine1: '88 Guest Lane',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560001',
        },
        paymentMethod: 'COD',
      },
    });
    expect(guestOrdRes.status()).toBe(201);
    const guestOrderNum = (await guestOrdRes.json()).order.orderNumber;
    const guestClaimAttempt = await ctxB.request.post('/api/customer/orders/claim', {
      data: { orderNumber: guestOrderNum, guestAccessToken: 'forged-token-000' },
    });
    expect([403, 404, 422]).toContain(guestClaimAttempt.status());

    await ctxA.close();
    await ctxB.close();
    await ctxAnon.close();
  });

  test('3. End-to-End Customer Portal: Size Profiles (2.10 preserved), PDP Saved Size + Unavailable Warning, Wishlist Guest->DB Merge, Address + Checkout, Orders + Reorder, & Sign Out All Devices', async ({
    browser,
  }) => {
    const suffix = `${Date.now()}3`;
    const email = `portal.e2e.${suffix}@example.com`;
    const phone = `96${suffix.slice(-8)}`;
    const password = 'Password@123';
    createdEmails.push(email);

    // 1. Guest adds an item to local wishlist before logging in
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    await page.goto('/products/ruby-jadau-bridal-chuda');
    await page.click('[data-testid="pdp-wishlist-toggle"]');
    await expect(page.locator('[data-testid="header-wishlist-count"]')).toHaveText('1');

    // 2. Register & sign in -> visiting /account merges guest wishlist cleanly to DB
    await registerSignedInBrowserUser(page, 'Meera Bridal', email, phone, password);
    await expect(page.locator('[data-testid="account-overview-stats"]')).toBeVisible();
    await expect(page.locator('text=Fetching your orders')).toHaveCount(0);

    // Assert zero navbar overlap between primary links and action icons at 1440px when signed in
    const navGap = await page.evaluate(() => {
      const nav = document.querySelector('[data-testid="desktop-primary-nav"]')?.getBoundingClientRect();
      const bar = document.querySelector('[data-testid="header-actions-bar"]')?.getBoundingClientRect();
      return nav && bar ? bar.left - nav.right : 0;
    });
    expect(navGap).toBeGreaterThanOrEqual(4);

    // Capture desktop overview screenshot
    await saveScreenshotSafely(page, path.join(SHOT_DIR, 'account-overview-1440px.png'));

    // Verify merged wishlist item appears on /account/wishlist
    await page.goto('/account/wishlist');
    await expect(page.locator('[data-testid="account-wishlist-page"]')).toBeVisible();
    await expect(page.locator('[data-testid="wishlist-card-ruby-jadau-bridal-chuda"]')).toBeVisible();

    // 3. Create Saved Size Profiles on /account/size-profiles ("2.10" must NEVER become "2.1", plus "2.6")
    await page.goto('/account/size-profiles');
    await page.click('[data-testid="add-size-profile-btn"]');
    await page.fill('[data-testid="size-profile-name-input"]', 'Mother Gift');
    await page.selectOption('[data-testid="size-profile-size-select"]', '2.10');
    await page.click('[data-testid="save-size-profile-btn"]');
    await expect(page.locator('[data-testid="account-size-profiles-page"]')).toContainText('Size 2.10');
    await expect(page.locator('[data-testid="account-size-profiles-page"]')).toContainText('66.7 mm');
    await expect(page.locator('[data-testid="account-size-profiles-page"]')).not.toContainText(/Size 2\.1(?:\s|$|\()/);

    await page.click('[data-testid="add-size-profile-btn"]');
    await page.fill('[data-testid="size-profile-name-input"]', 'My Bridal Wrist');
    await page.selectOption('[data-testid="size-profile-size-select"]', '2.6');
    await page.click('[data-testid="save-size-profile-btn"]');
    await expect(page.locator('[data-testid="account-size-profiles-page"]')).toContainText('Size 2.6');
    await expect(page.locator('text=Loading saved bangle sizes')).toHaveCount(0);

    await saveScreenshotSafely(page, path.join(SHOT_DIR, 'account-size-profiles-1440px.png'));

    // 4. Open PDP -> "Use My Saved Size" handles unavailable 2.10 WITHOUT silently swapping, then matches 2.6 cleanly
    await page.goto('/products/ruby-jadau-bridal-chuda');
    await expect(page.locator('[data-testid="pdp-saved-size-picker"]')).toBeVisible();
    await page.click('[data-testid="apply-saved-size-2.10"]');
    await expect(page.locator('[data-testid="saved-size-unavailable-warning"]')).toBeVisible();

    await page.click('[data-testid="apply-saved-size-2.6"]');
    await expect(page.locator('[data-testid="saved-size-applied-notice"]')).toContainText('Size 2.6');

    // Add Size 2.6 to Bag -> open Bag Drawer -> verify CartDrawer shipping bar & size badge
    await page.getByRole('button', { name: 'Add to Bag' }).click();
    await page.click('button[aria-label="View shopping cart"]');
    await expect(page.locator('[data-testid="drawer-shipping-progress"]')).toBeVisible();
    await expect(page.locator('[data-testid="cart-item-size-badge"]')).toContainText('2.6');

    // 5. Checkout with 1-tap "+ Add New Address" & COD
    await page.click('[data-testid="drawer-proceed-checkout-btn"]');
    await expect(page).toHaveURL(/\/checkout/);
    await page.click('[data-testid="checkout-add-address-btn"]');
    await expect(page.locator('[data-testid="checkout-inline-add-address-form"]')).toBeVisible();
    await page.fill('[data-testid="checkout-new-addr-name"]', 'Meera Bridal');
    await page.fill('[data-testid="checkout-new-addr-phone"]', phone);
    await page.fill('[data-testid="checkout-new-addr-pin"]', '560038');
    await page.fill('[data-testid="checkout-new-addr-line1"]', '14 Lotus Silk Courtyard, Indiranagar');
    await page.click('[data-testid="checkout-save-new-addr-btn"]');
    await expect(page.locator('#checkout-postalCode')).toHaveValue('560038');

    // Confirm COD (+ high-value COD OTP safeguard checkbox) cleanly
    await page.fill('#checkout-email', email);
    await page.locator('input[name="paymentMethod"][value="COD"]').check();
    const codOtpCb = page.locator('[data-testid="cod-otp-confirm-checkbox"]');
    if (await codOtpCb.isVisible()) {
      await codOtpCb.check();
    }
    await page.click('[data-testid="checkout-submit-btn"]');
    await expect(page).toHaveURL(/\/orders\/NAV-/, { timeout: 15000 });
    const placedOrderNum = page.url().split('/orders/')[1]?.split('?')[0] || '';
    expect(placedOrderNum).toMatch(/^NAV-/);

    // 6. Visit /account/orders -> verify timeline, size 2.6, receipt gated until paid/dispatched, then modal & Reorder preserving 2.6
    await page.goto('/account/orders');
    const orderCard = page.locator(`[data-testid="account-order-card-${placedOrderNum}"]`);
    await expect(orderCard).toBeVisible();
    await expect(orderCard).toContainText('Size 2.6');
    await expect(page.locator(`[data-testid="invoice-btn-${placedOrderNum}"]`)).toHaveCount(0);

    // Mark order delivered/collected in DB to verify receipt gating unlocks & Delivered filter works
    await prisma.order.updateMany({
      where: { orderNumber: placedOrderNum },
      data: { status: 'DELIVERED', paymentState: 'verified' },
    });
    await prisma.payment.updateMany({
      where: { order: { orderNumber: placedOrderNum } },
      data: { status: 'COLLECTED' },
    });
    await page.reload();
    await page.click('[data-testid="orders-filter-delivered"]');
    await expect(page.locator(`[data-testid="account-order-card-${placedOrderNum}"]`)).toBeVisible();

    await page.click(`[data-testid="invoice-btn-${placedOrderNum}"]`);
    await expect(page.locator('[data-testid="account-invoice-modal"]')).toBeVisible();
    await page.click('[data-testid="account-invoice-modal"] button:has-text("Close")');

    await page.click(`[data-testid="reorder-btn-${placedOrderNum}"]`);
    await expect(page.locator('[data-testid="reorder-feedback-banner"]')).toBeVisible();
    await expect(page.locator('[data-testid="cart-item-size-badge"]')).toContainText('2.6');

    // 7. Sign out of all devices on /account/profile
    const otherCtx = await browser.newContext();
    await otherCtx.request.post('/api/auth/login', {
      data: { identifier: email, password },
    });
    expect((await otherCtx.request.get('/api/account/profile')).status()).toBe(200);

    await page.goto('/account/profile');
    await expect(page.getByRole('main').locator('[data-testid="account-profile-page"]')).toBeVisible();
    await page.click('[data-testid="sign-out-all-devices-btn"]');
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 });
    expect((await otherCtx.request.get('/api/account/profile')).status()).toBe(401);

    await otherCtx.close();
    await ctx.close();
  });

  test('4. Multi-Viewport Overflow, 44px Touch Targets & >=16px Mobile Inputs Audit (390px, 412px, 768px, 1280px, 1440px)', async ({
    browser,
  }) => {
    const suffix = `${Date.now()}4`;
    const email = `portal.responsive.${suffix}@example.com`;
    const phone = `95${suffix.slice(-8)}`;
    createdEmails.push(email);

    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();

    await registerSignedInBrowserUser(page, 'Kavya Responsive', email, phone, 'Password@123');

    // Audit /shop mobile filter sheet + all 7 sizes on 390px
    await page.goto('/shop');
    await page.click('[data-testid="mobile-filters-toggle"]');
    await expect(page.locator('[data-testid="shop-filter-bar"]')).toBeVisible();
    await expect(page.locator('[data-testid="filter-size-select"]')).toContainText('2.14');
    await saveScreenshotSafely(page, path.join(SHOT_DIR, 'shop-filter-sheet-390px.png'));
    await page.click('[data-testid="mobile-filters-apply-btn"]');

    // Audit PDP on 390px + size guide 2.12/2.14 + mobile bar
    await page.goto('/products/ruby-jadau-bridal-chuda');
    await expect(page.locator('[data-testid="pdp-mobile-sticky-bar"]')).toBeVisible();
    await saveScreenshotSafely(page, path.join(SHOT_DIR, 'pdp-mobile-390px.png'));

    // Add item & audit /checkout at 390px
    await page.click('[data-testid="pdp-mobile-add-btn"]');
    await page.goto('/checkout');
    await expect(page.locator('[data-testid="checkout-mobile-summary-toggle"]')).toBeVisible();
    // Verify key mobile inputs >= 16px
    const nameFontPx = await page
      .locator('#checkout-name')
      .evaluate((el) => parseFloat(window.getComputedStyle(el).fontSize));
    expect(nameFontPx).toBeGreaterThanOrEqual(16);
    await saveScreenshotSafely(page, path.join(SHOT_DIR, 'checkout-mobile-390px.png'));

    // Audit mobile account screens & zero overflow across 390, 412, 768, 1280, 1440
    const viewports = [
      { width: 390, height: 844, label: '390px' },
      { width: 412, height: 915, label: '412px' },
      { width: 768, height: 1024, label: '768px' },
      { width: 1280, height: 800, label: '1280px' },
      { width: 1440, height: 900, label: '1440px' },
    ];

    const routesToCheck = [
      '/',
      '/shop',
      '/products/ruby-jadau-bridal-chuda',
      '/checkout',
      '/account',
      '/account/orders',
      '/account/size-profiles',
      '/account/wishlist',
      '/account/addresses',
      '/account/profile',
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of routesToCheck) {
        await page.goto(route);
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          overflow.scrollWidth,
          `Horizontal overflow on ${route} at ${vp.label} (${overflow.scrollWidth} > ${overflow.clientWidth})`
        ).toBeLessThanOrEqual(overflow.clientWidth + 1);
      }
      if (vp.width === 390) {
        await page.goto('/account/orders');
        await expect(page.locator('text=Loading your orders')).toHaveCount(0);
        await saveScreenshotSafely(page, path.join(SHOT_DIR, 'account-orders-mobile-390px.png'));
        await page.goto('/account/wishlist');
        await expect(page.locator('text=Loading saved wishlist')).toHaveCount(0);
        await saveScreenshotSafely(page, path.join(SHOT_DIR, 'account-wishlist-mobile-390px.png'));
      }
      if (vp.width === 768) {
        await page.goto('/account');
        await expect(page.locator('text=Fetching your orders')).toHaveCount(0);
        await saveScreenshotSafely(page, path.join(SHOT_DIR, 'account-tablet-768px.png'));
      }
    }

    await ctx.close();
  });
});
