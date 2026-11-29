import { test, expect } from '@playwright/test';
import { cleanupOrdersCreatedSince } from './helpers/cleanup';
import {
  ALL_PAYMENT_LIFECYCLE_STATES,
  ALLOWED_TRANSITIONS,
  TERMINAL_PAYMENT_STATES,
  PaymentLifecycleState,
  assertPaymentLifecycleTransition,
  canTransitionPaymentLifecycle,
} from '../lib/orders/state';
const { prisma } = require('@nava/db');

const CRON_SECRET =
  process.env.CRON_SECRET ||
  'c1d2e3f4a5b60718293a4b5c6d7e8f90c1d2e3f4a5b60718293a4b5c6d7e8f90';
const ADMIN_SECRET =
  process.env.ADMIN_AUTH_SECRET ||
  'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

test.describe('Payment Lifecycle State Machine Certification (Section 2)', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupOrdersCreatedSince(suiteStart);
  });
  test('1. Table-driven matrix verifies all allowed and forbidden transitions plus code guards', async () => {
    const validAdminAndCodCtx = {
      paymentMethod: 'COD',
      payablePaise: 0,
      isWalletOnly: true,
      viaAdminApproval: true,
    };

    // Exhaustive 14 x 14 matrix
    for (const from of ALL_PAYMENT_LIFECYCLE_STATES) {
      for (const to of ALL_PAYMENT_LIFECYCLE_STATES) {
        if (from === to) {
          expect(canTransitionPaymentLifecycle(from, to, validAdminAndCodCtx)).toBe(true);
          continue;
        }
        const expected = ALLOWED_TRANSITIONS[from].includes(to);
        expect(canTransitionPaymentLifecycle(from, to, validAdminAndCodCtx)).toBe(expected);
        if (!expected) {
          expect(() => assertPaymentLifecycleTransition(from, to, validAdminAndCodCtx)).toThrow(
            /Invalid payment lifecycle transition/i
          );
        }
      }
    }

    // Specific forbidden transitions explicitly mandated in Section 2
    const forbiddenPairs: Array<[PaymentLifecycleState, PaymentLifecycleState]> = [
      ['paid', 'failed'],
      ['confirmed', 'paid'],
      ['confirmed', 'failed'],
      ['packed', 'failed'],
      ['expired', 'paid'],
      ['paid', 'refunded'],
      ['confirmed', 'refunded'],
      ['packed', 'refunded'],
      ['shipped', 'refunded'],
      ['delivered', 'refunded'],
      ['amount_mismatch', 'refunded'],
      ['paid_late', 'refunded'],
    ];

    for (const [from, to] of forbiddenPairs) {
      expect(canTransitionPaymentLifecycle(from, to, validAdminAndCodCtx)).toBe(false);
      expect(() => assertPaymentLifecycleTransition(from, to, validAdminAndCodCtx)).toThrow();
    }

    // Code-level guard: created -> paid / confirmed blocked for unpaid UPI orders
    expect(
      canTransitionPaymentLifecycle('created', 'paid', {
        paymentMethod: 'UPI_MERCHANT_QR',
        payablePaise: 349900,
      })
    ).toBe(false);
    expect(
      canTransitionPaymentLifecycle('created', 'confirmed', {
        paymentMethod: 'UPI_MERCHANT_QR',
        payablePaise: 349900,
      })
    ).toBe(false);
    expect(
      canTransitionPaymentLifecycle('created', 'confirmed', {
        paymentMethod: 'COD',
        payablePaise: 349900,
      })
    ).toBe(true);
    expect(
      canTransitionPaymentLifecycle('created', 'paid', {
        paymentMethod: 'UPI_MERCHANT_QR',
        payablePaise: 0,
        isWalletOnly: true,
      })
    ).toBe(true);

    // Code-level guard: amount_mismatch -> paid & paid_late -> paid require admin approval
    expect(canTransitionPaymentLifecycle('amount_mismatch', 'paid', { viaAdminApproval: false })).toBe(false);
    expect(canTransitionPaymentLifecycle('paid_late', 'paid', { viaAdminApproval: false })).toBe(false);
    expect(canTransitionPaymentLifecycle('amount_mismatch', 'paid', { viaAdminApproval: true })).toBe(true);
    expect(canTransitionPaymentLifecycle('paid_late', 'paid', { viaAdminApproval: true })).toBe(true);
  });

  test('2. Graph reachability & dead-end check: all 14 states reachable and only terminal states have out-degree 0', async () => {
    const visited = new Set<PaymentLifecycleState>(['created']);
    const queue: PaymentLifecycleState[] = ['created'];

    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const next of ALLOWED_TRANSITIONS[current]) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }

    for (const state of ALL_PAYMENT_LIFECYCLE_STATES) {
      expect(visited.has(state)).toBe(true);
      const isTerminal = TERMINAL_PAYMENT_STATES.includes(state);
      if (isTerminal) {
        expect(ALLOWED_TRANSITIONS[state]).toEqual([]);
      } else {
        expect(ALLOWED_TRANSITIONS[state].length).toBeGreaterThan(0);
      }
    }
  });

  test('3. Runtime API: webhook credit on expired order moves expired -> paid_late (never paid) and requires admin approval', async ({
    request,
  }) => {
    const createRes = await request.post('/api/orders', {
      data: {
        items: [{ variantId: 'var-1-24', quantity: 1 }],
        customer: {
          name: 'Late State Patron',
          phone: `+9198865${Date.now().toString().slice(-5)}`,
          email: `late_state_${Date.now()}@example.in`,
        },
        shippingAddress: {
          name: 'Late State Patron',
          phone: `+9198865${Date.now().toString().slice(-5)}`,
          addressLine1: '10, Indiranagar 100ft Rd',
          city: 'Bengaluru',
          stateCode: '29',
          stateName: 'Karnataka',
          postalCode: '560038',
        },
        paymentMethod: 'UPI_MERCHANT_QR',
      },
    });
    expect(createRes.status()).toBe(201);
    const orderNum = (await createRes.json()).order.orderNumber;
    const dbOrder = await prisma.order.findUnique({ where: { orderNumber: orderNum } });

    await prisma.inventoryReservation.updateMany({
      where: { orderId: dbOrder.id },
      data: { expiresAt: new Date(Date.now() - 20 * 60 * 1000) },
    });
    await request.post('/api/cron/release-reservations', {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });

    const webhookSecret = process.env.UPI_WEBHOOK_SECRET || ADMIN_SECRET;
    const utr = `4511${Date.now().toString().slice(-8)}`;
    const hookRes = await request.post('/api/webhooks/upi-credit', {
      headers: { 'x-upi-webhook-secret': webhookSecret },
      data: { orderNumber: orderNum, amountPaise: dbOrder.totalPaise, utr },
    });
    expect(hookRes.status()).toBe(200);
    const hookData = await hookRes.json();
    expect(hookData.requiresAdminApproval).toBe(true);
    expect(hookData.paymentState).toBe('paid_late');

    const afterHookDb = await prisma.order.findUnique({ where: { id: dbOrder.id } });
    expect(afterHookDb.paymentState).toBe('paid_late');

    // Now admin approves via verify-payment -> moves paid_late -> paid cleanly
    const authRes = await request.post('/api/admin/auth', { data: { secretKey: ADMIN_SECRET } });
    const adminCookie = (authRes.headers()['set-cookie'] || '').match(/nava_admin_session=([^;]+)/)?.[1] || '';
    const approveRes = await request.post(`/api/admin/orders/${orderNum}/verify-payment`, {
      headers: { Cookie: `nava_admin_session=${adminCookie}` },
      data: { verifiedTransactionId: utr, notes: 'Approved paid_late credit with live stock' },
    });
    expect(approveRes.status()).toBe(200);
    const approveData = await approveRes.json();
    expect(approveData.order.paymentState).toBe('paid');
  });
});
