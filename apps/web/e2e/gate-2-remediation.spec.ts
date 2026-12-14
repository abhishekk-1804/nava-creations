import { test, expect } from '@playwright/test';
import { SettingsService } from '../lib/settings-service';
import { OrderService } from '../lib/order-service';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';

const ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET ||
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';
const CRON_SECRET = process.env.CRON_SECRET || 'c1d2e3f4a5b60718293a4b5c6d7e8f90c1d2e3f4a5b60718293a4b5c6d7e8f90';

// Helper to obtain authenticated admin session cookie
async function getAdminCookie(request: any): Promise<string> {
  const authRes = await request.post('/api/admin/auth', {
    data: { secretKey: ADMIN_SECRET },
  });
  const setCookie = authRes.headers()['set-cookie'] || '';
  const match = setCookie.match(/nava_admin_session=([^;]+)/);
  return match ? match[1] : '';
}

test.describe('Gate 2 Final Engineering Remediation Suite (ENG-01 to ENG-05)', () => {
  const suiteStart = new Date();

  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
  test.beforeEach(async () => {
    SettingsService.resetForTesting();
  });

  // =========================================================================
  // ENG-01: UTR VERIFICATION WINDOW & EXPIRY BOUNDARIES
  // =========================================================================

  test('ENG-01.1: Verification window retains active reservation before 24h elapses', async ({ request }) => {
    // 1. Create a fresh order
    const orderRes = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Aarav Mehta', phone: '+919886099901' },
        shippingAddress: {
          name: 'Aarav Mehta',
          phone: '+919886099901',
          addressLine1: '14, Cunningham Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560052',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(orderRes.status()).toBe(201);
    const orderData = await orderRes.json();
    const orderNumber = orderData.order.orderNumber;

    // 2. Submit 12-digit UTR - sets status to AWAITING_PAYMENT_VERIFICATION (under_review) with 24-hour hold cap
    const valid12DigitUtr = `4312${Date.now().toString().slice(-8)}`;
    const utrRes = await request.post(`/api/orders/${orderNumber}/submit-utr`, {
      data: { claimedUtr: valid12DigitUtr },
    });
    expect(utrRes.status()).toBe(200);

    // 3. Trigger cron reservation release - this active order must NOT be expired
    const cronRes = await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    expect(cronRes.status()).toBe(200);

    // 4. Verify order remains in AWAITING_PAYMENT_VERIFICATION
    const adminCookie = await getAdminCookie(request);
    const checkRes = await request.get(`/api/admin/orders/${orderNumber}`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
    });
    expect(checkRes.status()).toBe(200);
    const checkData = await checkRes.json();
    expect(checkData.order.status).toBe('AWAITING_PAYMENT_VERIFICATION');
  });

  test('ENG-01.2: Cron reservation release runs safely and requires Bearer auth', async ({ request }) => {
    // Rejects unauthorized trigger
    const unauthRes = await request.post('/api/cron/release-reservations');
    expect(unauthRes.status()).toBe(401);

    // Authorizes with Bearer CRON_SECRET
    const authRes = await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    expect(authRes.status()).toBe(200);
    const body = await authRes.json();
    expect(body.success).toBe(true);
    expect(typeof body.releasedCount).toBe('number');
  });

  // =========================================================================
  // ENG-02: DYNAMIC SHIPPING CONFIGURATION & THRESHOLDS
  // =========================================================================

  test('ENG-02.1: Public GET /api/settings returns dynamic shipping thresholds', async ({ request }) => {
    const res = await request.get('/api/settings');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.settings.freeShippingThresholdPaise).toBe(199900);
    expect(body.settings.standardShippingFeePaise).toBe(15000);
    expect(body.settings.studioCity).toBe('Bengaluru');
  });

  test('ENG-02.2: Shipping fee calculation respects threshold boundaries', () => {
    // 199800 paise (₹1,998) - below threshold: incurs standard fee ₹150 (15000 paise)
    expect(SettingsService.calculateShipping(199800)).toBe(15000);

    // 199900 paise (₹1,999) - exactly at threshold: qualifies for free shipping (0 paise)
    expect(SettingsService.calculateShipping(199900)).toBe(0);

    // 200000 paise (₹2,000) - above threshold: qualifies for free shipping (0 paise)
    expect(SettingsService.calculateShipping(200000)).toBe(0);
  });

  test('ENG-02.3: Order creation dynamically updates shipping fee when store settings change', async () => {
    try {
      // Adjust settings
      await SettingsService.updateSettings({
        freeShippingThresholdPaise: 250000, // ₹2,500
        standardShippingFeePaise: 20000, // ₹200
      });

      const settings = await SettingsService.getSettings();
      expect(settings.freeShippingThresholdPaise).toBe(250000);
      expect(settings.standardShippingFeePaise).toBe(20000);

      // ₹2,000 net subtotal: under ₹2,500 threshold, so standard fee ₹200 applies
      const feeUnder = SettingsService.calculateShipping(200000, settings);
      expect(feeUnder).toBe(20000);

      // ₹2,500 net subtotal: meets threshold, free shipping applies
      const feeAt = SettingsService.calculateShipping(250000, settings);
      expect(feeAt).toBe(0);
    } finally {
      // Reset settings in DB and in-memory cleanly so parallel/subsequent tests aren't affected
      await SettingsService.updateSettings({
        freeShippingThresholdPaise: 199900,
        standardShippingFeePaise: 15000,
      });
      SettingsService.resetForTesting();
    }
  });

  // =========================================================================
  // ENG-03: INDIAN POSTAL PIN CODE VALIDATION
  // =========================================================================

  test('ENG-03.1: Valid 6-digit Indian PIN codes starting with 1-9 pass validation', () => {
    const validPins = ['560001', '110001', '400001', '600001', '700001', '500001'];
    for (const pin of validPins) {
      expect(() => {
        OrderService.validateAddress({
          name: 'Aditi Varma',
          phone: '+919886012345',
          addressLine1: '100 Feet Road, Indiranagar',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: pin,
        });
      }).not.toThrow();
    }
  });

  test('ENG-03.2: PIN codes starting with 0 or malformed are strictly rejected', () => {
    const invalidPins = ['056001', '000000', '56001', '5600001', 'ABCDEF', '56000A', '  '];
    for (const pin of invalidPins) {
      expect(() => {
        OrderService.validateAddress({
          name: 'Aditi Varma',
          phone: '+919886012345',
          addressLine1: '100 Feet Road, Indiranagar',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: pin,
        });
      }).toThrow(/valid 6-digit Indian PIN code/i);
    }
  });

  test('ENG-03.3: POST /api/orders rejects invalid PIN code starting with 0 (HTTP 422)', async ({ request }) => {
    const res = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Test User', phone: '+919886012345', email: 'test@example.in' },
        shippingAddress: {
          name: 'Test User',
          phone: '+919886012345',
          addressLine1: '42, MG Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '056001', // Starts with 0 — invalid Indian postal code
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });

    expect(res.status()).toBe(422);
    const body = await res.json();
    expect(body.message).toMatch(/valid 6-digit Indian PIN code/i);
  });

  // =========================================================================
  // ENG-04: DATABASE-LEVEL UTR PROTECTION & REPLAY DEFENSE
  // =========================================================================

  test('ENG-04.1: Submitting verified UTR on another order throws ConflictError (HTTP 409)', async ({ request }) => {
    const adminCookie = await getAdminCookie(request);

    // 1. Create Order A
    const orderResA = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Customer A', phone: '+919886011111' },
        shippingAddress: {
          name: 'Customer A',
          phone: '+919886011111',
          addressLine1: '1, Commercial Street',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560001',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(orderResA.status()).toBe(201);
    const orderDataA = await orderResA.json();
    const orderNumberA = orderDataA.order.orderNumber;
    const testUtr = `4391${Date.now().toString().slice(-8)}`;

    // 2. Submit UTR on Order A
    const utrResA = await request.post(`/api/orders/${orderNumberA}/submit-utr`, {
      data: { claimedUtr: testUtr },
    });
    expect(utrResA.status()).toBe(200);

    // 3. Admin verifies Order A payment
    const verifyRes = await request.post(`/api/admin/orders/${orderNumberA}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: {
        verifiedTransactionId: testUtr,
        amountPaise: orderDataA.order.totalPaise,
        notes: 'Verified against bank credit ledger',
      },
    });
    expect(verifyRes.status()).toBe(200);

    // 4. Create Order B
    const orderResB = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Customer B', phone: '+919886022222' },
        shippingAddress: {
          name: 'Customer B',
          phone: '+919886022222',
          addressLine1: '2, Residency Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560025',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(orderResB.status()).toBe(201);
    const orderDataB = await orderResB.json();
    const orderNumberB = orderDataB.order.orderNumber;

    // 5. Submit Order A's UTR on Order B: evidence is PRESERVED with DUPLICATE_RRN_COLLISION flag (C6),
    // while allocating the same verified bank credit to Order B MUST be strictly rejected with HTTP 409 Conflict!
    const replayRes = await request.post(`/api/orders/${orderNumberB}/submit-utr`, {
      data: { claimedUtr: testUtr },
    });
    expect(replayRes.status()).toBe(200);
    const replayBody = await replayRes.json();
    expect(replayBody.order.payment.isDuplicateClaim).toBe(true);
    expect(replayBody.order.payment.collisionFlag).toBe('DUPLICATE_RRN_COLLISION');

    const doubleCreditRes = await request.post(`/api/admin/orders/${orderNumberB}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: {
        verifiedTransactionId: testUtr,
        amountPaise: orderDataB.order.totalPaise,
        notes: 'Attempted second allocation of same bank credit',
      },
    });
    expect(doubleCreditRes.status()).toBe(409);
    const doubleCreditBody = await doubleCreditRes.json();
    expect(doubleCreditBody.message).toMatch(/already been verified and credited/i);
  });

  test('ENG-04.2: Concurrent UTR submissions across separate requests serialize safely and prevent unflagged duplicate claims', async ({ request }) => {
    // 1. Create two separate active orders
    const createOrder = async (name: string, phone: string) => {
      const res = await request.post('/api/orders', {
        data: {
          items: [{ variantId: 'var-1-24', quantity: 1 }],
          customer: { name, phone },
          shippingAddress: {
            name,
            phone,
            addressLine1: '123 MG Road',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560001',
          },
          paymentMethod: 'UPI_MERCHANT_QR',
        },
      });
      expect(res.status()).toBe(201);
      return (await res.json()).order.orderNumber;
    };

    const orderNum1 = await createOrder('Concurrent User 1', '+919886044441');
    const orderNum2 = await createOrder('Concurrent User 2', '+919886044442');

    const concurrentUtr = `4382${Date.now().toString().slice(-8)}`;

    // 2. Fire concurrent UTR submission requests simultaneously
    const [res1, res2] = await Promise.all([
      request.post(`/api/orders/${orderNum1}/submit-utr`, { data: { claimedUtr: concurrentUtr } }),
      request.post(`/api/orders/${orderNum2}/submit-utr`, { data: { claimedUtr: concurrentUtr } }),
    ]);

    const statuses = [res1.status(), res2.status()];
    expect(statuses).toContain(200);

    if (statuses.includes(409)) {
      // PostgreSQL pg_advisory_xact_lock serialized execution and rejected duplicate with HTTP 409
      expect(statuses).toContain(409);
    } else {
      expect(res1.status()).toBe(200);
      expect(res2.status()).toBe(200);
      const body1 = await res1.json();
      const body2 = await res2.json();
      const dupFlags = [body1.order.payment.isDuplicateClaim, body2.order.payment.isDuplicateClaim];
      expect(dupFlags.filter((f) => f === false).length).toBe(1);
      expect(dupFlags.filter((f) => f === true).length).toBe(1);
    }
  });

  test('ENG-04.3: Concurrent payment verification with identical transaction ID is rejected by database unique constraint (HTTP 409)', async ({ request }) => {
    const adminCookie = await getAdminCookie(request);

    const createOrder = async (name: string, phone: string, utr: string) => {
      const res = await request.post('/api/orders', {
        data: {
          items: [{ variantId: 'var-1-24', quantity: 1 }],
          customer: { name, phone },
          shippingAddress: {
            name,
            phone,
            addressLine1: '456 Brigade Road',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560025',
          },
          paymentMethod: 'UPI_MERCHANT_QR',
        },
      });
      expect(res.status()).toBe(201);
      const data = await res.json();
      await request.post(`/api/orders/${data.order.orderNumber}/submit-utr`, { data: { claimedUtr: utr } });
      return data.order;
    };

    const tsBase = Date.now().toString().slice(-8);
    const sharedVerifiedTxId = `4371${tsBase}`;
    const ord1 = await createOrder('Verif User 1', '+919886055551', sharedVerifiedTxId);
    const ord2 = await createOrder('Verif User 2', '+919886055552', `4372${tsBase}`);

    // Concurrently verify both orders with the EXACT SAME verifiedTransactionId
    const [ver1, ver2] = await Promise.all([
      request.post(`/api/admin/orders/${ord1.orderNumber}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: {
          verifiedTransactionId: sharedVerifiedTxId,
          amountPaise: ord1.totalPaise,
          notes: 'Admin verification 1',
        },
      }),
      request.post(`/api/admin/orders/${ord2.orderNumber}/verify-payment`, {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: {
          verifiedTransactionId: sharedVerifiedTxId,
          amountPaise: ord2.totalPaise,
          notes: 'Admin verification 2',
        },
      }),
    ]);

    const statuses = [ver1.status(), ver2.status()];
    // Exactly one succeeds (200) and one fails with 409 Conflict due to database unique constraint
    expect(statuses).toContain(200);
    expect(statuses).toContain(409);
  });

  test('ENG-04.4: UTR normalization across API endpoints strictly enforces trimming, upper-casing, regex and length boundaries', async ({ playwright }) => {
    const createOrderWithCtx = async (name: string, phone: string) => {
      const ctx = await playwright.request.newContext();
      const res = await ctx.post('/api/orders', {
        data: {
          items: [{ variantId: 'var-1-24', quantity: 1 }],
          customer: { name, phone },
          shippingAddress: {
            name,
            phone,
            addressLine1: '789 Commercial Street',
            city: 'Bengaluru',
            stateCode: '29',
            stateName: 'Karnataka',
            postalCode: '560001',
          },
          paymentMethod: 'UPI_MERCHANT_QR',
        },
      });
      expect(res.status()).toBe(201);
      const orderNumber = (await res.json()).order.orderNumber;
      return { ctx, orderNumber };
    };

    // 1. Valid 12-digit numeric UTR normalization (trimmed whitespace)
    const c1 = await createOrderWithCtx('Norm User 1', '+919886066661');
    try {
      const clean12 = `4366${Date.now().toString().slice(-8)}`;
      const resNorm = await c1.ctx.post(`/api/orders/${c1.orderNumber}/submit-utr`, {
        data: { claimedUtr: `   ${clean12}   ` },
      });
      expect(resNorm.status()).toBe(200);
      const bodyNorm = await resNorm.json();
      expect(bodyNorm.order.payment.claimedUtr).toBe(clean12);
    } finally {
      await c1.ctx.dispose();
    }

    // 2. Internal spaces rejection
    const c2 = await createOrderWithCtx('Norm User 2', '+919886066662');
    try {
      const resSpaces = await c2.ctx.post(`/api/orders/${c2.orderNumber}/submit-utr`, {
        data: { claimedUtr: '4312 9999 8888' },
      });
      expect(resSpaces.status()).toBe(400);
    } finally {
      await c2.ctx.dispose();
    }

    // 3. Non-digit / special characters rejection (strict 12 numeric digits)
    const c3 = await createOrderWithCtx('Norm User 3', '+919886066663');
    try {
      const resSpecial = await c3.ctx.post(`/api/orders/${c3.orderNumber}/submit-utr`, {
        data: { claimedUtr: 'UPI4312ABC99' },
      });
      expect(resSpecial.status()).toBe(400);
    } finally {
      await c3.ctx.dispose();
    }

    // 4. Empty reference rejection
    const c4 = await createOrderWithCtx('Norm User 4', '+919886066664');
    try {
      const resEmpty = await c4.ctx.post(`/api/orders/${c4.orderNumber}/submit-utr`, {
        data: { claimedUtr: '     ' },
      });
      expect(resEmpty.status()).toBe(422);
    } finally {
      await c4.ctx.dispose();
    }

    // 5. Length boundaries: 12 digits valid, 11 digits & 13 digits rejected
    const c5a = await createOrderWithCtx('Norm User 5A', '+919886066665');
    try {
      const utr12 = `4355${Date.now().toString().slice(-8)}`;
      const res12 = await c5a.ctx.post(`/api/orders/${c5a.orderNumber}/submit-utr`, {
        data: { claimedUtr: utr12 },
      });
      expect(res12.status()).toBe(200);
      expect((await res12.json()).order.payment.claimedUtr).toBe(utr12);
    } finally {
      await c5a.ctx.dispose();
    }

    const c5b = await createOrderWithCtx('Norm User 5B', '+919886066666');
    try {
      const res11 = await c5b.ctx.post(`/api/orders/${c5b.orderNumber}/submit-utr`, {
        data: { claimedUtr: '1'.repeat(11) },
      });
      expect(res11.status()).toBe(400);
    } finally {
      await c5b.ctx.dispose();
    }

    const c5c = await createOrderWithCtx('Norm User 5C', '+919886066667');
    try {
      const res13 = await c5c.ctx.post(`/api/orders/${c5c.orderNumber}/submit-utr`, {
        data: { claimedUtr: '1'.repeat(13) },
      });
      expect(res13.status()).toBe(400);
    } finally {
      await c5c.ctx.dispose();
    }
  });

  // =========================================================================
  // ENG-05: CUSTOMER ORDER TRACKING UI FOR CANCELLED & REFUNDED STATES
  // =========================================================================

  test('ENG-05.1: Cancelled order renders cancellation banner and hides payment QR', async ({ request, page }) => {
    const adminCookie = await getAdminCookie(request);

    // 1. Create an order
    const orderRes = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Rohan Mehra', phone: '+919886033333' },
        shippingAddress: {
          name: 'Rohan Mehra',
          phone: '+919886033333',
          addressLine1: '3, Lavelle Road',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560001',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(orderRes.status()).toBe(201);
    const setCookie = orderRes.headers()['set-cookie'] || '';
    const orderData = await orderRes.json();
    const orderNumber = orderData.order.orderNumber;

    // 2. Admin cancels the order
    const cancelRes = await request.patch(`/api/admin/orders/${orderNumber}`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: {
        status: 'CANCELLED',
        reason: 'Customer requested order cancellation',
      },
    });
    expect(cancelRes.status()).toBe(200);

    // 3. Extract scoped order cookies and visit customer order tracking page
    const apiCookieMatch = setCookie.match(new RegExp(`nava_order_${orderNumber}=([^;]+)`));
    const viewCookieMatch = setCookie.match(new RegExp(`nava_order_view_${orderNumber}=([^;]+)`));
    const cookiesToSet = [];
    if (apiCookieMatch && apiCookieMatch[1]) {
      cookiesToSet.push({
        name: `nava_order_${orderNumber}`,
        value: apiCookieMatch[1],
        domain: '127.0.0.1',
        path: `/api/orders/${orderNumber}`,
      });
    }
    if (viewCookieMatch && viewCookieMatch[1]) {
      cookiesToSet.push({
        name: `nava_order_view_${orderNumber}`,
        value: viewCookieMatch[1],
        domain: '127.0.0.1',
        path: `/orders/${orderNumber}`,
      });
    }
    if (cookiesToSet.length > 0) {
      await page.context().addCookies(cookiesToSet);
    }

    await page.goto(`/orders/${orderNumber}`);
    await page.waitForLoadState('networkidle');

    // 4. Assert cancellation banner is displayed and payment QR form is suppressed
    await expect(page.locator('text=Order Cancelled — Inventory Reservation Released')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('text=Browse Workshop to Re-order')).toBeVisible();
    await expect(page.locator('text=Beneficiary UPI VPA')).not.toBeVisible();
    await expect(page.locator('button:has-text("Submit Reference for Verification")')).not.toBeVisible();
  });
});
