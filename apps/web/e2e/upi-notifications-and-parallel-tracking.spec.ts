import { test, expect } from '@playwright/test';
import crypto from 'node:crypto';
import { createProductTestToken } from '../lib/test-product-link';
import { cleanupTestOrders } from './helpers/cleanup';
import { registerAndVerifyCustomerApi } from './helpers/auth-test-helper';
import path from 'path';

// Load isolated test DB environment safely
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadEnvTest, verifyTestDatabaseSafeguards } = require(path.resolve(__dirname, '../../../scripts/test-db-guard'));
verifyTestDatabaseSafeguards();
const env = loadEnvTest();
Object.assign(process.env, env);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('@nava/db');

test.describe('ZERO-MDR UPI INTENT, NOTIFICATION DISPATCHER & PARALLEL TRACKING CERTIFICATION', () => {
  test.describe.configure({ mode: 'serial' });

  const timestamp = Date.now();
  const customerEmail = `zeromdr.${timestamp}@example.com`;
  const customerPhone = `9811${timestamp.toString().slice(-6)}`;
  const customerPassword = 'SecurePassword123!';
  const customerName = 'Kavitha Sundaram';

  let orderNumber = '';

  test.afterAll(async () => {
    if (orderNumber) {
      await cleanupTestOrders([orderNumber]);
    }
  });

  test.beforeAll(async () => {
    // 0. Ensure StoreSettings is configured in test DB
    await prisma.storeSettings.upsert({
      where: { id: 'default' },
      update: {
        upiVpa: 'nava.creations@bharatpe',
        merchantName: 'NAVA CREATIONS BENGALURU',
        codEnabled: true,
        supportPhone: '+91 72046 28513',
      },
      create: {
        id: 'default',
        upiVpa: 'nava.creations@bharatpe',
        merchantName: 'NAVA CREATIONS BENGALURU',
        codEnabled: true,
        supportPhone: '+91 72046 28513',
      },
    });

    // Ensure ₹1 trial SKU exists in database
    const trialProduct = await prisma.product.findUnique({
      where: { slug: 'nava-1-rupee-upi-trial-bangle' },
      include: { variants: true },
    });
    expect(trialProduct).not.toBeNull();
  });

  test('1. Customer selects Google Pay on Checkout, launches Live Zero-MDR UPI Sheet & inspects NPCI intent', async ({ page, request }) => {
    // Register & verify customer
    await registerAndVerifyCustomerApi(request, prisma, {
      email: customerEmail,
      phone: customerPhone,
      password: customerPassword,
      name: customerName,
    });

    // Login via UI
    await page.goto('http://localhost:3000/login');
    await page.fill('input[name="identifier"]', customerEmail);
    await page.fill('input[name="password"]', customerPassword);
    await page.click('button[type="submit"]:has-text("Sign In")');
    await expect(page).toHaveURL(/\/account$/, { timeout: 10000 });

    // Navigate to ₹1 trial bangle via signed test link
    await page.goto(`http://localhost:3000/products/nava-1-rupee-upi-trial-bangle?testToken=${createProductTestToken('nava-1-rupee-upi-trial-bangle')}`);
    await expect(page.locator('h1').first()).toContainText('NAVA ₹1 Live UPI Verification Bangle');

    // Select Size 2.4 explicitly
    const sizeButton = page.locator('button:has-text("2.4")').first();
    await sizeButton.click();

    // Add to cart
    await page.click('button:has-text("Add to Bag")');
    await expect(page.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

    // Go to checkout
    await page.goto('http://localhost:3000/checkout');
    await expect(page.locator('h1:has-text("Complete Your Order")')).toBeVisible({ timeout: 10000 });

    // Desktop hides mobile UPI intent buttons and shows QR preview + single Pay button
    await expect(page.locator('[data-testid="checkout-desktop-upi-qr"]')).toBeVisible();
    await expect(page.locator('[data-testid="upi-app-gpay"]')).toBeHidden();

    // Ensure contact details are filled
    const nameInput = page.locator('input[name="name"]');
    if ((await nameInput.inputValue()).trim() === '') {
      await nameInput.fill(customerName);
    }
    const phoneInput = page.locator('input[name="phone"]');
    if ((await phoneInput.inputValue()).trim() === '') {
      await phoneInput.fill(customerPhone);
    }

    // Fill delivery address (PIN code first)
    await page.fill('input[name="postalCode"]', '560038');
    await page.fill('input[name="addressLine1"]', 'Flat 402, Royal Palms Residency, 12th Main');
    await page.fill('input[name="city"]', 'Bengaluru');

    // Submit via single primary CTA -> lands on /orders/[orderNumber]
    await page.click('[data-testid="checkout-submit-btn"]');
    await expect(page).toHaveURL(/\/orders\/NAV-/, { timeout: 15000 });
    const orderNumberLoc = page.locator('[data-testid="order-number-value"]');
    await expect(orderNumberLoc).toBeVisible({ timeout: 10000 });
    orderNumber = (await orderNumberLoc.innerText()).replace(/^Order Number:\s*/i, '').trim();

    // Verify Google Pay deep link exists in DOM (hidden on desktop >= 768px, visible on mobile) and QR is visible on desktop
    const gpayLink = page.locator('[data-testid="gpay-deep-link"]');
    await expect(gpayLink).toBeHidden();
    const href = await gpayLink.getAttribute('href');
    expect(href).toContain('tez://upi/pay');
    expect(href).toContain('pa=nava.creations@bharatpe');
    expect(href).toContain('cu=INR');
    expect(href).toContain(`tn=${encodeURIComponent(orderNumber)}`);
    expect(href).toContain('am=1.00');

    const qrImage = page.locator('[data-testid="upi-qr-image"]');
    await expect(qrImage).toBeVisible();
    const qrSrc = await qrImage.getAttribute('src');
    expect(qrSrc).toMatch(/^data:image\/png;base64,/);

    // Dispatch legitimate signed server bank webhook
    const webhookRes = await page.request.post('http://localhost:3000/api/webhooks/upi-credit', {
      headers: {
        'x-upi-webhook-secret': process.env.UPI_WEBHOOK_SECRET || process.env.ADMIN_AUTH_SECRET || '',
      },
      data: {
        orderNumber,
        amountPaise: 100,
        utr: `4312${Date.now().toString().slice(-8)}`,
        rawText: `UPI Credit received for ${orderNumber}`,
      },
    });
    expect(webhookRes.ok()).toBeTruthy();

    await expect(page.locator('text=Verified Digital Payment Receipt')).toBeVisible({ timeout: 15000 });
    await page.goto(`http://localhost:3000/checkout/success?order=${orderNumber}`);
    await expect(page.locator('h1:has-text("Order Successfully Placed")')).toBeVisible({ timeout: 15000 });
    await expect(page.locator(`text=${orderNumber}`)).toBeVisible();
    await expect(page.locator('[data-testid="save-receipt-whatsapp-btn"]')).toBeVisible();

    // Verify audit logs recorded in database for multi-channel notifications
    const auditLogs = await prisma.auditLog.findMany({
      where: {
        entity: 'ORDER_NOTIFICATION',
        entityId: orderNumber,
      },
    });
    expect(auditLogs.length).toBeGreaterThanOrEqual(1);
  });

  test('2. Order details page (/orders/[orderNumber]) displays 5-stage timeline and notification status', async ({ page }) => {
    expect(orderNumber).toBeTruthy();

    // Log in as customer to access authenticated order details
    await page.goto('http://localhost:3000/login');
    await page.fill('input[name="identifier"]', customerEmail);
    await page.fill('input[name="password"]', customerPassword);
    await page.click('button[type="submit"]:has-text("Sign In")');
    await expect(page).toHaveURL(/\/account$/, { timeout: 10000 });

    await page.goto(`http://localhost:3000/orders/${orderNumber}`);
    await expect(page.locator('h1').first()).toContainText(orderNumber);

    // Verify Copy Order ID button
    await expect(page.locator('[data-testid="copy-order-id-btn"]')).toBeVisible();

    // Verify 5-Stage visual progress timeline
    await expect(page.locator('text=Order & Delivery Progress')).toBeVisible();
    await expect(page.locator('text=Order Confirmed')).toBeVisible();
    await expect(page.locator('text=Artisan Craft & QC')).toBeVisible();
    await expect(page.locator('text=Keepsake Box Packing')).toBeVisible();
    await expect(page.locator('text=Dispatched via Courier')).toBeVisible();
    await expect(page.locator('text=Delivered').first()).toBeVisible();

    // Verify single clean WhatsApp status line (zero internal vendor names)
    await expect(page.locator('[data-testid="order-whatsapp-status"]')).toBeVisible();
    await expect(page.locator('[data-testid="order-whatsapp-status"]')).toContainText('WhatsApp Order & Dispatch Updates');
    await expect(page.locator('[data-testid="save-receipt-whatsapp-btn"]')).toBeVisible();
    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toContain('Fast2SMS');
    expect(bodyText).not.toContain('Meta Cloud API');
    expect(bodyText).not.toContain('Resend');
  });

  test('3. Public Track Order page (/track) enforces 2-step OTP verification and returns redacted progress', async ({ page }) => {
    expect(orderNumber).toBeTruthy();

    await page.goto('http://localhost:3000/track');
    await expect(page.locator('h1:has-text("Track Your Jewellery Parcel")').first()).toBeVisible();

    const dbOrd = await prisma.order.findUnique({ where: { orderNumber }, select: { id: true } });
    const signingSecret = (process.env.SESSION_SIGNING_SECRET || process.env.ADMIN_AUTH_SECRET || '').trim();

    // 1. Mismatched contact returns identical uniform OTP-sent message (anti-enumeration), and wrong OTP fails
    await page.fill('[data-testid="track-order-number-input"]', orderNumber);
    await page.fill('[data-testid="track-identifier-input"]', '9999999999');
    await page.click('[data-testid="track-submit-btn"]');
    await expect(page.locator('[data-testid="track-otp-sent-banner"]')).toBeVisible({ timeout: 10000 });
    await page.fill('[data-testid="track-otp-input"]', '000000');
    await page.click('[data-testid="track-verify-otp-btn"]');
    await expect(page.locator('text=Invalid or expired verification code')).toBeVisible({ timeout: 10000 });

    // 2. Request OTP for real customerPhone -> insert valid ORDER_TRACK OTP hash -> verify & inspect redacted result
    await page.click('button:has-text("Change Details")');
    await page.fill('[data-testid="track-identifier-input"]', customerPhone);
    await page.click('[data-testid="track-submit-btn"]');
    await expect(page.locator('[data-testid="track-otp-input"]')).toBeVisible({ timeout: 10000 });

    const validTrackCode = '742915';
    const trackHash = crypto
      .createHmac('sha256', signingSecret)
      .update(`ORDER_TRACK:${orderNumber.toLowerCase()}:${customerPhone.toLowerCase()}:${validTrackCode}`)
      .digest('hex');
    await prisma.otpVerification.create({
      data: {
        identifier: `${orderNumber.toLowerCase()}:${customerPhone.toLowerCase()}`,
        orderId: dbOrd!.id,
        purpose: 'ORDER_TRACK',
        codeHash: trackHash,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
    });

    await page.fill('[data-testid="track-otp-input"]', validTrackCode);
    await page.click('[data-testid="track-verify-otp-btn"]');

    // Expect redacted tracked details to render without PII
    await expect(page.locator('[data-testid="track-redacted-result"]')).toBeVisible({ timeout: 10000 });
    await expect(page.locator(`h2:has-text("${orderNumber}")`)).toBeVisible();
    await expect(page.locator('text=Order & Delivery Progress')).toBeVisible();
    await expect(page.locator('text=Stage 1 of 5')).toBeVisible();
    await expect(page.locator('text=NAVA ₹1 Live UPI Verification Bangle')).toBeVisible();
    const trackText = await page.locator('[data-testid="track-redacted-result"]').innerText();
    expect(trackText).not.toContain(customerPhone);
    expect(trackText).not.toContain('Open Full Order Invoice');
  });

  test('4. Customer Account (/account) renders Parallel Active Orders Tracker Hub', async ({ page }) => {
    expect(orderNumber).toBeTruthy();

    // Login and view /account
    await page.goto('http://localhost:3000/login');
    await page.fill('input[name="identifier"]', customerEmail);
    await page.fill('input[name="password"]', customerPassword);
    await page.click('button[type="submit"]:has-text("Sign In")');

    await expect(page).toHaveURL(/\/account$/, { timeout: 10000 });

    // Switch to Orders Tab if not already active
    await page.click('button:has-text("My Orders")');

    // Verify Active Parcels & In-Transit Tracker card grid
    await expect(page.locator('text=Active Parcels & In-Transit Tracker')).toBeVisible({ timeout: 10000 });
    const activeCard = page.locator(`[data-testid="active-order-card-${orderNumber}"]`);
    await expect(activeCard).toBeVisible();
    await expect(activeCard.locator('text=Stage 2 of 5')).toBeVisible();
    await expect(activeCard.locator('text=Track Details')).toBeVisible();
  });

  test('5. Admin orders dispatch modal updates Courier Partner (BlueDart) and records shipment dispatch notifications', async ({ page }) => {
    expect(orderNumber).toBeTruthy();

    // Login as Admin
    await page.goto('http://localhost:3000/admin/login');
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');

    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });

    // Navigate to Admin Orders
    await page.goto('http://localhost:3000/admin/orders');
    await expect(page.locator('h1:has-text("Orders & Payment Reconciliation")')).toBeVisible();

    // Order targets the unlisted ₹1 trial bangle (automatically marked isTestOrder=true) -> toggle Show test data
    const showTestToggle = page.locator('[data-testid="toggle-show-test-data"]');
    if (await showTestToggle.isVisible({ timeout: 3000 }).catch(() => false)) {
      if (!(await showTestToggle.isChecked())) {
        await showTestToggle.check();
      }
    }

    // Locate order row
    const orderRow = page.locator(`tr:has-text("${orderNumber}")`);
    await expect(orderRow).toBeVisible({ timeout: 10000 });

    // If order is in PAYMENT_CONFIRMED, advance to PROCESSING first
    const processingBtn = orderRow.locator('button:has-text("Mark Processing")');
    if (await processingBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await processingBtn.click();
      await expect(orderRow.locator('button:has-text("Dispatch & AWB")')).toBeVisible({ timeout: 10000 });
    }

    // Click Dispatch button in action cell
    const dispatchBtn = orderRow.locator('button:has-text("Dispatch")');
    await expect(dispatchBtn).toBeVisible({ timeout: 10000 });
    await dispatchBtn.click();

    // In modal: select courier partner and enter AWB
    const courierSelect = page.locator('[data-testid="courier-partner-select"]');
    await courierSelect.selectOption('BlueDart Express');

    await page.fill('[data-testid="courier-awb-input"]', 'BD-AIR-994411');
    await page.click('button[type="submit"]:has-text("Mark as Dispatched")');

    // Verify dispatch confirmation message
    await expect(page.locator('text=dispatched! AWB: BD-AIR-994411')).toBeVisible({ timeout: 10000 });

    // Verify public /track reflects Stage 4 + BlueDart AWB after ORDER_TRACK OTP verification
    await page.goto('http://localhost:3000/track');
    await page.fill('[data-testid="track-order-number-input"]', orderNumber);
    await page.fill('[data-testid="track-identifier-input"]', customerEmail);
    await page.click('[data-testid="track-submit-btn"]');
    await expect(page.locator('[data-testid="track-otp-input"]')).toBeVisible({ timeout: 10000 });

    const dbOrd2 = await prisma.order.findUnique({ where: { orderNumber }, select: { id: true } });
    const signingSecret2 = (process.env.SESSION_SIGNING_SECRET || process.env.ADMIN_AUTH_SECRET || '').trim();
    const validEmailCode = '839104';
    const trackEmailHash = crypto
      .createHmac('sha256', signingSecret2)
      .update(`ORDER_TRACK:${orderNumber.toLowerCase()}:${customerEmail.toLowerCase()}:${validEmailCode}`)
      .digest('hex');
    await prisma.otpVerification.create({
      data: {
        identifier: `${orderNumber.toLowerCase()}:${customerEmail.toLowerCase()}`,
        orderId: dbOrd2!.id,
        purpose: 'ORDER_TRACK',
        codeHash: trackEmailHash,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      },
    });
    await page.fill('[data-testid="track-otp-input"]', validEmailCode);
    await page.click('[data-testid="track-verify-otp-btn"]');

    await expect(page.locator('text=Stage 4 of 5')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=Courier Partner: BlueDart Express')).toBeVisible();
    await expect(page.locator('text=AWB Tracking Code: BD-AIR-994411')).toBeVisible();
    await expect(page.locator('a:has-text("Track Shipment")')).toBeVisible();
  });
});
