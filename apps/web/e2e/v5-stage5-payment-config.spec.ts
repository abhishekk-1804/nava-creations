import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { decodeAndVerifyUpiQrBuffer } from '../lib/payment-config-service';

const BASE = 'http://127.0.0.1:3000';

async function adminLogin(page: import('@playwright/test').Page) {
  await page.goto(`${BASE}/admin/login`);
  await page.fill('input[type="email"]', 'admin@nava-creations.internal');
  await page.fill('input[type="password"]', 'Admin@Nava2026!');
  await page.click('button:has-text("Authenticate Studio Session")');
  await expect(page).toHaveURL(/\/admin$/, { timeout: 15000 });
}

test.describe('Stage 5 — Versioned Payment & UPI Management Centre, QR Decode, Snapshots & Reissue', () => {
  test('1. Server-side QR payload decoder matches expected VPA and rejects mismatched VPA or non-UPI QR', async () => {
    const validPng = await QRCode.toBuffer('upi://pay?pa=nava.studio@okicici&pn=NAVA&am=1.00&cu=INR', {
      type: 'png',
      width: 240,
    });
    const okCheck = await decodeAndVerifyUpiQrBuffer(validPng, 'nava.studio@okicici');
    expect(okCheck.valid).toBe(true);
    expect(okCheck.decodedVpa).toBe('nava.studio@okicici');

    const mismatchCheck = await decodeAndVerifyUpiQrBuffer(validPng, 'different@okhdfcbank');
    expect(mismatchCheck.valid).toBe(false);
    expect(mismatchCheck.error).toContain('does not match');

    const nonUpiPng = await QRCode.toBuffer('https://evil.example.com/phish', { type: 'png', width: 220 });
    const badUri = await decodeAndVerifyUpiQrBuffer(nonUpiPng, 'nava.studio@okicici');
    expect(badUri.valid).toBe(false);
    expect(badUri.error).toContain('upi://pay');
  });

  test('2. Full Payment Config lifecycle (Draft -> Verify -> Activate), immutable Order snapshots & Reissue Payment Instructions', async ({
    browser,
  }) => {
    const prisma = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL! } } });
    const hex = crypto.randomBytes(2).toString('hex');
    const vpa2 = `nava.rotated${hex}@okhdfcbank`;
    let orderNumber = '';
    let createdVersionId = '';
    const prevActiveRow = await prisma.paymentConfigVersion.findFirst({
      where: { verificationStatus: 'ACTIVE' },
      orderBy: { versionNumber: 'desc' },
    });

    const variant = await prisma.productVariant.findFirst({
      where: { id: { not: 'var-1-26' }, isActive: true, product: { status: 'PUBLISHED', isTest: false } },
      select: { id: true, inventoryItem: { select: { availableQty: true, reservedQty: true } } },
    });
    expect(variant).toBeTruthy();
    const origAvail = variant!.inventoryItem?.availableQty ?? null;
    const origResv = variant!.inventoryItem?.reservedQty ?? null;

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await adminLogin(page);

      // 1. Place Order under initial active VPA config (v1)
      const orderRes = await page.request.post(`${BASE}/api/orders`, {
        data: {
          items: [{ variantId: variant!.id, quantity: 1 }],
          paymentMethod: 'UPI_MERCHANT_QR',
          shippingAddress: {
            name: 'Snapshot Customer',
            phone: '+919845099887',
            email: 'snapshot@navacreations.in',
            addressLine1: '18 MG Road',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560001',
          },
        },
      });
      expect(orderRes.status()).toBe(201);
      const orderJson = await orderRes.json();
      orderNumber = orderJson.order.orderNumber;
      const guestToken = orderJson.order.guestAccessToken || '';

      const intent1Res = await page.request.post(`${BASE}/api/payments/create-intent`, {
        data: { orderNumber },
        headers: guestToken ? { Authorization: `Bearer ${guestToken}` } : {},
      });
      expect(intent1Res.status()).toBe(200);
      const intent1 = await intent1Res.json();
      const originalVpa = intent1.upiVpa;

      // 2. Open /admin/payments -> Generate Test ₹1 QR -> Create Draft v2 with matching QR PNG -> Verify -> Activate
      await page.goto(`${BASE}/admin/payments`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('payment-config-centre').first()).toBeVisible();

      await page.getByTestId('generate-test-1re-qr-btn').first().click();
      await expect(page.getByTestId('test-1re-qr-box').first()).toBeVisible({ timeout: 10000 });

      const qrBuf = await QRCode.toBuffer(`upi://pay?pa=${vpa2}&pn=NAVA&am=1.00&cu=INR`, { type: 'png', width: 220 });
      await page.getByTestId('open-create-payment-version-btn').first().click();
      await page.getByTestId('draft-upi-vpa-input').first().fill(vpa2);
      await page.getByTestId('draft-qr-file-input').first().setInputFiles({
        name: 'merchant-qr.png',
        mimeType: 'image/png',
        buffer: qrBuf,
      });
      await page.getByTestId('draft-reason-input').first().fill('Quarterly bank account VPA rotation');
      await page.getByTestId('draft-reauth-password').first().fill('Admin@Nava2026!');
      await page.getByTestId('submit-payment-draft-btn').first().click();
      await expect(page.getByTestId('payment-config-feedback').first()).toContainText('QR payload verified', {
        timeout: 10000,
      });

      const createdVer = await prisma.paymentConfigVersion.findFirst({
        where: { upiVpa: vpa2 },
        orderBy: { versionNumber: 'desc' },
      });
      expect(createdVer).toBeTruthy();
      createdVersionId = createdVer!.id;
      const vNum = createdVer!.versionNumber;

      // Verify & Activate Live
      await page.getByTestId(`verify-version-v${vNum}`).first().click();
      await page.getByTestId('transition-password-input').first().fill('Admin@Nava2026!');
      await page.getByTestId('transition-submit-btn').first().click();
      await expect(page.getByTestId(`payment-version-status-v${vNum}`).first()).toContainText('VERIFIED', {
        timeout: 10000,
      });

      await page.getByTestId(`activate-version-v${vNum}`).first().click();
      await page.getByTestId('transition-confirm-destination').first().fill(vpa2);
      await page.getByTestId('transition-password-input').first().fill('Admin@Nava2026!');
      await page.getByTestId('transition-submit-btn').first().click();
      await expect(page.getByTestId(`payment-version-status-v${vNum}`).first()).toContainText('ACTIVE', {
        timeout: 10000,
      });

      // 3. Old Order MUST STILL resolve its immutable checkout snapshot (`originalVpa`), NOT `vpa2`!
      const intentAfterRotateRes = await page.request.post(`${BASE}/api/payments/create-intent`, {
        data: { orderNumber },
        headers: guestToken ? { Authorization: `Bearer ${guestToken}` } : {},
      });
      expect(intentAfterRotateRes.status()).toBe(200);
      expect((await intentAfterRotateRes.json()).upiVpa).toBe(originalVpa);

      // 4. Reissue Payment Instructions on /admin/orders/[orderNumber] -> updates snapshot to active `vpa2` with AuditLog
      await page.goto(`${BASE}/admin/orders/${orderNumber}`, { waitUntil: 'domcontentloaded' });
      await page.getByTestId('reissue-payment-btn').first().click();
      await page.getByTestId('reissue-reason-input').first().fill('Customer requested refreshed UPI handle');
      await page.getByTestId('reissue-confirm-btn').first().click();
      await expect(page.getByTestId('reissue-payment-feedback').first()).toContainText('reissued', {
        timeout: 10000,
      });

      const intentReissuedRes = await page.request.post(`${BASE}/api/payments/create-intent`, {
        data: { orderNumber },
        headers: guestToken ? { Authorization: `Bearer ${guestToken}` } : {},
      });
      expect((await intentReissuedRes.json()).upiVpa).toBe(vpa2);

      const reissueAudit = await prisma.auditLog.findFirst({
        where: { action: 'PAYMENT_INSTRUCTIONS_REISSUED', entityId: orderNumber },
      });
      expect(reissueAudit).toBeTruthy();
    } finally {
      if (orderNumber) {
        const o = await prisma.order.findUnique({ where: { orderNumber } });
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
      if (origAvail !== null && origResv !== null) {
        await prisma.inventoryItem
          .update({
            where: { variantId: variant!.id },
            data: { availableQty: origAvail, reservedQty: origResv },
          })
          .catch(() => {});
      }
      if (createdVersionId) {
        await prisma.paymentConfigVersion.deleteMany({ where: { id: createdVersionId } }).catch(() => {});
        const restoreRow =
          (prevActiveRow
            ? await prisma.paymentConfigVersion.findUnique({ where: { id: prevActiveRow.id } }).catch(() => null)
            : null) ||
          (await prisma.paymentConfigVersion.findFirst({ where: { versionNumber: 1 } }).catch(() => null));
        if (restoreRow) {
          await prisma.paymentConfigVersion
            .update({ where: { id: restoreRow.id }, data: { verificationStatus: 'ACTIVE' } })
            .catch(() => {});
          await page.request
            .post(`${BASE}/api/admin/reauth`, { data: { password: 'Admin@Nava2026!' } })
            .catch(() => {});
          await page.request
            .patch(`${BASE}/api/admin/settings`, {
              data: { upiVpa: restoreRow.upiVpa, isMerchantConfirmed: true },
            })
            .catch(() => {});
        }
      }
      await ctx.close();
      await prisma.$disconnect();
    }
  });
});
