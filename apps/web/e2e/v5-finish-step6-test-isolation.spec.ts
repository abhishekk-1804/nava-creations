import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { hashPassword } from '../lib/customer-auth';

const SCREENSHOT_DIR = path.resolve(__dirname, '../../../docs/screenshots/v5-finish/step6');

async function adminLoginPage(page: import('@playwright/test').Page) {
  await page.goto('/admin/login');
  await page.fill('input[type="email"]', 'admin@nava-creations.internal');
  await page.fill('input[type="password"]', 'Admin@Nava2026!');
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

async function assertNoMainOverflow(page: import('@playwright/test').Page) {
  const metrics = await page.evaluate(() => {
    const main = document.querySelector('main');
    return {
      htmlOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      mainOverflow: main ? main.scrollWidth > main.clientWidth : false,
    };
  });
  expect(metrics.htmlOverflow).toBe(false);
  expect(metrics.mainOverflow).toBe(false);
}

test.describe('V5 Finish Step 6 — Test Data Isolation & Default-OFF Show Test Data Filters', () => {
  test('1. Default-OFF Show test data toggle hides marked test data across staff, enquiries, promotions, reviews, orders, customers until toggled on', async ({
    browser,
    request,
  }) => {
    test.setTimeout(120000);
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');

    const staffEmail = `zz-test-staff-${hex}@studio.local`;
    const customerEmail = `zz-test-cust-${hex}@example.com`;
    const enqName = `zz-test-Enq-${hex}`;
    const promoCode = `ZZ-TEST-CPN-${hex.toUpperCase()}`;
    const revName = `zz-test-Reviewer-${hex}`;
    const orderNumber = `zz-test-ORD-${hex.toUpperCase()}`;

    let createdStaffId = '';
    let createdCustomerId = '';
    let createdEnquiryId = '';
    let createdCouponId = '';
    let createdReviewId = '';
    let createdOrderId = '';

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    try {
      // Seed one isolated test row in each of the 6 admin list modules
      const staffUser = await prisma.user.create({
        data: {
          email: staffEmail,
          name: `zz-test-Staff Member ${hex}`,
          role: 'ORDER_OPERATOR',
          passwordHash: await hashPassword('TempPass@2026!'),
          isActive: true,
          isTest: true,
        },
      });
      createdStaffId = staffUser.id;

      const custUser = await prisma.user.create({
        data: {
          email: customerEmail,
          name: `zz-test-Customer ${hex}`,
          phone: `+919800${String(Math.floor(100000 + Math.random() * 899999))}`,
          role: 'CUSTOMER',
          isActive: true,
          isTest: true,
        },
      });
      createdCustomerId = custUser.id;

      const enqRes = await request.post('http://127.0.0.1:3000/api/enquiries', {
        data: {
          name: enqName,
          phone: '+919845001122',
          eventType: 'Bridal Chuda',
          notes: 'zz-test- enquiry isolation check',
          clientTimestamp: Date.now() - 2500,
          isTest: true,
        },
      });
      expect(enqRes.status()).toBe(201);
      const enqNum = (await enqRes.json()).enquiryId;
      const enqRow = await prisma.enquiry.findUnique({ where: { enquiryNumber: enqNum } });
      if (enqRow) createdEnquiryId = enqRow.id;

      const cpn = await prisma.coupon.create({
        data: {
          code: promoCode,
          description: 'zz-test- hidden promo',
          type: 'FLAT_AMOUNT',
          value: 10000,
          minOrderPaise: 50000,
          isActive: true,
          isTest: true,
        },
      });
      createdCouponId = cpn.id;

      const revLog = await prisma.auditLog.create({
        data: {
          entity: 'PRODUCT_REVIEW',
          entityId: 'prod-kundan-chuda-01',
          action: 'SUBMIT_REVIEW',
          newValues: {
            productId: 'prod-kundan-chuda-01',
            productSlug: 'regal-kundan-bridal-chuda-kada-set',
            rating: 5,
            title: 'zz-test-Review Headline',
            comment: 'Isolated test review verification.',
            reviewerName: revName,
            verifiedPurchase: false,
            moderationStatus: 'PUBLISHED',
            isTest: true,
            createdAt: new Date().toISOString(),
          },
        },
      });
      createdReviewId = revLog.id;

      const variant = await prisma.productVariant.findFirst({ where: { isActive: true } });
      expect(variant).toBeTruthy();
      const ord = await prisma.order.create({
        data: {
          orderNumber,
          isTestOrder: true,
          status: 'PROCESSING',
          paymentState: 'paid',
          paymentMethod: 'UPI_MERCHANT_QR',
          subtotalPaise: variant!.pricePaise,
          totalPaise: variant!.pricePaise,
          shippingAddress: {
            name: `zz-test-Order Patron ${hex}`,
            phone: '+919845001122',
            addressLine1: '10 Test Street',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560038',
          },
          billingAddress: {
            name: `zz-test-Order Patron ${hex}`,
            phone: '+919845001122',
            addressLine1: '10 Test Street',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560038',
          },
        },
      });
      createdOrderId = ord.id;

      const page = await ctx.newPage();
      await adminLoginPage(page);

      // 1. Staff
      await page.goto('/admin/staff', { waitUntil: 'networkidle' });
      const staffToggle = page.getByTestId('toggle-show-test-data');
      await expect(staffToggle).not.toBeChecked();
      await expect(page.locator('main')).not.toContainText(staffEmail);
      await staffToggle.check();
      await expect(page.locator('main')).toContainText(staffEmail, { timeout: 10000 });
      await staffToggle.uncheck();
      await expect(page.locator('main')).not.toContainText(staffEmail, { timeout: 10000 });
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'staff-1440.png') });

      // 2. Enquiries
      await page.goto('/admin/enquiries', { waitUntil: 'networkidle' });
      const enqToggle = page.getByTestId('toggle-show-test-data');
      await expect(enqToggle).not.toBeChecked();
      await page.getByTestId('enquiries-search-input').fill(enqName);
      await expect(page.locator('main')).not.toContainText(enqName);
      await enqToggle.check();
      await expect(page.locator('main')).toContainText(enqName, { timeout: 10000 });
      await enqToggle.uncheck();
      await page.getByTestId('enquiries-search-input').fill('');
      await expect(page.locator('main')).toContainText('ENQ-2026-1001', { timeout: 10000 });
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'enquiries-clean-1440.png') });

      // 3. Promotions
      await page.goto('/admin/promotions', { waitUntil: 'networkidle' });
      const promoToggle = page.getByTestId('toggle-show-test-data');
      await expect(promoToggle).not.toBeChecked();
      await expect(page.locator('main')).not.toContainText(promoCode);
      await promoToggle.check();
      await expect(page.locator('main')).toContainText(promoCode, { timeout: 10000 });
      await promoToggle.uncheck();
      await expect(page.locator('main')).not.toContainText(promoCode, { timeout: 10000 });
      await expect(page.locator('main')).toContainText('BRIDAL10', { timeout: 10000 });
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'promotions-clean-1440.png') });

      // 4. Reviews
      await page.goto('/admin/reviews', { waitUntil: 'networkidle' });
      const revToggle = page.getByTestId('toggle-show-test-data');
      await expect(revToggle).not.toBeChecked();
      await expect(page.locator('main')).not.toContainText(revName);
      await revToggle.check();
      await expect(page.locator('main')).toContainText(revName, { timeout: 10000 });
      await revToggle.uncheck();
      await expect(page.locator('main')).not.toContainText(revName, { timeout: 10000 });
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'reviews-1440.png') });

      // 5. Orders
      await page.goto('/admin/orders', { waitUntil: 'networkidle' });
      const ordToggle = page.getByTestId('toggle-show-test-data');
      await expect(ordToggle).not.toBeChecked();
      await expect(page.locator('main')).not.toContainText(orderNumber);
      await ordToggle.check();
      await expect(page.locator('main')).toContainText(orderNumber, { timeout: 10000 });
      await ordToggle.uncheck();
      await expect(page.locator('main')).not.toContainText(orderNumber, { timeout: 10000 });
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'orders-clean-1440.png') });

      // 6. Customers + 1440/1280/390 screenshots
      await page.goto('/admin/customers', { waitUntil: 'networkidle' });
      const custToggle = page.getByTestId('toggle-show-test-data');
      await expect(custToggle).not.toBeChecked();
      await expect(page.locator('main')).not.toContainText(customerEmail);
      await custToggle.check();
      await expect(page.locator('main')).toContainText(customerEmail, { timeout: 10000 });
      await custToggle.uncheck();
      await expect(page.locator('main')).not.toContainText(customerEmail, { timeout: 10000 });

      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'customers-1440.png') });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.waitForTimeout(150);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'customers-1280.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(200);
      await assertNoMainOverflow(page);
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'customers-390.png') });
    } finally {
      if (createdOrderId) await prisma.order.deleteMany({ where: { id: createdOrderId } });
      if (createdReviewId) await prisma.auditLog.deleteMany({ where: { id: createdReviewId } });
      if (createdCouponId) await prisma.coupon.deleteMany({ where: { id: createdCouponId } });
      if (createdEnquiryId) await prisma.enquiry.deleteMany({ where: { id: createdEnquiryId } });
      if (createdCustomerId) await prisma.user.deleteMany({ where: { id: createdCustomerId } });
      if (createdStaffId) await prisma.user.deleteMany({ where: { id: createdStaffId } });
      await ctx.close();
      await prisma.$disconnect();
    }
  });
});
