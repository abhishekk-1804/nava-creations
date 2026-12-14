import { test, expect } from '@playwright/test';
import { createProductTestToken } from '../lib/test-product-link';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';
import { verifyRegistrationUiStep } from './helpers/auth-test-helper';
const { prisma } = require('@nava/db');

test.describe.serial('NAVA Creations — Multi-Item Cart, Atelier Wallet & Direct 1-Tap UPI Verification', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
  const timestamp = Date.now();
  const testCustomerName = `Ananya Sharma ${timestamp}`;
  const testCustomerEmail = `ananya_wallet_${timestamp}@nava-creations.in`;
  const testCustomerPhone = `+9198${Math.floor(10000000 + Math.random() * 90000000)}`;

  test.beforeEach(async () => {
    test.setTimeout(90000);
  });

  test('1. Multi-Item Cart: Non-blocking floating bar, continuous shopping, Buy Now & Milestone Progress', async ({ page }) => {
    // 1. Visit ₹1 Trial Product
    await page.goto(`/products/nava-1-rupee-upi-trial-bangle?testToken=${createProductTestToken('nava-1-rupee-upi-trial-bangle')}`);
    await page.waitForLoadState('networkidle');

    // Select Size 2.4
    const sizeButton = page.getByRole('button', { name: /Size 2\.4/i }).first();
    await expect(sizeButton).toBeVisible({ timeout: 15000 });
    await sizeButton.click();

    // 2. Click "Add to Bag"
    const addToBagBtn = page.getByRole('button', { name: 'Add to Bag' }).first();
    await addToBagBtn.click();

    // Verify non-blocking floating notification bar appears with expected microcopy
    const notificationBar = page.locator('[data-testid="cart-notification-bar"]');
    await expect(notificationBar).toBeVisible({ timeout: 10000 });
    await expect(notificationBar).toContainText('Added to Bag');
    await expect(notificationBar).toContainText('Shopping Bag (1)');

    // Click "Continue Shopping" on notification bar
    const continueShoppingBtn = page.locator('[data-testid="notification-continue-shopping-btn"]');
    await expect(continueShoppingBtn).toBeVisible();
    await continueShoppingBtn.click();
    await expect(notificationBar).not.toBeVisible({ timeout: 5000 });

    // Verify we remain on the same page (continuous shopping)
    expect(page.url()).toContain('/products/nava-1-rupee-upi-trial-bangle');

    // 3. Navigate to Shop All
    await page.goto('/shop');
    await page.waitForLoadState('networkidle');

    // Select a second product
    const secondProduct = page.locator('article h3 a').first();
    await expect(secondProduct).toBeVisible({ timeout: 10000 });
    await secondProduct.click();
    await page.waitForLoadState('networkidle');

    // Add second item to cart
    const sizeBtn2 = page.locator('button:has-text("Size 2.4"), button:has-text("Size 2.6")').first();
    if (await sizeBtn2.isVisible()) {
      await sizeBtn2.click();
    }
    const addBtn2 = page.getByRole('button', { name: 'Add to Bag' }).first();
    await addBtn2.click();

    // Verify notification bar updates to 2 items
    await expect(notificationBar).toBeVisible({ timeout: 10000 });
    await expect(notificationBar).toContainText('Shopping Bag (2)');

    // 4. Click "View Bag & Full Details" to visit /cart
    const viewBagBtn = page.locator('[data-testid="notification-view-cart-btn"]');
    await viewBagBtn.click();
    await expect(page).toHaveURL(/\/cart/, { timeout: 15000 });

    // Verify /cart page items
    await expect(page.locator('h1')).toContainText('Your Shopping Bag');
    const sizeBadges = page.locator('[data-testid="cart-item-size-badge"]');
    await expect(sizeBadges.first()).toBeVisible();

    // Verify Tiered Milestone Reward Bar
    const milestoneBar = page.locator('[data-testid="shipping-progress-bar"]');
    await expect(milestoneBar).toBeVisible();
    await expect(milestoneBar).toContainText('Free Insured Courier');
    await expect(milestoneBar).toContainText('₹250');

    // Verify "Continue Shopping" link in cart
    const cartContinueLink = page.locator('[data-testid="cart-continue-shopping-btn"]');
    await expect(cartContinueLink).toBeVisible();

    // 5. Test 1-Click "Buy Now" button on product detail
    await page.goto(`/products/nava-1-rupee-upi-trial-bangle?testToken=${createProductTestToken('nava-1-rupee-upi-trial-bangle')}`, { waitUntil: 'domcontentloaded' });
    const buyNowBtn = page.locator('[data-testid="buy-now-btn"]').first();
    await expect(buyNowBtn).toBeVisible({ timeout: 10000 });
    await buyNowBtn.click();

    // Should navigate directly to /checkout
    await expect(page).toHaveURL(/\/checkout/, { timeout: 15000 });
  });

  test('2. NAVA Atelier Wallet: Welcome Bonus, Referral Claim & Ledger Inspection', async ({ page }) => {
    // 1. Register a dedicated test customer via UI
    await page.goto('/register');
    await page.waitForLoadState('networkidle');
    await page.fill('input[type="text"]', testCustomerName);
    await page.fill('input[type="email"]', testCustomerEmail);
    await page.fill('input[type="tel"]', testCustomerPhone);
    await page.click('button:has-text("Create Account")');
    await verifyRegistrationUiStep(page, prisma, testCustomerEmail);

    // 2. Redirected to /account
    await expect(page).toHaveURL(/\/account/, { timeout: 15000 });
    await page.waitForLoadState('networkidle');

    // Verify Wallet Overview Card is present with Welcome Reward (₹150.00)
    const walletOverview = page.locator('[data-testid="wallet-overview-card"]');
    await expect(walletOverview).toBeVisible({ timeout: 10000 });
    const overviewBalance = page.locator('[data-testid="wallet-balance"]');
    await expect(overviewBalance).toBeVisible();
    await expect(overviewBalance).toContainText('₹150');

    // 3. Switch to NAVA Wallet & Rewards tab
    const walletTabBtn = page.locator('[data-testid="wallet-tab-btn"]');
    await expect(walletTabBtn).toBeVisible();
    await walletTabBtn.click();

    // Verify Wallet Balance Display
    const walletDisplay = page.locator('[data-testid="wallet-balance-display"]');
    await expect(walletDisplay).toBeVisible({ timeout: 10000 });

    // Verify WhatsApp Share Referral Button
    const shareWhatsAppBtn = page.locator('[data-testid="share-referral-whatsapp-btn"]');
    await expect(shareWhatsAppBtn).toBeVisible();
    const href = await shareWhatsAppBtn.getAttribute('href');
    expect(href).toContain('wa.me');

    // 4. Redeem Referral Code (NAVA200)
    const referralInput = page.locator('[data-testid="referral-code-input"]');
    const claimBtn = page.locator('[data-testid="claim-referral-btn"]');
    await expect(referralInput).toBeVisible();
    await referralInput.fill('NAVA200');
    await claimBtn.click();

    // Verify success confirmation and updated balance
    await expect(page.locator('text=credited to your')).toBeVisible({ timeout: 10000 });
    await expect(walletDisplay).toContainText('₹350');

    // 5. Inspect Transaction Ledger
    const ledger = page.locator('[data-testid="wallet-transactions-list"]');
    await expect(ledger).toBeVisible();
    await expect(ledger).toContainText('Welcome');
    await expect(ledger).toContainText('Referral');
  });

  test('3. Checkout: 100% Wallet Redemption, Direct UPI Deep Link & Simulated Bank Credit', async ({ page }) => {
    // 1. Ensure authenticated session
    await page.goto('/account');
    await page.waitForLoadState('networkidle');
    if (page.url().includes('/login')) {
      await page.fill('input[name="identifier"]', 'customer@nava-creations.in');
      await page.fill('input[name="password"]', 'Password123!');
      await page.click('button[type="submit"]:has-text("Sign In")');
      await expect(page).toHaveURL(/\/account/, { timeout: 15000 });
    }

    // 2. Add ₹1 Trial Bangle to cart
    await page.goto(`/products/nava-1-rupee-upi-trial-bangle?testToken=${createProductTestToken('nava-1-rupee-upi-trial-bangle')}`);
    await page.waitForLoadState('networkidle');
    const sizeBtn = page.getByRole('button', { name: /Size 2\.4/i }).first();
    if (await sizeBtn.isVisible()) {
      await sizeBtn.click();
    }
    const buyNowBtn = page.locator('[data-testid="buy-now-btn"]').first();
    await buyNowBtn.click();
    await expect(page).toHaveURL(/\/checkout/, { timeout: 15000 });

    // 3. Verify Wallet Redemption Box in Checkout
    const walletBox = page.locator('[data-testid="wallet-redemption-box"]');
    await expect(walletBox).toBeVisible({ timeout: 10000 });

    const applyWalletToggle = page.locator('[data-testid="apply-wallet-toggle"]');
    await expect(applyWalletToggle).toBeVisible();
    await applyWalletToggle.check();

    // Verify that for a ₹1 order, the ₹350 wallet balance covers 100%
    const payWithWalletBtn = page.locator('[data-testid="pay-with-wallet-btn"]');
    await expect(payWithWalletBtn).toBeVisible({ timeout: 5000 });
    await expect(payWithWalletBtn).toContainText('Complete Order with Wallet');

    // 4. Fill required shipping address
    await page.fill('input[name="name"]', testCustomerName);
    await page.fill('input[name="phone"]', testCustomerPhone);
    await page.fill('input[name="postalCode"]', '560038');
    await page.fill('input[name="addressLine1"]', '108 Atelier Gardenia, Indiranagar');
    await page.fill('input[name="city"]', 'Bengaluru');

    // Submit order with 100% wallet coverage
    await payWithWalletBtn.click();

    // Verify immediate redirect to /checkout/success
    await expect(page).toHaveURL(/\/checkout\/success\?order=/, { timeout: 20000 });
    await expect(page.locator('h1')).toContainText('Order Successfully Placed');

    // 5. Test single primary UPI checkout submit -> Pending Order screen + Signed Webhook Credit
    await page.goto(`/products/nava-1-rupee-upi-trial-bangle?testToken=${createProductTestToken('nava-1-rupee-upi-trial-bangle')}`);
    await page.waitForLoadState('networkidle');
    if (await sizeBtn.isVisible()) {
      await sizeBtn.click();
    }
    await page.locator('[data-testid="buy-now-btn"]').click();
    await expect(page).toHaveURL(/\/checkout/, { timeout: 15000 });

    // Fill shipping address
    await page.fill('input[name="name"]', testCustomerName);
    await page.fill('input[name="phone"]', testCustomerPhone);
    await page.fill('input[name="postalCode"]', '560038');
    await page.fill('input[name="addressLine1"]', '108 Atelier Gardenia, Indiranagar');
    await page.fill('input[name="city"]', 'Bengaluru');

    // Ensure wallet toggle is unchecked so we pay via UPI
    const walletToggle = page.locator('[data-testid="apply-wallet-toggle"]');
    if (await walletToggle.isVisible() && await walletToggle.isChecked()) {
      await walletToggle.uncheck();
    }

    // Desktop hides mobile UPI intent buttons & shows QR preview + single primary CTA
    await expect(page.locator('[data-testid="checkout-desktop-upi-qr"]')).toBeVisible();
    await expect(page.locator('[data-testid="upi-app-gpay"]')).toBeHidden();

    const submitBtn = page.locator('[data-testid="checkout-submit-btn"]');
    await expect(submitBtn).toBeVisible();
    await submitBtn.click();

    // Lands on /orders/[orderNumber] pending payment screen with QR & UTR input
    await expect(page).toHaveURL(/\/orders\/NAV-/, { timeout: 15000 });
    const orderNumberLoc = page.locator('[data-testid="order-number-value"]');
    await expect(orderNumberLoc).toBeVisible({ timeout: 10000 });
    const createdOrderNumber = (await orderNumberLoc.innerText()).replace(/^Order Number:\s*/i, '').trim();

    // Verify UTR form is visible and expanded immediately, while delayed-utr-nudge appears after alreadyPaidDelaySeconds (C5)
    await expect(page.locator('[data-testid="modal-utr-input"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('[data-testid="delayed-utr-nudge"]')).toHaveCount(0);
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    try {
      await prisma.order.update({
        where: { orderNumber: createdOrderNumber },
        data: { createdAt: new Date(Date.now() - 180_000) },
      });
    } finally {
      await prisma.$disconnect();
    }
    await page.reload();

    await expect(page.locator('[data-testid="delayed-utr-nudge"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('input[placeholder*="12 digits"]')).toBeVisible();

    const webhookRes = await page.request.post('/api/webhooks/upi-credit', {
      headers: {
        'x-upi-webhook-secret': process.env.UPI_WEBHOOK_SECRET || process.env.ADMIN_AUTH_SECRET || '',
      },
      data: {
        orderNumber: createdOrderNumber,
        amountPaise: 100,
        utr: `4312${Date.now().toString().slice(-8)}`,
        rawText: `UPI Credit received for ${createdOrderNumber}`,
      },
    });
    expect(webhookRes.ok()).toBeTruthy();

    await expect(page.locator('text=Verified Digital Payment Receipt')).toBeVisible({ timeout: 15000 });
  });
});
