import { test, expect } from '@playwright/test';
import { cleanupTestOrders } from './helpers/cleanup';

const ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET ||
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

test.describe('NAVA V3 Section 3 — Success Screen Order, Once-Only Celebration & Dynamic Referral', () => {
  test('1. /checkout/success places verified confirmation + summary + CTAs above referral, celebrates once per order, honors reduced-motion, and uses dynamic referral rewards', async ({
    page,
    request,
    context,
  }) => {
    const createRes = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: { name: 'Kavitha Shetty', phone: `9845${Date.now().toString().slice(-6)}` },
        shippingAddress: {
          name: 'Kavitha Shetty',
          phone: `9845${Date.now().toString().slice(-6)}`,
          addressLine1: '72 Jayanagar 4th Block',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560011',
        },
        paymentMethod: 'COD',
      },
    });
    expect(createRes.status()).toBe(201);
    const order = (await createRes.json()).order;
    const cookieHeader = createRes.headers()['set-cookie'] || '';
    const viewCookie = cookieHeader.match(new RegExp(`nava_order_view_${order.orderNumber}=([^;]+)`))?.[1];
    if (viewCookie) {
      await context.addCookies([
        { name: `nava_order_view_${order.orderNumber}`, value: viewCookie, domain: '127.0.0.1', path: '/' },
      ]);
    }

    // Track funnel event firings cleanly
    let paidEventCount = 0;
    page.on('request', (req) => {
      if (req.url().includes('/api/analytics/track')) {
        try {
          const post = req.postDataJSON();
          if (post?.event === 'order_paid') paidEventCount++;
        } catch {}
      }
    });

    await page.goto(`/checkout/success?order=${order.orderNumber}`);
    await expect(page.locator('h1:has-text("Order Successfully Placed")')).toBeVisible({ timeout: 10000 });

    // Celebration animates on first load of verified order
    await expect(page.locator('[data-testid="success-celebration"]')).toHaveAttribute('data-celebrated', 'true');

    // Summary & primary CTAs render ABOVE the referral card
    const summaryBox = await page.locator('[data-testid="success-order-summary"]').boundingBox();
    const ctaBox = await page.locator('[data-testid="success-primary-actions"]').boundingBox();
    const referralBox = await page.locator('[data-testid="referral-share-card"]').boundingBox();
    expect(summaryBox).toBeTruthy();
    expect(ctaBox).toBeTruthy();
    expect(referralBox).toBeTruthy();
    expect(summaryBox!.y).toBeLessThan(ctaBox!.y);
    expect(ctaBox!.y).toBeLessThan(referralBox!.y);

    // Reload same order -> celebration does NOT re-trigger & order_paid fires once only
    await page.waitForTimeout(250);
    expect(paidEventCount).toBeLessThanOrEqual(1);
    await page.reload();
    await expect(page.locator('[data-testid="success-celebration"]')).toHaveAttribute('data-celebrated', 'false');
    await page.waitForTimeout(250);
    expect(paidEventCount).toBeLessThanOrEqual(1);

    // Verify prefers-reduced-motion removes animation cleanly
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const animName = await page
      .locator('[data-testid="success-celebration"]')
      .evaluate((el) => window.getComputedStyle(el).animationName);
    expect(animName).toBe('none');

    // Verify dynamic referral settings propagate to /checkout/success and restore afterward
    const adminAuth = await request.post('/api/admin/auth', { data: { token: ADMIN_SECRET } });
    const adminCookie = (adminAuth.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1] || '';

    try {
      const patchRes = await request.patch('/api/admin/settings', {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { referralFriendRewardPaise: 25000, referralAdvocateRewardPaise: 30000 },
      });
      expect(patchRes.ok()).toBeTruthy();

      await page.reload();
      await expect(page.locator('[data-testid="referral-share-card"]')).toContainText('Gift ₹250, Get ₹300');
    } finally {
      await request.patch('/api/admin/settings', {
        headers: { Cookie: `nava_admin_session=${adminCookie}` },
        data: { referralFriendRewardPaise: 20000, referralAdvocateRewardPaise: 20000 },
      });
      await cleanupTestOrders([order.orderNumber]);
    }
  });
});
