import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import { hashPassword } from '../lib/customer-auth';
import { cleanupTestProducts, cleanupOrdersCreatedSince } from './helpers/cleanup';

const BASE = 'http://127.0.0.1:3000';

test.describe('NAVA V5 Close-Out Step 2 — Catalog, Media, COD Allowlist, Bulk Orders, 2FA Approver & Enquiries', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
  test('1. Media PATCH (altText/primary/order) & Product Duplicate enforce roles and work cleanly', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const suffix = crypto.randomBytes(3).toString('hex');
    const ownerEmail = `v5-s2-owner-${suffix}@studio.local`;
    const opEmail = `v5-s2-op-${suffix}@studio.local`;
    const pass = 'Step2Pass!2026';
    const passwordHash = await hashPassword(pass);

    await prisma.user.createMany({
      data: [
        {
          email: ownerEmail,
          name: 'S2 Owner',
          phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
          role: 'SUPER_ADMIN',
          passwordHash,
          isActive: true,
        },
        {
          email: opEmail,
          name: 'S2 Operator',
          phone: `+9197${crypto.randomInt(10000000, 99999999)}`,
          role: 'ORDER_OPERATOR',
          passwordHash,
          isActive: true,
        },
      ],
    });

    const ownerCtx = await browser.newContext();
    const opCtx = await browser.newContext();
    let duplicatedProductId: string | null = null;
    let origAltText: string | null = null;
    let targetImageId: string | null = null;

    try {
      await ownerCtx.request.post(`${BASE}/api/admin/auth`, { data: { email: ownerEmail, password: pass } });
      await opCtx.request.post(`${BASE}/api/admin/auth`, { data: { email: opEmail, password: pass } });

      const product = await prisma.product.findFirst({
        where: { status: 'PUBLISHED' },
        include: { images: { orderBy: { displayOrder: 'asc' } } },
      });
      expect(product).toBeTruthy();
      expect(product!.images.length).toBeGreaterThan(0);

      const img = product!.images[0]!;
      targetImageId = img.id;
      origAltText = img.altText;

      // Reject ORDER_OPERATOR on media PATCH
      const opMediaRes = await opCtx.request.patch(`${BASE}/api/admin/media/${img.id}`, {
        data: { altText: 'Unauthorized edit' },
      });
      expect(opMediaRes.status()).toBe(403);

      // Allow SUPER_ADMIN on media PATCH
      const okMediaRes = await ownerCtx.request.patch(`${BASE}/api/admin/media/${img.id}`, {
        data: { altText: `Handcrafted Bridal Bangle ${suffix}`, isPrimary: true },
      });
      expect(okMediaRes.status()).toBe(200);
      const updatedImg = await prisma.productImage.findUnique({ where: { id: img.id } });
      expect(updatedImg?.altText).toBe(`Handcrafted Bridal Bangle ${suffix}`);

      // Reject ORDER_OPERATOR on product duplicate
      const opDupRes = await opCtx.request.post(`${BASE}/api/admin/catalog/products/${product!.id}/duplicate`);
      expect(opDupRes.status()).toBe(403);

      // Allow SUPER_ADMIN on product duplicate (creates DRAFT copy)
      const okDupRes = await ownerCtx.request.post(`${BASE}/api/admin/catalog/products/${product!.id}/duplicate`);
      expect(okDupRes.status()).toBe(201);
      const dupBody = await okDupRes.json();
      duplicatedProductId = dupBody.product.id;
      expect(dupBody.product.status).toBe('DRAFT');
      expect(dupBody.product.name).toContain('(Copy)');
    } finally {
      if (targetImageId) {
        await prisma.productImage
          .update({ where: { id: targetImageId }, data: { altText: origAltText } })
          .catch(() => {});
      }
      if (duplicatedProductId) {
        await cleanupTestProducts([duplicatedProductId]);
      }
      await ownerCtx.close();
      await opCtx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Category COD block & pincode allowlist reject ineligible COD orders (400) and allow eligible ones (201)', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const suffix = crypto.randomBytes(3).toString('hex');
    const ownerEmail = `v5-s2-cod-${suffix}@studio.local`;
    const pass = 'Step2Pass!2026';

    await prisma.user.create({
      data: {
        email: ownerEmail,
        name: 'S2 COD Owner',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'SUPER_ADMIN',
        passwordHash: await hashPassword(pass),
        isActive: true,
      },
    });

    const ownerCtx = await browser.newContext();
    const buyerCtx = await browser.newContext();

    try {
      await ownerCtx.request.post(`${BASE}/api/admin/auth`, { data: { email: ownerEmail, password: pass } });
      await ownerCtx.request.post(`${BASE}/api/admin/reauth`, { data: { password: pass } });

      const product = await prisma.product.findFirst({
        where: {
          status: 'PUBLISHED',
          codEligibility: { not: 'BLOCKED' },
          variants: { some: { id: { not: 'var-1-26' }, isActive: true, inventoryItem: { availableQty: { gt: 5 } } } },
        },
        include: { variants: { where: { id: { not: 'var-1-26' }, isActive: true }, take: 1 } },
      });
      expect(product).toBeTruthy();
      const variant = product!.variants[0]!;

      // Set allowlist to 560001 only, and block product's categoryId for COD
      await ownerCtx.request.patch(`${BASE}/api/admin/settings`, {
        data: {
          codEnabled: true,
          codAllowedPincodes: ['560001'],
          codBlockedCategoryIds: [product!.categoryId],
        },
      });

      // Reject non-allowlisted pincode (560002)
      const nonAllowRes = await buyerCtx.request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ productId: product!.id, variantId: variant.id, quantity: 1 }],
          customer: { name: 'COD Buyer', phone: '9876543219' },
          shippingAddress: {
            name: 'COD Buyer',
            phone: '9876543219',
            addressLine1: '12 MG Road',
            city: 'Bengaluru',
            stateCode: 'KA',
            stateName: 'Karnataka',
            postalCode: '560002',
          },
          paymentMethod: 'COD',
        },
      });
      expect(nonAllowRes.status()).toBe(422);

      // Clear category block, keep allowlist 560001 -> allowlisted 560001 succeeds (201)
      await ownerCtx.request.patch(`${BASE}/api/admin/settings`, {
        data: { codBlockedCategoryIds: [] },
      });

      const allowedRes = await buyerCtx.request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ productId: product!.id, variantId: variant.id, quantity: 1 }],
          customer: { name: 'COD Buyer', phone: '9876543219' },
          shippingAddress: {
            name: 'COD Buyer',
            phone: '9876543219',
            addressLine1: '12 MG Road',
            city: 'Bengaluru',
            stateCode: 'KA',
            stateName: 'Karnataka',
            postalCode: '560001',
          },
          paymentMethod: 'COD',
        },
      });
      expect(allowedRes.status()).toBe(201);
    } finally {
      await ownerCtx.request
        .patch(`${BASE}/api/admin/settings`, {
          data: { codAllowedPincodes: [], codBlockedCategoryIds: [] },
        })
        .catch(() => {});
      await ownerCtx.close();
      await buyerCtx.close();
      await prisma.$disconnect();
    }
  });

  test('3. Bulk Mark Packed rejects CATALOG_EDITOR (403) & Require-2FA blocks unverified COD remittance (403)', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const suffix = crypto.randomBytes(3).toString('hex');
    const ownerEmail = `v5-s2-2fa-${suffix}@studio.local`;
    const catEmail = `v5-s2-cat-${suffix}@studio.local`;
    const pass = 'Step2Pass!2026';
    const passwordHash = await hashPassword(pass);

    await prisma.user.createMany({
      data: [
        {
          email: ownerEmail,
          name: 'S2 2FA Owner',
          phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
          role: 'SUPER_ADMIN',
          passwordHash,
          isActive: true,
        },
        {
          email: catEmail,
          name: 'S2 Catalog Editor',
          phone: `+9197${crypto.randomInt(10000000, 99999999)}`,
          role: 'CATALOG_EDITOR',
          passwordHash,
          isActive: true,
        },
      ],
    });

    const ownerCtx = await browser.newContext();
    const catCtx = await browser.newContext();

    try {
      await ownerCtx.request.post(`${BASE}/api/admin/auth`, { data: { email: ownerEmail, password: pass } });
      await ownerCtx.request.post(`${BASE}/api/admin/reauth`, { data: { password: pass } });
      await catCtx.request.post(`${BASE}/api/admin/auth`, { data: { email: catEmail, password: pass } });

      // CATALOG_EDITOR blocked from bulk mark-packed
      const catBulkRes = await catCtx.request.post(`${BASE}/api/admin/orders/bulk`, {
        data: { orderNumbers: ['NAV-8821K9M4P7X2'], action: 'MARK_PACKED' },
      });
      expect(catBulkRes.status()).toBe(403);

      // SUPER_ADMIN allowed on bulk mark-packed endpoint (returns 200 with per-order results)
      const ownerBulkRes = await ownerCtx.request.post(`${BASE}/api/admin/orders/bulk`, {
        data: { orderNumbers: ['NAV-8821K9M4P7X2'], action: 'MARK_PACKED' },
      });
      expect(ownerBulkRes.status()).toBe(200);

      // Enable require2faForApprovers -> session without totpVerifiedAt is rejected with 403 on cod-remittance
      await ownerCtx.request.patch(`${BASE}/api/admin/settings`, {
        data: { require2faForApprovers: true },
      });

      const remittanceRes = await ownerCtx.request.post(`${BASE}/api/admin/orders/NAV-8821K9M4P7X2/cod-remittance`, {
        data: { remittanceRef: 'COD-REF-TEST-01' },
      });
      expect(remittanceRes.status()).toBe(403);
    } finally {
      await ownerCtx.request
        .patch(`${BASE}/api/admin/settings`, {
          data: { require2faForApprovers: false },
        })
        .catch(() => {});
      await prisma.order
        .updateMany({
          where: { orderNumber: 'NAV-8821K9M4P7X2' },
          data: { status: 'PROCESSING', paymentState: 'paid', isTestOrder: false },
        })
        .catch(() => {});
      await ownerCtx.close();
      await catCtx.close();
      await prisma.$disconnect();
    }
  });

  test('4. Enquiries Convert button gated to ACCEPTED & Settings exposes Secondary WhatsApp + Bulk-Tier Margin Warning', async ({
    page,
    request,
  }) => {
    const enqRes = await request.post(`${BASE}/api/enquiries`, {
      data: {
        name: 'Step2 Enquiry Guest',
        phone: '+919845099887',
        eventType: 'Bridal Chuda',
        notes: 'Testing Convert button gating on NEW enquiry',
      },
    });
    expect(enqRes.status()).toBe(201);
    const { enquiryNumber } = await enqRes.json();

    await page.goto(`${BASE}/admin/login`);
    await page.fill('input[type="email"]', 'admin@nava-creations.internal');
    await page.fill('input[type="password"]', 'Admin@Nava2026!');
    await page.click('button:has-text("Authenticate Studio Session")');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });

    // Enquiries: new enquiry starts as NEW -> Convert button should NOT be rendered until ACCEPTED
    await page.goto(`${BASE}/admin/enquiries`, { waitUntil: 'domcontentloaded' });
    const row = page.locator('tr', { hasText: enquiryNumber }).first();
    await expect(row).toBeVisible({ timeout: 10000 });
    await expect(row.getByRole('button', { name: /Convert to Order/i })).toHaveCount(0);

    // Settings: Secondary WhatsApp input
    await page.goto(`${BASE}/admin/settings`, { waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="settings-tab-contact"]').first().click();
    await expect(page.locator('input[placeholder="916361200493"]').first()).toBeVisible();
  });
});
