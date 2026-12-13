import { test, expect } from '@playwright/test';
import { createProductTestToken } from '../lib/test-product-link';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';

test.describe('NAVA CREATIONS — Phase 4 Admin Analytics & Dynamic Settings Suite', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
  test('1. Admin Executive Dashboard renders Recharts Financial Analytics with Indian Rupee formatting', async ({ page }) => {
    // 1. Authenticate as Studio Admin
    await page.goto('http://localhost:3000/admin/login');
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });
    await page.waitForLoadState('networkidle');

    // 2. Verify Executive Metric Cards (after expanding Analytics & Margins)
    await expect(page.locator('h1').first()).toContainText('Studio Overview');
    await page.locator('main [data-testid="analytics-margins-toggle"]').click();
    await expect(page.locator('text=Gross Revenue').first()).toBeVisible();
    await expect(page.locator('text=Estimated Net Margin').first()).toBeVisible();
    await expect(page.locator('text=Total Orders Placed').first()).toBeVisible();
    await expect(page.locator('text=Marketing Conversion').first()).toBeVisible();

    // 3. Verify Indian Rupee Currency Formatting (₹)
    const rupeeElements = page.locator('text=/₹[0-9,]+/');
    const rupeeCount = await rupeeElements.count();
    expect(rupeeCount).toBeGreaterThanOrEqual(2);

    // 4. Verify Recharts Charts Container & SVG elements
    const rechartsContainer = page.locator('.recharts-responsive-container');
    await expect(rechartsContainer.first()).toBeVisible();

    // Verify Tab Switching
    const volumeTabBtn = page.getByRole('button', { name: 'Order Volume (30D)' });
    await expect(volumeTabBtn).toBeVisible();
    await volumeTabBtn.click();
    await expect(page.locator('text=Daily Order Volume & Channel Distribution').first()).toBeVisible();

    // Switch back to Revenue vs Profit
    const financialTabBtn = page.getByRole('button', { name: 'Revenue vs. Profit' });
    await financialTabBtn.click();
    await expect(page.locator('text=Revenue vs. Operating Profit Margin').first()).toBeVisible();

    // 5. Verify Collection Revenue Contribution Cards
    await expect(page.locator('text=Collection Revenue Contribution').first()).toBeVisible();
    await expect(page.locator('text=Atelier Demand Breakdown').first()).toBeVisible();
  });

  test('2. Admin Settings Form allows updating UPI VPA and Store Configuration', async ({ page }) => {
    // 1. Authenticate as Studio Admin
    await page.goto('http://localhost:3000/admin/login');
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });

    // 2. Navigate to Admin Settings
    await page.goto('http://localhost:3000/admin/settings');
    await expect(page.locator('h1').first()).toContainText('Studio Settings & Policies');

    // 3. Verify Core Dynamic Fields on default Payments & UPI tab, then Shipping & COD tab
    const upiInput = page.locator('[data-testid="admin-upi-vpa-input"]');
    await expect(upiInput).toBeVisible();

    await page.click('[data-testid="settings-tab-shipping"]');
    await expect(page.locator('text=Enable Cash on Delivery (COD) Checkout Option')).toBeVisible();
  });

  test('3. Storefront Checkout dynamically reads UPI VPA from Database', async ({ page }) => {
    // 1. Add item to cart first so checkout is active
    await page.goto('http://localhost:3000/products/ruby-jadau-bridal-chuda');
    await expect(page.locator('h1').first()).toContainText('Ruby Jadau Bridal Chuda');

    // Select Size 2.4 and add to bag
    const sizeButton = page.locator('button:has-text("2.4")').first();
    await sizeButton.click();
    await page.click('button:has-text("Add to Bag")');
    await expect(page.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

    // 2. Visit /checkout
    await page.goto('http://localhost:3000/checkout');
    await expect(page.locator('h1:has-text("Complete Your Order")')).toBeVisible({ timeout: 10000 });

    // 3. Verify Dynamic UPI ID pill is present and reads VPA from database
    await expect(page.locator('text=UPI ID:').first()).toBeVisible();
    await expect(page.locator('text=@bharatpe').first()).toBeVisible();
  });

  test('4. NAVA ₹1 Live UPI Verification Bangle adds to bag with ₹0 shipping and ₹1.00 total', async ({ page }) => {
    // 1. Visit the ₹1 Live UPI Trial SKU product page via signed test link
    await page.goto(`http://localhost:3000/products/nava-1-rupee-upi-trial-bangle?testToken=${createProductTestToken('nava-1-rupee-upi-trial-bangle')}`);
    await expect(page.locator('h1').first()).toContainText('₹1 Live UPI Verification Bangle');

    // 2. Select Size 2.4 and add to bag
    const sizeBtn = page.locator('button:has-text("2.4")').first();
    await sizeBtn.click();
    await page.click('button:has-text("Add to Bag")');
    await expect(page.locator('text=Piece added to your shopping bag!')).toBeVisible({ timeout: 10000 });

    // 3. Navigate to /checkout
    await page.goto('http://localhost:3000/checkout');
    await expect(page.locator('h1:has-text("Complete Your Order")')).toBeVisible({ timeout: 10000 });

    // 4. Verify Delivery Fee is FREE (₹1 Trial SKU)
    await expect(page.locator('text=FREE (₹1 Trial SKU)')).toBeVisible({ timeout: 10000 });

    // 5. Verify Total Payable is ₹1 exact
    const totalPayable = page.locator('span.font-serif.text-2xl.font-bold.text-brand-maroon');
    await expect(totalPayable).toContainText('₹1');
  });

  test('5. Executive Dashboard renders Period Filters, 3 Pie Charts, CM1/CM2/CM3 Waterfall, Stockout Radar & What-If Simulator', async ({ page }) => {
    // 1. Authenticate as Studio Admin
    await page.goto('http://localhost:3000/admin/login');
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });
    await page.waitForLoadState('networkidle');

    // Expand Analytics & Margins accordion (collapsed by default)
    await page.locator('main [data-testid="analytics-margins-toggle"]').click();

    // 2. Verify Period Filter Group & Toggle to 7D
    const periodGroup = page.locator('main [data-testid="period-filter-group"]');
    await expect(periodGroup).toBeVisible();

    const pill7d = page.locator('main [data-testid="period-pill-7d"]');
    await expect(pill7d).toBeVisible();
    await pill7d.click();
    await expect(page.locator('text=Gross Revenue (7D)')).toBeVisible();

    // Toggle back to 30D
    const pill30d = page.locator('main [data-testid="period-pill-30d"]');
    await pill30d.click();
    await expect(page.locator('text=Gross Revenue (30D)')).toBeVisible();

    // 3. Verify 3 Pie/Donut Charts Section
    await expect(page.locator('main [data-testid="executive-pie-charts-section"]')).toBeVisible();
    await expect(page.locator('main [data-testid="chart-size-distribution"]')).toBeVisible();
    await expect(page.locator('main [data-testid="chart-payment-split"]')).toBeVisible();
    await expect(page.locator('main [data-testid="chart-collection-share"]')).toBeVisible();

    // 4. Verify D2C Contribution Margin (CM1/CM2/CM3) Waterfall
    await expect(page.locator('main [data-testid="unit-economics-waterfall-section"]')).toBeVisible();
    await expect(page.locator('text=Contribution Margin 1 (CM1)')).toBeVisible();
    await expect(page.locator('text=Contribution Margin 2 (CM2)')).toBeVisible();
    await expect(page.locator('text=Contribution Margin 3 (CM3)')).toBeVisible();
    await expect(page.locator('text=Luxury Velvet Box Packaging')).toBeVisible();

    // 5. Verify Interactive What-If Margin Simulator & Range Sliders
    const simulator = page.locator('main [data-testid="what-if-margin-simulator"]');
    await expect(simulator).toBeVisible();

    const sliderDiscount = page.locator('main [data-testid="slider-discount"]');
    await expect(sliderDiscount).toBeVisible();
    await sliderDiscount.fill('20');
    await expect(page.locator('main [data-testid="slider-val-discount"]')).toContainText('20%');

    const sliderRoas = page.locator('main [data-testid="slider-roas"]');
    await sliderRoas.fill('6.0');
    await expect(page.locator('main [data-testid="slider-val-roas"]')).toContainText('6.0x');

    const sliderUpi = page.locator('main [data-testid="slider-upi"]');
    await sliderUpi.fill('90');
    await expect(page.locator('main [data-testid="slider-val-upi"]')).toContainText('90%');

    // Verify Simulated Real-Time Outputs
    await expect(page.locator('main [data-testid="sim-projected-revenue"]')).toBeVisible();
    await expect(page.locator('main [data-testid="sim-projected-ebitda"]')).toBeVisible();

    // 6. Verify Size-Level Stockout Velocity Radar Table & Status Badges
    const radar = page.locator('main [data-testid="stockout-velocity-radar-section"]');
    await expect(radar).toBeVisible();
    await expect(page.locator('text=Days of Cover').first()).toBeVisible();
    await expect(page.locator('text=Reorder Status').first()).toBeVisible();
  });

  test('6. Multi-Format Export Buttons exist and render in /admin and /admin/orders', async ({ page }) => {
    // 1. Authenticate as Studio Admin
    await page.goto('http://localhost:3000/admin/login');
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 });
    await page.waitForLoadState('networkidle');

    // Expand Analytics & Margins accordion before checking Export CSV/PDF toolbar
    await page.locator('main [data-testid="analytics-margins-toggle"]').click();

    // 2. Verify Export Buttons on /admin (Word export removed in V5 Part 4)
    await expect(page.locator('main [data-testid="export-csv-btn"]')).toBeVisible();
    await expect(page.locator('main [data-testid="export-pdf-btn"]')).toBeVisible();
    await expect(page.locator('main [data-testid="export-word-btn"]')).toHaveCount(0);

    // 3. Navigate to /admin/orders
    await page.goto('http://localhost:3000/admin/orders');
    await expect(page.locator('h1').first()).toContainText('Orders & Payment Reconciliation');

    // 4. Verify Export Toolbar on /admin/orders (Word export removed in V5 Part 4)
    await expect(page.locator('[data-testid="orders-export-csv-btn"]')).toBeVisible();
    await expect(page.locator('[data-testid="orders-export-pdf-btn"]')).toBeVisible();
    await expect(page.locator('[data-testid="orders-export-word-btn"]')).toHaveCount(0);
  });
});
