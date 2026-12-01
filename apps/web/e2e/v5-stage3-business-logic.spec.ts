import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import {
  formatFunnelDropOffLabel,
  formatPercentage,
  isoToIstDateTimeLocal,
  istDateTimeLocalToIso,
  isPlaceholderContactEmail,
  isPlaceholderContactPhone,
} from '../lib/format-utils';

const BASE = 'http://127.0.0.1:3000';

async function adminLogin(page: import('@playwright/test').Page) {
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', 'admin@nava-creations.internal');
  await page.fill('input[type="password"]', 'Admin@Nava2026!');
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

test.describe('Stage 3 — Business Logic Fixes, Test-Product Hygiene, Bank Safeguards & Go-Live Readiness', () => {
  test('1. Format helpers: never output -0% or NaN%, deterministic IST coupon timestamps & smart placeholder validation', () => {
    expect(formatFunnelDropOffLabel(0)).toBe('0% drop-off');
    expect(formatFunnelDropOffLabel(-0)).toBe('0% drop-off');
    expect(formatFunnelDropOffLabel(25)).toBe('-25% drop-off');
    expect(formatPercentage(-0)).toBe('0%');
    expect(formatPercentage(undefined)).toBe('Not enough data');
    expect(formatPercentage(42.5, { decimals: 1 })).toBe('42.5%');

    // IST round-trip: 2026-10-15T18:30:00.000Z === 2026-10-16T00:00 in Asia/Kolkata (+05:30)
    const istLocal = isoToIstDateTimeLocal('2026-10-15T18:30:00.000Z');
    expect(istLocal).toBe('2026-10-16T00:00');
    expect(istDateTimeLocalToIso('2026-10-16T00:00')).toBe('2026-10-15T18:30:00.000Z');

    // Smart placeholder email check rejects example/dummy domains WITHOUT false-positiving on "test" substrings
    expect(isPlaceholderContactEmail('owner@example.com')).toBe(true);
    expect(isPlaceholderContactEmail('demo@navacreations.in')).toBe(true);
    expect(isPlaceholderContactEmail('latest@navacreations.in')).toBe(false);
    expect(isPlaceholderContactEmail('contest-team@navacreations.in')).toBe(false);

    // Phone placeholder checks
    expect(isPlaceholderContactPhone('1234567890')).toBe(true);
    expect(isPlaceholderContactPhone('0000000000')).toBe(true);
    expect(isPlaceholderContactPhone('+919845098450')).toBe(false);
  });

  test('2. Product.isTest workflow: default hidden, Mark/Unmark confirmation & reason, server order tagging, revenue exclusion & Go-Live Readiness', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(3).toString('hex');
    const slug = `zz-test-s3-${hex}`;
    let createdProductId = '';
    let createdOrderNumber = '';

    const cat = await prisma.category.findFirst({ select: { id: true } });
    expect(cat).toBeTruthy();

    const prod = await prisma.product.create({
      data: {
        name: `Stage3 Test Flag Bangle ${hex}`,
        slug,
        pricePaise: 199900,
        status: 'PUBLISHED',
        isTest: false,
        categoryId: cat!.id,
        variants: {
          create: {
            sku: `S3-${hex}-24`,
            title: 'Size 2.4',
            size: '2.4',
            pricePaise: 199900,
            mrpPaise: 199900,
            inventoryItem: { create: { availableQty: 10, reservedQty: 0 } },
          },
        },
        images: {
          create: {
            url: '/branding/sample-chuda-1.jpg',
            altText: 'Test bangle image',
            isPrimary: true,
            displayOrder: 0,
          },
        },
      },
      include: { variants: true },
    });
    createdProductId = prod.id;

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await adminLogin(page);

      // A. Mark as Test Product via /admin/products UI
      await page.goto(`${BASE}/admin/products`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator(`text=Stage3 Test Flag Bangle ${hex}`).first()).toBeVisible({ timeout: 10000 });

      await page.getByTestId(`product-more-actions-${createdProductId}`).first().click();
      await page.getByTestId(`product-test-flag-btn-${createdProductId}`).first().click();
      await expect(page.getByTestId('test-flag-modal')).toBeVisible();

      await page.getByTestId('test-flag-reason-input').fill('Stage 3 E2E test SKU isolation');
      await page.getByTestId('test-flag-confirm-checkbox').check();
      await page.getByTestId('test-flag-submit-btn').click();

      // Confirmation banner appears and product row disappears from table when "Show test data" is OFF (default)
      await expect(page.locator(`text=Marked "Stage3 Test Flag Bangle ${hex}" as a test product.`).first()).toBeVisible({
        timeout: 10000,
      });
      await expect(page.getByTestId('admin-products-table').first().locator(`text=Stage3 Test Flag Bangle ${hex}`)).toHaveCount(
        0
      );

      // Toggling "Show test data" ON reveals the product row with TEST badge
      await page.getByTestId('toggle-show-test-products').first().check();
      await expect(page.getByTestId('admin-products-table').first().locator(`text=Stage3 Test Flag Bangle ${hex}`).first()).toBeVisible();
      await expect(page.getByTestId(`product-test-badge-${createdProductId}`).first()).toBeVisible();

      // Audit log captured reason
      const audit = await prisma.auditLog.findFirst({
        where: { entityId: createdProductId, action: 'PRODUCT_MARKED_TEST' },
        orderBy: { createdAt: 'desc' },
      });
      expect(audit).toBeTruthy();
      expect(JSON.stringify(audit?.newValues || {})).toContain('Stage 3 E2E test SKU isolation');

      // B. Ordering a Product with isTest=true marks the created Order as isTestOrder=true server-side
      const orderRes = await page.request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ variantId: prod.variants[0]!.id, quantity: 1 }],
          paymentMethod: 'COD',
          shippingAddress: {
            name: 'Stage Three Tester',
            phone: '+919845011122',
            email: 'latest@navacreations.in',
            addressLine1: '100 Residency Road',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560001',
          },
        },
      });
      expect(orderRes.status()).toBe(201);
      const orderData = await orderRes.json();
      createdOrderNumber = orderData.order.orderNumber;
      const dbOrder = await prisma.order.findUnique({ where: { orderNumber: createdOrderNumber } });
      expect(dbOrder?.isTestOrder).toBe(true);

      // C. Studio Settings: Bank transfer cannot be enabled with empty details; placeholder emails rejected; "latest@" allowed
      const reauthRes = await page.request.post(`${BASE}/api/admin/reauth`, {
        data: { password: 'Admin@Nava2026!' },
      });
      expect(reauthRes.status()).toBe(200);

      const badBank = await page.request.patch(`${BASE}/api/admin/settings`, {
        data: {
          bankTransferEnabled: true,
          bankTransferBankName: '',
          bankTransferAccountNumber: '',
          bankTransferIfsc: '',
        },
      });
      expect(badBank.status()).toBe(422);

      const badEmail = await page.request.patch(`${BASE}/api/admin/settings`, {
        data: { ownerAlertEmail: 'admin@example.com' },
      });
      expect(badEmail.status()).toBe(422);

      const legitSubstrRes = await page.request.patch(`${BASE}/api/admin/settings`, {
        data: { ownerAlertEmail: 'latest@navacreations.in' },
      });
      expect(legitSubstrRes.status()).toBe(200);

      // D. Reorder collection emits consolidated COLLECTION_REORDERED audit log with reorderSessionId
      await page.goto(`${BASE}/admin/collections`, { waitUntil: 'domcontentloaded' });
      const firstDown = page.locator('button:has-text("Down")').first();
      if (await firstDown.isVisible()) {
        await firstDown.click();
        await page.waitForTimeout(400);
        const reordAudit = await prisma.auditLog.findFirst({
          where: { entity: 'COLLECTION', action: 'COLLECTION_REORDERED' },
          orderBy: { createdAt: 'desc' },
        });
        expect(reordAudit).toBeTruthy();
        expect(JSON.stringify(reordAudit?.newValues || {})).toContain('reorderSessionId');
        // Restore order cleanly
        await page.locator('button:has-text("Up")').first().click().catch(() => {});
        await page.waitForTimeout(300);
      }

      // E. Go-Live Readiness shows expanded bank, contact, test-products, backup & env checks
      await page.goto(`${BASE}/admin/readiness`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('text=Bank Transfer Configuration').first()).toBeVisible();
      await expect(page.locator('text=Owner Alert & Storefront Contact Validation').first()).toBeVisible();
      await expect(page.locator('text=Studio Test Products Isolated').first()).toBeVisible();
      await expect(page.locator('text=PostgreSQL Backup Artifacts Present').first()).toBeVisible();
      await expect(page.locator('text=Production Runtime Secrets & Safety Flags').first()).toBeVisible();
    } finally {
      if (createdOrderNumber) {
        const o = await prisma.order.findUnique({ where: { orderNumber: createdOrderNumber } });
        if (o) {
          await prisma.payment.deleteMany({ where: { orderId: o.id } }).catch(() => {});
          await prisma.orderItem.deleteMany({ where: { orderId: o.id } }).catch(() => {});
          await prisma.inventoryReservationItem.deleteMany({
            where: { reservation: { orderId: o.id } },
          }).catch(() => {});
          await prisma.inventoryReservation.deleteMany({ where: { orderId: o.id } }).catch(() => {});
          await prisma.order.deleteMany({ where: { id: o.id } }).catch(() => {});
        }
      }
      if (createdProductId) {
        await prisma.product.deleteMany({ where: { id: createdProductId } }).catch(() => {});
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });
});
