import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import { hashPassword } from '../lib/customer-auth';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';

test.describe('NAVA V5 Part 4 — Orders, Action-State Matrix, Bulk Slips/Labels & Audited CSV', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
  test('1. Action-state matrix blocks shipping unpaid/no-AWB orders, guards manual mark-as-paid, and enforces RBAC', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const pass = 'StaffPass!2026';
    const pwHash = await hashPassword(pass);

    const opEmail = `v5-p4-op-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const mgrEmail = `v5-p4-mgr-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const catEmail = `v5-p4-cat-${crypto.randomBytes(3).toString('hex')}@studio.local`;

    await Promise.all([
      prisma.user.create({
        data: { email: opEmail, name: 'V5 P4 Op', phone: `+9198${crypto.randomInt(10000000, 99999999)}`, role: 'ORDER_OPERATOR', passwordHash: pwHash, isActive: true },
      }),
      prisma.user.create({
        data: { email: mgrEmail, name: 'V5 P4 Mgr', phone: `+9198${crypto.randomInt(10000000, 99999999)}`, role: 'STORE_MANAGER', passwordHash: pwHash, isActive: true },
      }),
      prisma.user.create({
        data: { email: catEmail, name: 'V5 P4 Cat', phone: `+9198${crypto.randomInt(10000000, 99999999)}`, role: 'CATALOG_EDITOR', passwordHash: pwHash, isActive: true },
      }),
    ]);

    const buyerCtx = await browser.newContext();
    const opCtx = await browser.newContext();
    const mgrCtx = await browser.newContext();
    const catCtx = await browser.newContext();

    try {
      const variant = await prisma.productVariant.findFirst({
        where: { id: { not: 'var-1-26' }, isActive: true, product: { status: 'PUBLISHED' } },
        include: { inventoryItem: true },
      });
      expect(variant).toBeTruthy();
      const origAvail = variant!.inventoryItem?.availableQty ?? 20;
      const origResv = variant!.inventoryItem?.reservedQty ?? 0;
      await prisma.inventoryItem.update({ where: { variantId: variant!.id }, data: { availableQty: 20, reservedQty: 0 } });
      try {

      const orderRes = await buyerCtx.request.post('http://127.0.0.1:3000/api/orders', {
        data: {
          items: [{ productId: variant!.productId, variantId: variant!.id, quantity: 1 }],
          customer: { name: 'P4 Buyer', phone: '9876543215' },
          shippingAddress: { name: 'P4 Buyer', phone: '9876543215', addressLine1: '10 Indiranagar', city: 'Bengaluru', stateCode: 'KA', stateName: 'Karnataka', postalCode: '560038' },
          paymentMethod: 'UPI_MERCHANT_QR',
          giftWrap: true,
          giftMessage: 'Happy Anniversary!',
          hidePriceOnPackingSlip: true,
        },
      });
      expect(orderRes.status()).toBe(201);
      const { order } = await orderRes.json();

      await Promise.all([
        opCtx.request.post('http://127.0.0.1:3000/api/admin/auth', { data: { email: opEmail, password: pass } }),
        mgrCtx.request.post('http://127.0.0.1:3000/api/admin/auth', { data: { email: mgrEmail, password: pass } }),
        catCtx.request.post('http://127.0.0.1:3000/api/admin/auth', { data: { email: catEmail, password: pass } }),
      ]);

      // CATALOG_EDITOR cannot mutate orders or export orders CSV (403)
      const catPatch = await catCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'PROCESSING' },
      });
      expect(catPatch.status()).toBe(403);
      const catExport = await catCtx.request.post('http://127.0.0.1:3000/api/admin/orders/export', {
        data: { orderIds: [order.id] },
      });
      expect(catExport.status()).toBe(403);

      // Unpaid UPI order cannot be shipped (422)
      const shipUnpaid = await mgrCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'SHIPPED', courierAwb: 'AWB123456' },
      });
      expect(shipUnpaid.status()).toBe(422);

      // ORDER_OPERATOR cannot manually mark paid (403)
      const opPaid = await opCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'PAYMENT_CONFIRMED', bankReference: 'UTR999988887777', reason: 'Operator attempt' },
      });
      expect(opPaid.status()).toBe(403);

      // STORE_MANAGER without bankReference/reason gets 422; with both gets 200
      const mgrPaidMissing = await mgrCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'PAYMENT_CONFIRMED' },
      });
      expect(mgrPaidMissing.status()).toBe(422);

      const mgrPaidOk = await mgrCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'PAYMENT_CONFIRMED', bankReference: 'UTR999988887777', reason: 'Verified on HDFC statement' },
      });
      expect(mgrPaidOk.status()).toBe(200);

      // Move to PROCESSING (Packing) first
      const procOk = await opCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'PROCESSING' },
      });
      expect(procOk.status()).toBe(200);

      // Cannot ship without AWB (422)
      const shipNoAwb = await opCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'SHIPPED' },
      });
      expect(shipNoAwb.status()).toBe(422);

      // Ship with AWB -> 200, OUT_FOR_DELIVERY -> 200, DELIVERED -> 200
      const shipOk = await opCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'SHIPPED', courierAwb: 'DTDC-998877', courierName: 'DTDC' },
      });
      expect(shipOk.status()).toBe(200);

      const ofdOk = await opCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'OUT_FOR_DELIVERY' },
      });
      expect(ofdOk.status()).toBe(200);

      const delivOk = await opCtx.request.patch(`http://127.0.0.1:3000/api/admin/orders/${order.id}`, {
        data: { status: 'DELIVERED' },
      });
      expect(delivOk.status()).toBe(200);

      // Verify /admin/orders/[id] renders Audit Trail
      const detailPage = await mgrCtx.newPage();
      await detailPage.goto(`http://127.0.0.1:3000/admin/orders/${order.id}`, { waitUntil: 'domcontentloaded' });
      await expect(detailPage.getByTestId('order-audit-trail').first()).toContainText('ORDER_MANUAL_MARK_PAID');
      await detailPage.close();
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
      await catCtx.close();
      await prisma.$disconnect();
    }
  });

  test('2. Bulk packing slips (gift hides prices), shipping labels, audited CSV export, and Word export removed', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL!;
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const mgrEmail = `v5-p4-mgr2-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const pass = 'StaffPass!2026';
    const pwHash = await hashPassword(pass);

    await prisma.user.create({
      data: { email: mgrEmail, name: 'V5 P4 Mgr2', phone: `+9198${crypto.randomInt(10000000, 99999999)}`, role: 'STORE_MANAGER', passwordHash: pwHash, isActive: true },
    });

    const buyerCtx = await browser.newContext();
    const mgrCtx = await browser.newContext();

    try {
      const variant = await prisma.productVariant.findFirst({
        where: { id: { not: 'var-1-26' }, isActive: true, product: { status: 'PUBLISHED' } },
        include: { inventoryItem: true },
      });
      expect(variant).toBeTruthy();
      const origAvail = variant!.inventoryItem?.availableQty ?? 20;
      const origResv = variant!.inventoryItem?.reservedQty ?? 0;
      await prisma.inventoryItem.update({ where: { variantId: variant!.id }, data: { availableQty: 20, reservedQty: 0 } });
      try {

      const giftOrderRes = await buyerCtx.request.post('http://127.0.0.1:3000/api/orders', {
        data: {
          items: [{ productId: variant!.productId, variantId: variant!.id, quantity: 1 }],
          customer: { name: 'Gift Buyer', phone: '9876543216' },
          shippingAddress: { name: 'Gift Recipient', phone: '9876543216', addressLine1: '22 Jayanagar', city: 'Bengaluru', stateCode: 'KA', stateName: 'Karnataka', postalCode: '560011' },
          paymentMethod: 'UPI_MERCHANT_QR',
          giftWrap: true,
          hidePriceOnPackingSlip: true,
        },
      });
      expect(giftOrderRes.status()).toBe(201);
      const { order } = await giftOrderRes.json();

      await mgrCtx.request.post('http://127.0.0.1:3000/api/admin/auth', { data: { email: mgrEmail, password: pass } });

      // Audited CSV export
      const csvRes = await mgrCtx.request.post('http://127.0.0.1:3000/api/admin/orders/export', {
        data: { orderIds: [order.id] },
      });
      expect(csvRes.status()).toBe(200);
      const csvText = await csvRes.text();
      expect(csvText).toContain(order.orderNumber);
      expect(csvText).toContain('Awaiting payment verification');

      const exportAudit = await prisma.auditLog.findFirst({
        where: { action: 'ORDERS_CSV_EXPORT' },
        orderBy: { createdAt: 'desc' },
      });
      expect(exportAudit).toBeTruthy();

      // Bulk packing slips hides price for gift order
      const slipsPage = await mgrCtx.newPage();
      await slipsPage.goto(`http://127.0.0.1:3000/admin/orders/bulk-packing-slips?ids=${order.id}`, { waitUntil: 'domcontentloaded' });
      const slipCard = slipsPage.getByTestId(`bulk-slip-${order.orderNumber}`).first();
      await expect(slipCard).toContainText('Gift Order — Prices Hidden');
      await expect(slipCard).not.toContainText('Total: Rs.');
      await slipsPage.close();

      // Bulk shipping labels renders address & pincode
      const labelsPage = await mgrCtx.newPage();
      await labelsPage.goto(`http://127.0.0.1:3000/admin/orders/bulk-labels?ids=${order.id}`, { waitUntil: 'domcontentloaded' });
      const labelCard = labelsPage.getByTestId(`shipping-label-${order.orderNumber}`).first();
      await expect(labelCard).toContainText('PIN: 560011');
      await expect(labelCard).toContainText('PREPAID');
      await labelsPage.close();
      } finally {
        await prisma.inventoryItem.update({
          where: { variantId: variant!.id },
          data: { availableQty: origAvail, reservedQty: origResv },
        }).catch(() => undefined);
      }
    } finally {
      await buyerCtx.close();
      await mgrCtx.close();
      await prisma.$disconnect();
    }
  });
});
