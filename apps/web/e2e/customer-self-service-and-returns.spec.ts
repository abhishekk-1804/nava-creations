import { test, expect } from '@playwright/test';
import { createProductTestToken } from '../lib/test-product-link';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';
import { registerAndVerifyCustomerApi } from './helpers/auth-test-helper';
import path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadEnvTest, verifyTestDatabaseSafeguards } = require(path.resolve(__dirname, '../../../scripts/test-db-guard'));
verifyTestDatabaseSafeguards();
const env = loadEnvTest();
Object.assign(process.env, env);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('@nava/db');

test.describe('AMAZON/ZOMATO CUSTOMER SELF-SERVICE, ADDRESSES, CANCELLATIONS & RETURNS CERTIFICATION', () => {
  test.describe.configure({ mode: 'serial' });
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });

  const timestamp = Date.now();
  const customerEmail = `selfservice.${timestamp}@example.com`;
  const customerPhone = `9822${timestamp.toString().slice(-6)}`;
  const customerPassword = 'SecurePassword123!';
  const customerName = 'Pooja Hegde';

  let trialVariantId = '';
  let cancellableOrderNumber = '';
  let deliveredOrderNumber = '';
  let returnRequestId = '';

  test.beforeAll(async () => {
    // 0. Ensure store settings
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

    // Fetch ₹1 trial SKU variant
    const trialProduct = await prisma.product.findUnique({
      where: { slug: 'nava-1-rupee-upi-trial-bangle' },
      include: { variants: true },
    });
    expect(trialProduct).not.toBeNull();
    expect(trialProduct!.variants.length).toBeGreaterThan(0);
    trialVariantId = trialProduct!.variants[0].id;
  });

  test('1. Saved Address Auto-Fill & "Save to Profile" Checkbox at Checkout', async ({ page, request }) => {
    // Register & verify customer ownership
    const { user: regUser } = await registerAndVerifyCustomerApi(request, prisma, {
      email: customerEmail,
      phone: customerPhone,
      password: customerPassword,
      name: customerName,
    });
    expect(regUser.id).toBeTruthy();

    // Login via UI
    await page.goto('http://localhost:3000/login');
    await page.fill('input[name="identifier"]', customerEmail);
    await page.fill('input[name="password"]', customerPassword);
    await page.click('button[type="submit"]:has-text("Sign In")');
    await expect(page).toHaveURL(/\/account$/, { timeout: 10000 });

    // Create a saved address via API
    const cookies = await page.context().cookies();
    const addrRes = await request.post('http://localhost:3000/api/customer/addresses', {
      headers: {
        cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
      },
      data: {
        addressLine1: '108 Temple Bells, 5th Cross',
        addressLine2: 'Indiranagar',
        city: 'Bengaluru',
        stateName: 'Karnataka',
        stateCode: '29',
        postalCode: '560038',
        isDefault: true,
      },
    });
    expect(addrRes.ok()).toBeTruthy();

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

    // Verify saved address card is visible and selectable
    const addressCard = page.locator('[data-testid^="saved-address-card-"]').first();
    await expect(addressCard).toBeVisible({ timeout: 10000 });
    await expect(addressCard).toContainText('108 Temple Bells');

    // Verify address inputs populated
    await expect(page.locator('input[name="addressLine1"]')).toHaveValue('108 Temple Bells, 5th Cross');
    await expect(page.locator('input[name="postalCode"]')).toHaveValue('560038');

    // Verify "Save this delivery address to my account profile" checkbox is present
    const saveToProfileCheckbox = page.locator('[data-testid="save-address-to-profile-checkbox"]');
    await expect(saveToProfileCheckbox).toBeVisible();
    await saveToProfileCheckbox.check();
    await expect(saveToProfileCheckbox).toBeChecked();
  });

  test('2. Guest Order Auto-Linking on Customer Account View & Registration', async ({ request }) => {
    const guestTimestamp = Date.now();
    const guestEmail = `guest.${guestTimestamp}@example.com`;
    const guestPhone = `9833${guestTimestamp.toString().slice(-6)}`;

    // Place an unauthenticated guest order
    const placeRes = await request.post('http://localhost:3000/api/orders', {
      data: {
        items: [{ variantId: trialVariantId, quantity: 1 }],
        customer: {
          name: 'Guest Customer',
          phone: guestPhone,
          email: guestEmail,
        },
        shippingAddress: {
          name: 'Guest Customer',
          phone: guestPhone,
          email: guestEmail,
          addressLine1: '404 MG Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560001',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(placeRes.ok()).toBeTruthy();
    const placeData = await placeRes.json();
    const guestOrderNumber = placeData.order.orderNumber;

    // Check DB: order.userId must be null
    const initialDbOrder = await prisma.order.findUnique({
      where: { orderNumber: guestOrderNumber },
    });
    expect(initialDbOrder?.userId).toBeNull();

    // Verify DB: unverified registration must NOT create a user or auto-link guest order
    const unverifiedReg = await request.post('http://localhost:3000/api/auth/register', {
      data: {
        email: guestEmail,
        phone: guestPhone,
        password: customerPassword,
        name: 'Registered Guest',
      },
    });
    expect(unverifiedReg.status()).toBe(201);
    expect(unverifiedReg.headers()['set-cookie']).toBeUndefined();
    const orderStillUnlinked = await prisma.order.findUnique({
      where: { orderNumber: guestOrderNumber },
    });
    expect(orderStillUnlinked?.userId).toBeNull();

    // Now verify email OTP ownership -> user is created and guest order auto-links strictly upon verification!
    const { prepareTestRegistrationOtp } = await import('./helpers/auth-test-helper');
    const otp = await prepareTestRegistrationOtp(prisma, guestEmail);
    const verifyRes = await request.post('http://localhost:3000/api/auth/verify-registration', {
      data: { identifier: guestEmail, otp },
    });
    expect(verifyRes.status()).toBe(200);
    const regGuestData = await verifyRes.json();
    const newGuestUserId = regGuestData.user.id;

    // Verify DB: guest order should now be claimed and linked to the verified account!
    const linkedDbOrder = await prisma.order.findUnique({
      where: { orderNumber: guestOrderNumber },
    });
    expect(linkedDbOrder?.userId).toBe(newGuestUserId);
  });

  test('3. Self-Serve Pre-Dispatch Cancellation with Atomic Stock Restoration & Idempotency', async ({ request }) => {
    // 1. Get initial stock levels for trial SKU
    const initialInv = await prisma.inventoryItem.findUnique({
      where: { variantId: trialVariantId },
    });
    expect(initialInv).not.toBeNull();
    const startAvailable = initialInv!.availableQty;
    const startReserved = initialInv!.reservedQty;

    // 2. Place order for 2 units
    const orderQty = 2;
    const placeRes = await request.post('http://localhost:3000/api/orders', {
      data: {
        items: [{ variantId: trialVariantId, quantity: orderQty }],
        customer: {
          name: customerName,
          phone: customerPhone,
          email: customerEmail,
        },
        shippingAddress: {
          name: customerName,
          phone: customerPhone,
          email: customerEmail,
          addressLine1: '108 Temple Bells, 5th Cross',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560038',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(placeRes.ok()).toBeTruthy();
    const placeData = await placeRes.json();
    cancellableOrderNumber = placeData.order.orderNumber;

    // Verify stock was held (availableQty decreased, reservedQty increased)
    const heldInv = await prisma.inventoryItem.findUnique({
      where: { variantId: trialVariantId },
    });
    expect(heldInv!.availableQty).toBe(startAvailable - orderQty);
    expect(heldInv!.reservedQty).toBe(startReserved + orderQty);

    // 3. Cancel order via self-service cancel route
    const cancelRes = await request.post(`http://localhost:3000/api/orders/${cancellableOrderNumber}/cancel`, {
      data: {
        phone: customerPhone,
        email: customerEmail,
        reason: 'Customer requested size modification before dispatch',
      },
    });
    expect(cancelRes.ok()).toBeTruthy();
    const cancelData = await cancelRes.json();
    expect(cancelData.success).toBe(true);
    expect(cancelData.status).toBe('CANCELLED');

    // 4. Verify DB: Order status is CANCELLED and stock restored atomically
    const cancelledDbOrder = await prisma.order.findUnique({
      where: { orderNumber: cancellableOrderNumber },
    });
    expect(cancelledDbOrder?.status).toBe('CANCELLED');

    const restoredInv = await prisma.inventoryItem.findUnique({
      where: { variantId: trialVariantId },
    });
    expect(restoredInv!.availableQty).toBe(startAvailable);
    expect(restoredInv!.reservedQty).toBe(startReserved);

    // 5. Test Idempotency: Cancel again, must return success without double-restoring stock
    const retryCancelRes = await request.post(`http://localhost:3000/api/orders/${cancellableOrderNumber}/cancel`, {
      data: {
        phone: customerPhone,
        email: customerEmail,
      },
    });
    expect(retryCancelRes.ok()).toBeTruthy();
    const retryData = await retryCancelRes.json();
    expect(retryData.alreadyCancelled).toBe(true);

    const postRetryInv = await prisma.inventoryItem.findUnique({
      where: { variantId: trialVariantId },
    });
    expect(postRetryInv!.availableQty).toBe(startAvailable);
  });

  test('4. Self-Serve Size Exchange & Return Request on Delivered Orders with Duplicate Prevention', async ({ request }) => {
    // 1. Create a delivered order
    const placeRes = await request.post('http://localhost:3000/api/orders', {
      data: {
        items: [{ variantId: trialVariantId, quantity: 1 }],
        customer: {
          name: customerName,
          phone: customerPhone,
          email: customerEmail,
        },
        shippingAddress: {
          name: customerName,
          phone: customerPhone,
          email: customerEmail,
          addressLine1: '108 Temple Bells, 5th Cross',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560038',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(placeRes.ok()).toBeTruthy();
    const placeData = await placeRes.json();
    deliveredOrderNumber = placeData.order.orderNumber;

    // Transition directly to DELIVERED in database
    await prisma.order.update({
      where: { orderNumber: deliveredOrderNumber },
      data: { status: 'DELIVERED' },
    });

    // 2. Pre-dispatch cancellation must be strictly blocked on delivered order
    const invalidCancelRes = await request.post(`http://localhost:3000/api/orders/${deliveredOrderNumber}/cancel`, {
      data: {
        phone: customerPhone,
        email: customerEmail,
      },
    });
    expect(invalidCancelRes.status()).toBe(400);

    // 3. Submit valid Size Exchange / Return Request
    const returnRes = await request.post(`http://localhost:3000/api/orders/${deliveredOrderNumber}/return-request`, {
      data: {
        phone: customerPhone,
        email: customerEmail,
        reason: 'Need Different Bangle Size 2.2–2.8',
        requestedSize: '2.6',
        conditionNotes: 'Original velvet keepsake box intact and unworn',
      },
    });
    expect(returnRes.status()).toBe(201);
    const returnData = await returnRes.json();
    expect(returnData.success).toBe(true);
    expect(returnData.returnRequest.status).toBe('REQUESTED');
    expect(returnData.returnRequest.reason).toContain('2.6');
    returnRequestId = returnData.returnRequest.id;

    // Verify DB order status updated to RETURN_REQUESTED
    const updatedDbOrder = await prisma.order.findUnique({
      where: { orderNumber: deliveredOrderNumber },
    });
    expect(updatedDbOrder?.status).toBe('RETURN_REQUESTED');

    // 4. Duplicate Prevention: Submitting a second return request on the same order must return 409 Conflict
    const duplicateReturnRes = await request.post(`http://localhost:3000/api/orders/${deliveredOrderNumber}/return-request`, {
      data: {
        phone: customerPhone,
        email: customerEmail,
        reason: 'Duplicate request test',
      },
    });
    expect(duplicateReturnRes.status()).toBe(409);
    const dupData = await duplicateReturnRes.json();
    expect(dupData.error).toContain('already open');
  });

  test('5. Contextual WhatsApp Help Link & Printable Tax Invoice on Order Tracking & Account', async ({ page }) => {
    // Log in as customer
    await page.goto('http://localhost:3000/login');
    await page.fill('input[name="identifier"]', customerEmail);
    await page.fill('input[name="password"]', customerPassword);
    await page.click('button[type="submit"]:has-text("Sign In")');
    await expect(page).toHaveURL(/\/account$/, { timeout: 10000 });

    // Navigate to delivered order tracking page
    await page.goto(`http://localhost:3000/orders/${deliveredOrderNumber}`);
    await expect(page.locator('h1').first()).toContainText(deliveredOrderNumber);

    // Verify WhatsApp Help Button exists with formatted order number and amount
    const waHelpBtn = page.locator('[data-testid="whatsapp-help-btn"]');
    await expect(waHelpBtn).toBeVisible();
    const waHref = await waHelpBtn.getAttribute('href');
    expect(waHref).toContain('https://wa.me/');
    expect(waHref).toContain(deliveredOrderNumber);

    // Verify Print Order Receipt Button exists and Printable Receipt container exists
    const printBtn = page.locator('[data-testid="print-invoice-btn"]');
    await expect(printBtn).toBeVisible();
    const printableInvoice = page.locator('#printable-tax-invoice');
    await expect(printableInvoice).toBeVisible();
    await expect(printableInvoice).toContainText(`Receipt #${deliveredOrderNumber}`);
    await expect(printableInvoice).toContainText('NAVA CREATIONS');
    await expect(printableInvoice).toContainText('Bengaluru');

    // Verify Account page shows WhatsApp Help link
    await page.goto('http://localhost:3000/account');
    const accountWaLink = page.locator(`[data-testid="account-whatsapp-help-${deliveredOrderNumber}"]`).first();
    await expect(accountWaLink).toBeVisible();
  });

  test('6. Admin Portal Return & Size Exchange Oversight & Approval', async ({ page }) => {
    // Log into Admin Studio
    await page.goto('http://localhost:3000/admin/login');
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });

    // Navigate to Orders & Reconciliation
    await page.goto('http://localhost:3000/admin/orders');
    await expect(page.locator('h1')).toContainText('Orders & Payment Reconciliation');

    // Verify pending return request is displayed in Returns oversight
    const approveBtn = page.locator(`[data-testid="approve-return-btn-${returnRequestId}"]`);
    await expect(approveBtn).toBeVisible({ timeout: 10000 });

    // Click Approve Return / Exchange
    await approveBtn.click();

    // Verify return request status updated to APPROVED in DB
    await expect(async () => {
      const dbReturn = await prisma.returnRequest.findUnique({
        where: { id: returnRequestId },
      });
      expect(dbReturn?.status).toBe('APPROVED');
    }).toPass({ timeout: 5000 });
  });
});
