import { test, expect } from '@playwright/test';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';
import path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { loadEnvTest, verifyTestDatabaseSafeguards } = require(path.resolve(__dirname, '../../../scripts/test-db-guard'));
verifyTestDatabaseSafeguards();
const env = loadEnvTest();
Object.assign(process.env, env);

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { prisma } = require('@nava/db');

test.describe('CRO, JSON-LD SCHEMA, CONVERSION FUNNEL & REFERRALS CERTIFICATION', () => {
  test.describe.configure({ mode: 'serial' });
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
  let demoProductSlug = 'ruby-jadau-bridal-chuda';
  let demoVariantId = '';

  test.beforeAll(async () => {
    // Locate an active published product from demo catalog
    const product = await prisma.product.findFirst({
      where: { isAvailable: true, status: 'PUBLISHED', slug: 'ruby-jadau-bridal-chuda' },
      include: { variants: true },
    });

    if (product) {
      demoProductSlug = product.slug;
      if (product.variants.length > 0) {
        demoVariantId = product.variants[0].id;
      }
    }
  });

  test('1. Product Page injects valid, sanitized JSON-LD Product & BreadcrumbList schemas', async ({ page }) => {
    await page.goto(`http://localhost:3000/products/${demoProductSlug}`);

    // Verify Product JSON-LD Schema
    const productScript = page.locator('script[type="application/ld+json"][data-testid="product-jsonld"]').first();
    await expect(productScript).toBeAttached();
    const productJson = JSON.parse(await productScript.innerText());
    expect(productJson['@context']).toBe('https://schema.org');
    expect(productJson['@type']).toBe('Product');
    expect(productJson.name).toBeTruthy();
    expect(productJson.offers).toBeTruthy();
    expect(productJson.offers.priceCurrency).toBe('INR');
    expect(productJson.brand.name).toBe('NAVA CREATIONS');

    // Verify BreadcrumbList JSON-LD Schema
    const breadcrumbScript = page.locator('script[type="application/ld+json"][data-testid="breadcrumb-jsonld"]').first();
    await expect(breadcrumbScript).toBeAttached();
    const breadcrumbJson = JSON.parse(await breadcrumbScript.innerText());
    expect(breadcrumbJson['@type']).toBe('BreadcrumbList');
    expect(Array.isArray(breadcrumbJson.itemListElement)).toBeTruthy();
    expect(breadcrumbJson.itemListElement.length).toBeGreaterThanOrEqual(3);
  });

  test('2. Product Detail displays Size Confidence Badge & opens interactive Wrist Fit Modal', async ({ page }) => {
    await page.goto(`http://localhost:3000/products/${demoProductSlug}`);

    // Verify Size Confidence Badge
    const sizeBadge = page.locator('[data-testid="size-confidence-badge"]').first();
    await expect(sizeBadge).toBeVisible();
    await expect(sizeBadge).toContainText('Free 7-day size exchange');

    // Open Wrist Fit Guide Modal
    await sizeBadge.click();
    const modal = page.locator('[data-testid="wrist-size-modal"]');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('Find Your Bangle Size');
    await expect(modal).toContainText('Inner Diameter');
    await expect(modal).toContainText('Inner Circumference');

    // Verify mm and inch dimensions
    await expect(modal).toContainText('54 mm');
    await expect(modal).toContainText('60.3 mm');

    // Close modal
    await page.click('button[aria-label="Close modal"]');
    await expect(modal).not.toBeVisible();
  });

  test('3. Product Page displays High-Trust Conversion Micro-Copy beneath Add to Bag', async ({ page }) => {
    await page.goto(`http://localhost:3000/products/${demoProductSlug}`);

    await expect(page.locator('text=Zero-Fee Instant UPI').first()).toBeVisible();
    await expect(page.locator('text=Insured Keepsake Packaging').first()).toBeVisible();
    await expect(page.locator('text=Hand-Inspected in Bengaluru').first()).toBeVisible();
  });

  test('4. Shopping Bag (/cart) renders dynamic Free Insured Courier Progress Bar', async ({ page }) => {
    // Add piece to cart first
    await page.goto(`http://localhost:3000/products/${demoProductSlug}`);
    await page.click('button:has-text("Add to Bag")');

    // Visit cart
    await page.goto('http://localhost:3000/cart');
    const progressBar = page.locator('[data-testid="shipping-progress-bar"]');
    await expect(progressBar).toBeVisible();
    await expect(progressBar).toContainText('Insured Shipping');
  });

  test('5. Checkout (/checkout) features inline validation, autocomplete & Trust Reassurance Strip', async ({ page }) => {
    // Add product to bag first
    await page.goto(`http://localhost:3000/products/${demoProductSlug}`);
    await page.click('button:has-text("Add to Bag")');
    await expect(page.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

    await page.goto('http://localhost:3000/checkout');
    await expect(page.locator('h1:has-text("Complete Your Order")')).toBeVisible({ timeout: 10000 });

    // Check autocomplete attributes
    const nameInput = page.locator('input[name="name"]');
    const phoneInput = page.locator('input[name="phone"]');
    const postalInput = page.locator('input[name="postalCode"]');

    await expect(nameInput).toHaveAttribute('autocomplete', 'name');
    await expect(phoneInput).toHaveAttribute('autocomplete', 'tel');
    await expect(postalInput).toHaveAttribute('autocomplete', 'postal-code');

    // Fill valid phone to trigger inline validation indicator
    await phoneInput.fill('9876543210');
    await expect(page.locator('text=Looks valid')).toBeVisible();

    // Check Trust Reassurance Strip
    const trustStrip = page.locator('[data-testid="checkout-trust-strip"]');
    await expect(trustStrip).toBeVisible();
    await expect(trustStrip).toContainText('7-day size exchange');
    await expect(trustStrip).toContainText('Secure payment');
    await expect(trustStrip).toContainText('Made in Bengaluru');
  });

  test('6. Order Confirmation & Tracking render "Share the Glow — Gift ₹200, Get ₹200" & WhatsApp Share', async ({ page, request }) => {
    // Generate an order via official API so proper HttpOnly guest access token cookie is set
    const createRes = await request.post('http://localhost:3000/api/orders', {
      data: {
        customer: {
          name: 'Shruti Rao',
          email: 'shruti@example.com',
          phone: '+919845012345',
        },
        shippingAddress: {
          name: 'Shruti Rao',
          phone: '+919845012345',
          addressLine1: 'Indiranagar 100ft Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560038',
        },
        items: [
          {
            variantId: demoVariantId,
            quantity: 1,
          },
        ],
        paymentMethod: 'COD',
      },
    });
    expect(createRes.status()).toBe(201);
    const { order } = await createRes.json();
    const orderNumber = order.orderNumber;

    const setCookie = createRes.headers()['set-cookie'] || '';
    const match = setCookie.match(/nava_order_[^=]+=([^;]+)/);
    const guestToken = (match && match[1]) ? match[1] : '';

    if (guestToken) {
      await page.context().addCookies([
        {
          name: `nava_order_${orderNumber}`,
          value: guestToken,
          domain: 'localhost',
          path: '/',
        },
      ]);
    }

    // 1. Visit /checkout/success
    await page.goto(`http://localhost:3000/checkout/success?orderNumber=${orderNumber}`);
    const successReferralCard = page.locator('[data-testid="referral-share-card"]');
    await expect(successReferralCard).toBeVisible();
    await expect(successReferralCard).toContainText('Share the Glow');
    await expect(successReferralCard).toContainText('Gift ₹200, Get ₹200');

    const whatsappBtn = page.locator('[data-testid="share-referral-whatsapp-btn"]');
    await expect(whatsappBtn).toBeVisible();
    const href = await whatsappBtn.getAttribute('href');
    expect(href).toContain('https://wa.me/?text=');
    expect(href).toContain('GLOW-');

    // 2. Visit /orders/[orderNumber] with token query fallback
    const orderUrl = guestToken
      ? `http://localhost:3000/orders/${orderNumber}?token=${guestToken}`
      : `http://localhost:3000/orders/${orderNumber}`;
    await page.goto(orderUrl);
    const orderReferralCard = page.locator('main [data-testid="referral-share-card"]');
    await expect(orderReferralCard).toBeVisible();
    await expect(orderReferralCard).toContainText('Gift ₹200, Get ₹200');
  });

  test('7. Admin Executive Analytics displays Conversion Funnel Drop-Off Card', async ({ page }) => {
    // Login as Admin
    await page.goto('http://localhost:3000/admin/login');
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });

    // Expand Analytics & Margins then verify Conversion Funnel Card
    await page.locator('[data-testid="analytics-margins-toggle"]').first().click();
    const funnelCard = page.locator('[data-testid="conversion-funnel-card"]').first();
    await expect(funnelCard).toBeVisible();
    await expect(funnelCard).toContainText('Storefront Conversion Funnel & Drop-Off Analysis');
    await expect(funnelCard).toContainText('Product Views');
    await expect(funnelCard).toContainText('Added to Bag');
    await expect(funnelCard).toContainText('UPI payment started');
    await expect(funnelCard).toContainText('Payment Confirmed');
  });
});
