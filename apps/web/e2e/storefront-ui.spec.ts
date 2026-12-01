import { test, expect } from '@playwright/test';
import path from 'path';
import { saveScreenshotSafely } from './helpers/screenshot';

test.describe('Storefront UI & Admin Dashboard Functional Tests', () => {
  const screenshotsDir = path.resolve(process.cwd(), '../../docs/screenshots');
  const ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

  test('Homepage renders hero, categories, featured products and captures screenshot', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1').first()).toContainText('Heirloom Bangles, Crafted for Your Sacred Moments.');
    await expect(page.locator('text=Shop by Category').first()).toBeVisible();
    await expect(page.locator('text=Featured Pieces').first()).toBeVisible();

    await saveScreenshotSafely(page, path.join(screenshotsDir, 'homepage.png'), { fullPage: true });
  });

  test('Shop page renders product grid, filter controls and captures screenshot', async ({ page }) => {
    await page.goto('/shop');
    await expect(page.locator('h1').first()).toContainText('Handcrafted');
    await expect(page.locator('input[name="search"]').first()).toBeVisible();
    await expect(page.locator('article').first()).toBeVisible();

    await saveScreenshotSafely(page, path.join(screenshotsDir, 'shop.png'), { fullPage: true });
  });

  test('Product detail page renders gallery, size selector, price, and captures screenshot', async ({ page }) => {
    await page.goto('/products/ruby-jadau-bridal-chuda');
    await expect(page.locator('h1').first()).toContainText('Ruby Jadau Bridal Chuda Set');
    await expect(page.locator('text=Select Bangle Size:').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add to Bag' }).first()).toBeVisible();

    await saveScreenshotSafely(page, path.join(screenshotsDir, 'product-detail.png'), { fullPage: true });
  });

  test('Cart workflow: add product, open drawer, view cart page, and capture screenshot', async ({ page }) => {
    await page.goto('/products/ruby-jadau-bridal-chuda');
    // Click Add to Bag
    await page.getByRole('button', { name: 'Add to Bag' }).first().click();

    // Verify slide-over drawer appears
    await expect(page.locator('text=Shopping Bag (1)').first()).toBeVisible();

    // Navigate to /cart
    await page.goto('/cart');
    await expect(page.locator('h1').first()).toContainText('Your Shopping Bag');
    await expect(page.locator('text=Ruby Jadau Bridal Chuda Set').first()).toBeVisible();

    await saveScreenshotSafely(page, path.join(screenshotsDir, 'cart.png'), { fullPage: true });
  });

  test('Contact & Studio page renders enquiry form and captures screenshot', async ({ page }) => {
    await page.goto('/contact');
    await expect(page.locator('h1').first()).toContainText('Connect With Our Studio');
    await expect(page.locator('text=Bespoke Bridal & Bulk Return Gifts').first()).toBeVisible();
    await expect(page.locator('input[placeholder="e.g. Ananya Rao"]').first()).toBeVisible();

    await saveScreenshotSafely(page, path.join(screenshotsDir, 'contact.png'), { fullPage: true });
  });

  test('Admin Login portal renders authentication gate and captures screenshot', async ({ page }) => {
    await page.goto('/admin/login');
    await expect(page.locator('text=Studio Administration Portal').first()).toBeVisible();
    await expect(page.locator('input[type="password"]').first()).toBeVisible();

    await saveScreenshotSafely(page, path.join(screenshotsDir, 'admin-login.png'), { fullPage: true });
  });

  test('Admin Dashboard Overview renders metrics cards and captures screenshot', async ({ page }) => {
    await page.goto('/admin/login');
    await page.getByRole('button', { name: 'Auth Token' }).click();
    await page.locator('input[type="password"]').fill(ADMIN_SECRET);
    await page.getByRole('button', { name: 'Authenticate Studio Session' }).click();
    await expect(page).toHaveURL(/\/admin/);

    await expect(page.locator('h1').first()).toContainText('Studio Overview');
    await expect(page.locator('text=Active Published Pieces').first()).toBeVisible();

    await saveScreenshotSafely(page, path.join(screenshotsDir, 'admin-dashboard.png'), { fullPage: true });
  });

  test('Admin Products page renders catalog table and captures screenshot', async ({ page }) => {
    await page.goto('/admin/login');
    await page.getByRole('button', { name: 'Auth Token' }).click();
    await page.locator('input[type="password"]').fill(ADMIN_SECRET);
    await page.getByRole('button', { name: 'Authenticate Studio Session' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await page.goto('/admin/products');

    await expect(page.locator('h1').first()).toContainText('Products Catalogue');
    await expect(page.getByRole('link', { name: 'Add New Piece' })).toBeVisible();

    await saveScreenshotSafely(page, path.join(screenshotsDir, 'admin-products.png'), { fullPage: true });
  });

  test('Mobile viewport renders responsive navigation and hamburger drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); // iPhone 12/13/14 viewport
    await page.goto('/');

    await expect(page.locator('button[aria-label="Open mobile menu"]')).toBeVisible();
    // Open hamburger drawer
    await page.locator('button[aria-label="Open mobile menu"]').click();
    await expect(page.locator('nav').getByRole('link', { name: 'Handmade Bangles' })).toBeVisible();

    await saveScreenshotSafely(page, path.join(screenshotsDir, 'mobile-homepage.png'));
  });
});
