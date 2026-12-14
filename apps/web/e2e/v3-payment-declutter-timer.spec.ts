import { test, expect } from '@playwright/test';
import { isPaymentVerified, ALL_PAYMENT_LIFECYCLE_STATES } from '../lib/orders/state';
import { cleanupTestOrders } from './helpers/cleanup';

const ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET ||
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

test.describe('NAVA V3 Section 2 — Payment Page Declutter, Calm Timer & Return-From-UPI Poll', () => {
  test('1. Unit: isPaymentVerified returns true only for paid|confirmed|packed|shipped|delivered and COD', () => {
    const verifiedStates = ['paid', 'confirmed', 'packed', 'shipped', 'delivered'];
    for (const s of ALL_PAYMENT_LIFECYCLE_STATES) {
      const expected = verifiedStates.includes(s);
      expect(isPaymentVerified({ paymentState: s, paymentMethod: 'UPI_MERCHANT_QR' })).toBe(expected);
    }
    expect(isPaymentVerified({ paymentState: 'confirmed', paymentMethod: 'COD', status: 'PENDING_PAYMENT' })).toBe(true);
    expect(isPaymentVerified({ paymentState: 'paid', paymentMethod: 'COD', status: 'CANCELLED' })).toBe(false);
    expect(isPaymentVerified(null)).toBe(false);
  });

  test('2. Pending UPI screen hides timeline/referral/WhatsApp box/0%-fee/tips, uses 10m calm timer, Copy UPI ID, delays UTR 120s, and polls on visibilitychange', async ({
    page,
    request,
    context,
  }) => {
    const { PrismaClient } = require('@prisma/client');
    const prisma = new PrismaClient();
    let createdOrderNum = '';

    try {
      const res = await request.post('/api/orders', {
        data: {
          items: [{ variantId: 'var-1-24', quantity: 1 }],
          customer: { name: 'Rhea Rao', phone: `9845${Date.now().toString().slice(-6)}` },
          shippingAddress: {
            name: 'Rhea Rao',
            phone: `9845${Date.now().toString().slice(-6)}`,
            addressLine1: '18 Indiranagar 100ft Rd',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560038',
          },
          paymentMethod: 'UPI_MERCHANT_QR',
        },
      });
      expect(res.ok()).toBeTruthy();
      const body = await res.json();
      createdOrderNum = body.order.orderNumber;

      const cookieHeader = res.headers()['set-cookie'] || '';
      const viewCookie = cookieHeader.match(new RegExp(`nava_order_view_${createdOrderNum}=([^;]+)`))?.[1];
      if (viewCookie) {
        await context.addCookies([
          { name: `nava_order_view_${createdOrderNum}`, value: viewCookie, domain: '127.0.0.1', path: '/' },
        ]);
      }

      // 1. Default timer is <= 10:00 (not 15:00)
      await page.goto(`/orders/${createdOrderNum}`);
      const countdown = page.locator('[data-testid="payment-hold-countdown"]');
      await expect(countdown).toBeVisible({ timeout: 10000 });
      const timerText = await countdown.innerText();
      expect(timerText).toMatch(/(08|09|10):[0-5]\d/);
      expect(timerText).not.toMatch(/1[1-5]:\d\d/);

      // 2. Cluttered blocks strictly hidden on pending UPI; UTR form is visible and expanded by default (Phase 1 C5)
      await expect(page.locator('[data-testid="timeline-stage-1"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="order-whatsapp-status"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="referral-share-card"]')).toHaveCount(0);
      await expect(page.locator('text=0% UPI fee')).toHaveCount(0);
      await expect(page.locator('text=Packed flat in cushioned keepsake boxes')).toHaveCount(0);
      await expect(page.locator('[data-testid="utr-submission-section"]')).toBeVisible();
      await expect(page.locator('[data-testid="modal-utr-input"]')).toBeVisible();

      // 3. Discreet Need Help? + Copy UPI ID + redundant payment-details-toggle removed in Part 1 UX cleanup
      await expect(page.locator('[data-testid="whatsapp-help-btn"]')).toContainText('Need Help?');
      await expect(page.locator('[data-testid="copy-upi-id-btn"]')).toBeVisible();
      await expect(page.locator('[data-testid="payment-details-toggle"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="payment-note-value"]')).toBeVisible();

      // 4. Advance order createdAt >= 120s -> delayed-utr-nudge banner appears cleanly
      await prisma.order.update({
        where: { orderNumber: createdOrderNum },
        data: { createdAt: new Date(Date.now() - 150_000) },
      });
      await page.reload();
      await expect(page.locator('[data-testid="delayed-utr-nudge"]')).toBeVisible({ timeout: 10000 });
      await expect(page.locator('[data-testid="modal-utr-input"]')).toBeVisible();

      // 5. Simulate admin verifying payment in backend, then fire visibilitychange (return from UPI app)
      // Verify client immediately polls and reveals verified state + timeline/referral/WhatsApp/care box
      const adminAuth = await request.post('/api/admin/auth', { data: { token: ADMIN_SECRET } });
      const adminCookie = (adminAuth.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1] || '';
      const ord = await prisma.order.findUnique({ where: { orderNumber: createdOrderNum } });

      let paymentStatusPolled = false;
      page.on('request', (req) => {
        if (req.url().includes(`/api/orders/${createdOrderNum}/payment-status`)) {
          paymentStatusPolled = true;
        }
      });

      const approveRes = await request.post(`/api/admin/orders/${createdOrderNum}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: {
          verifiedTransactionId: `5112${Date.now().toString().slice(-8)}`,
          amountPaise: ord!.totalPaise,
        },
      });
      expect(approveRes.ok()).toBeTruthy();

      paymentStatusPolled = false;
      await page.evaluate(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });

      await expect(page.locator('text=Verified Digital Payment Receipt')).toBeVisible({ timeout: 10000 });
      expect(paymentStatusPolled).toBe(true);
      await expect(page.locator('[data-testid="timeline-stage-1"]')).toBeVisible();
      await expect(page.locator('[data-testid="order-whatsapp-status"]')).toBeVisible();
      await expect(page.locator('[data-testid="referral-share-card"]')).toBeVisible();
      await expect(page.locator('text=Packed flat in cushioned keepsake boxes')).toBeVisible();
    } finally {
      await cleanupTestOrders([createdOrderNum]);
      await prisma.$disconnect();
    }
  });
});
