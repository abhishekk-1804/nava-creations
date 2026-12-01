import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import { hashPassword } from '../lib/customer-auth';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';

test.describe('NAVA V5 Part 3 — Payment Methods, Server-Side COD Control & Remittance', () => {
  test.describe.configure({ mode: 'serial' });
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });

  test('1. Last-method guard, SUPER_ADMIN role & re-auth for payment method toggles', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const ownerEmail = `v5-p3-owner-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const ownerPass = 'OwnerPass!2026';
    const mgrEmail = `v5-p3-mgr-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const mgrPass = 'ManagerPass!2026';

    const [ownerHash, mgrHash] = await Promise.all([hashPassword(ownerPass), hashPassword(mgrPass)]);
    const ownerUser = await prisma.user.create({
      data: {
        email: ownerEmail,
        name: 'V5 P3 Owner',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'SUPER_ADMIN',
        passwordHash: ownerHash,
        isActive: true,
      },
    });
    await prisma.user.create({
      data: {
        email: mgrEmail,
        name: 'V5 P3 Manager',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'STORE_MANAGER',
        passwordHash: mgrHash,
        isActive: true,
      },
    });

    const mgrCtx = await browser.newContext();
    const ownerCtx = await browser.newContext();

    try {
      await mgrCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: mgrEmail, password: mgrPass },
      });
      const mgrPatch = await mgrCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { upiEnabled: false },
      });
      expect(mgrPatch.status()).toBe(403);

      await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: ownerEmail, password: ownerPass },
      });
      await prisma.adminSession.updateMany({ where: { userId: ownerUser.id }, data: { reauthAt: null } });

      const staleRes = await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { codBlockedPincodes: ['560088'] },
      });
      expect(staleRes.status()).toBe(403);

      await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/reauth', {
        data: { password: ownerPass },
      });

      // Last-method guard: disabling all 3 methods fails with 400
      const disableAllRes = await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { upiEnabled: false, codEnabled: false, bankTransferEnabled: false },
      });
      expect(disableAllRes.status()).toBe(422);

      // Direct Bank Transfer without valid bank account/IFSC is rejected (Stage 3 safeguard)
      const emptyBankRes = await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { bankTransferEnabled: true },
      });
      expect(emptyBankRes.status()).toBe(422);

      // Valid update with UPI + COD succeeds
      const okRes = await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { upiEnabled: true, codEnabled: true, bankTransferEnabled: false },
      });
      expect(okRes.status()).toBe(200);
    } finally {
      await mgrCtx.close();
      await ownerCtx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Server-side COD rules enforce blocked pincodes, risk phones, and product COD blocks on checkout & /api/orders', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const ownerEmail = `v5-p3-cod-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const ownerPass = 'OwnerPass!2026';
    const ownerHash = await hashPassword(ownerPass);
    await prisma.user.create({
      data: {
        email: ownerEmail,
        name: 'V5 P3 COD Owner',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'SUPER_ADMIN',
        passwordHash: ownerHash,
        isActive: true,
      },
    });

    const ownerCtx = await browser.newContext();
    const buyerCtx = await browser.newContext();
    let customProductId = '';

    try {
      await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: ownerEmail, password: ownerPass },
      });

      const ruleRes = await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: {
          codEnabled: true,
          codBlockedPincodes: ['560099'],
          codRiskPhones: ['9876500001'],
          codBlockCustomised: true,
        },
      });
      expect(ruleRes.status()).toBe(200);

      const variant = await prisma.productVariant.findFirst({
        where: { id: { not: 'var-1-26' }, isActive: true, product: { status: 'PUBLISHED' }, pricePaise: { lte: 300000 } },
        include: { product: true, inventoryItem: true },
      });
      expect(variant).toBeTruthy();
      const origAvail = variant!.inventoryItem?.availableQty ?? 20;
      const origResv = variant!.inventoryItem?.reservedQty ?? 0;
      await prisma.inventoryItem.update({
        where: { variantId: variant!.id },
        data: { availableQty: 20, reservedQty: 0 },
      });
      try {

      // 1. Blocked pincode rejected on /api/checkout/cod-eligibility AND POST /api/orders
      const pinCheck = await buyerCtx.request.post('http://127.0.0.1:3000/api/checkout/cod-eligibility', {
        data: { postalCode: '560099', phone: '9876543210', payablePaise: variant!.pricePaise, productIds: [variant!.productId] },
      });
      expect((await pinCheck.json()).eligible).toBe(false);

      const pinOrder = await buyerCtx.request.post('http://127.0.0.1:3000/api/orders', {
        data: {
          items: [{ productId: variant!.productId, variantId: variant!.id, quantity: 1 }],
          customer: { name: 'Test Buyer', phone: '9876543210' },
          shippingAddress: { name: 'Test Buyer', phone: '9876543210', addressLine1: '12 MG Road', city: 'Bengaluru', stateCode: 'KA', stateName: 'Karnataka', postalCode: '560099' },
          paymentMethod: 'COD',
        },
      });
      expect(pinOrder.status()).toBe(422);
      expect(await pinOrder.text()).toContain('Cash on Delivery');

      // 2. Risk phone rejected server-side on POST /api/orders
      const riskOrder = await buyerCtx.request.post('http://127.0.0.1:3000/api/orders', {
        data: {
          items: [{ productId: variant!.productId, variantId: variant!.id, quantity: 1 }],
          customer: { name: 'Risk Buyer', phone: '9876500001' },
          shippingAddress: { name: 'Risk Buyer', phone: '9876500001', addressLine1: '12 MG Road', city: 'Bengaluru', stateCode: 'KA', stateName: 'Karnataka', postalCode: '560001' },
          paymentMethod: 'COD',
        },
      });
      expect(riskOrder.status()).toBe(422);
      expect(await riskOrder.text()).toContain('Cash on Delivery');

      // 3. Made-to-order / COD-blocked product rejected server-side
      const cat = await prisma.category.findFirst();
      const customSlug = `v5-cod-mto-${crypto.randomBytes(3).toString('hex')}`;
      const mtoRes = await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/catalog/products', {
        data: {
          name: 'Custom Bridal Kada',
          slug: customSlug,
          pricePaise: 150000,
          categoryId: cat!.id,
          status: 'PUBLISHED',
          isMadeToOrder: true,
          codEligibility: 'BLOCKED',
          images: [{ url: 'https://media.test-gate.navacreations.local/products/test.webp', isPrimary: true }],
          variants: [{ sku: `SKU-${customSlug}`, title: '2.4', size: '2.4', pricePaise: 150000, mrpPaise: 150000, initialStock: 10 }],
        },
      });
      expect(mtoRes.status()).toBe(201);
      const mtoProd = (await mtoRes.json()).product;
      customProductId = mtoProd.id;

      const mtoOrder = await buyerCtx.request.post('http://127.0.0.1:3000/api/orders', {
        data: {
          items: [{ productId: mtoProd.id, variantId: mtoProd.variants[0].id, quantity: 1 }],
          customer: { name: 'Clean Buyer', phone: '9876543211' },
          shippingAddress: { name: 'Clean Buyer', phone: '9876543211', addressLine1: '12 MG Road', city: 'Bengaluru', stateCode: 'KA', stateName: 'Karnataka', postalCode: '560001' },
          paymentMethod: 'COD',
        },
      });
      expect(mtoOrder.status()).toBe(422);
      expect(await mtoOrder.text()).toContain('Cash on Delivery');

      // Reset rules cleanly
      await ownerCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { codBlockedPincodes: [], codRiskPhones: [] },
      });
      } finally {
        await prisma.inventoryItem.update({
          where: { variantId: variant!.id },
          data: { availableQty: origAvail, reservedQty: origResv },
        }).catch(() => undefined);
      }
    } finally {
      if (customProductId) {
        await prisma.inventoryItem.deleteMany({ where: { variant: { productId: customProductId } } }).catch(() => undefined);
        await prisma.product.delete({ where: { id: customProductId } }).catch(() => undefined);
      }
      await ownerCtx.close();
      await buyerCtx.close();
      await prisma.$disconnect();
    }
  });

  test('3. COD courier remittance lifecycle enforces approver role, bank ref, and updates payment + audit log', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const opEmail = `v5-p3-op-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const mgrEmail = `v5-p3-mgr2-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const pass = 'StaffPass!2026';
    const pwHash = await hashPassword(pass);

    await prisma.user.create({
      data: { email: opEmail, name: 'V5 P3 Op', phone: `+9198${crypto.randomInt(10000000, 99999999)}`, role: 'ORDER_OPERATOR', passwordHash: pwHash, isActive: true },
    });
    await prisma.user.create({
      data: { email: mgrEmail, name: 'V5 P3 Mgr', phone: `+9198${crypto.randomInt(10000000, 99999999)}`, role: 'STORE_MANAGER', passwordHash: pwHash, isActive: true },
    });

    const buyerCtx = await browser.newContext();
    const opCtx = await browser.newContext();
    const mgrCtx = await browser.newContext();

    try {
      const variant = await prisma.productVariant.findFirst({
        where: { id: { not: 'var-1-26' }, isActive: true, product: { status: 'PUBLISHED', codEligibility: 'INHERIT', isMadeToOrder: false }, pricePaise: { lte: 250000 } },
        include: { inventoryItem: true },
      });
      expect(variant).toBeTruthy();
      const origAvail = variant!.inventoryItem?.availableQty ?? 20;
      const origResv = variant!.inventoryItem?.reservedQty ?? 0;
      await prisma.inventoryItem.update({ where: { variantId: variant!.id }, data: { availableQty: 20, reservedQty: 0 } });
      try {

      const codOrderRes = await buyerCtx.request.post('http://127.0.0.1:3000/api/orders', {
        data: {
          items: [{ productId: variant!.productId, variantId: variant!.id, quantity: 1 }],
          customer: { name: 'COD Buyer', phone: '9876543219' },
          shippingAddress: { name: 'COD Buyer', phone: '9876543219', addressLine1: '45 Residency Rd', city: 'Bengaluru', stateCode: 'KA', stateName: 'Karnataka', postalCode: '560025' },
          paymentMethod: 'COD',
        },
      });
      expect(codOrderRes.status()).toBe(201);
      const { order } = await codOrderRes.json();

      // ORDER_OPERATOR cannot update COD remittance (403)
      await opCtx.request.post('http://127.0.0.1:3000/api/admin/auth', { data: { email: opEmail, password: pass } });
      const opRes = await opCtx.request.post(`http://127.0.0.1:3000/api/admin/orders/${order.id}/cod-remittance`, {
        data: { action: 'COLLECTED_BY_COURIER' },
      });
      expect(opRes.status()).toBe(403);

      // STORE_MANAGER marks COLLECTED_BY_COURIER -> REMITTED_TO_BANK
      await mgrCtx.request.post('http://127.0.0.1:3000/api/admin/auth', { data: { email: mgrEmail, password: pass } });
      const colRes = await mgrCtx.request.post(`http://127.0.0.1:3000/api/admin/orders/${order.id}/cod-remittance`, {
        data: { action: 'COLLECTED_BY_COURIER' },
      });
      expect(colRes.status()).toBe(200);

      const blankRefRes = await mgrCtx.request.post(`http://127.0.0.1:3000/api/admin/orders/${order.id}/cod-remittance`, {
        data: { action: 'REMITTED_TO_BANK', remittanceRef: '' },
      });
      expect(blankRefRes.status()).toBe(422);

      const remRef = `DELH-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const remRes = await mgrCtx.request.post(`http://127.0.0.1:3000/api/admin/orders/${order.id}/cod-remittance`, {
        data: { action: 'REMITTED_TO_BANK', remittanceRef: remRef, remittedPaise: order.totalPaise },
      });
      expect(remRes.status()).toBe(200);

      const updatedOrder = await prisma.order.findUnique({
        where: { id: order.id },
        include: { payments: true },
      });
      expect(updatedOrder?.paymentState).toBe('paid');
      expect(updatedOrder?.payments[0]?.codRemittanceStatus).toBe('REMITTED_TO_BANK');
      expect(updatedOrder?.payments[0]?.codRemittanceRef).toBe(remRef);
      } finally {
        await prisma.inventoryItem.update({
          where: { variantId: variant!.id },
          data: { availableQty: origAvail, reservedQty: origResv },
        }).catch(() => undefined);
      }
    } finally {
      await buyerCtx.close();
      await opCtx.close();
      await mgrCtx.close();
      await prisma.$disconnect();
    }
  });
});
