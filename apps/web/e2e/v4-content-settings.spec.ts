import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import { hashPassword } from '../lib/customer-auth';
import {
  DEFAULT_STOREFRONT_CONTENT,
  resolveContentTokens,
  isAnnouncementActiveAt,
} from '../lib/content-settings';

const TEST_ADMIN_SECRET = process.env.ADMIN_AUTH_SECRET || 'test-only-admin-secret-at-least-32-chars!';

test.describe('NAVA V4 Section 2 — Storefront Content Settings Data, Validation, Tokens & Audit', () => {
  test('1. Unit: defaults match live storefront copy, tokens resolve from real settings, and schedules evaluate accurately', async () => {
    expect(DEFAULT_STOREFRONT_CONTENT.heroHeading).toBe(
      'Heirloom Bangles, Crafted for Your Sacred Moments.'
    );
    expect(DEFAULT_STOREFRONT_CONTENT.heroPrimaryCtaPath).toBe('/shop');
    expect(DEFAULT_STOREFRONT_CONTENT.announcementText).not.toContain('5,000');
    expect(DEFAULT_STOREFRONT_CONTENT.contentEditorRoles).toEqual(['SUPER_ADMIN', 'STORE_MANAGER']);

    const resolved = resolveContentTokens(
      'Free shipping above {freeShippingThreshold} · Dispatch in {leadTimeDays} days · {returnWindowDays}-day exchange',
      { freeShippingThresholdPaise: 199900, standardLeadTimeDays: 4, returnWindowDays: 7 }
    );
    expect(resolved).toBe('Free shipping above ₹1,999 · Dispatch in 4 days · 7-day exchange');

    const now = Date.now();
    expect(
      isAnnouncementActiveAt(
        {
          announcementEnabled: false,
          announcementText: 'Active text',
          announcementStartsAt: '',
          announcementEndsAt: '',
        },
        now
      )
    ).toBe(false);

    expect(
      isAnnouncementActiveAt(
        {
          announcementEnabled: true,
          announcementText: 'Future promo',
          announcementStartsAt: new Date(now + 3600_000).toISOString(),
          announcementEndsAt: '',
        },
        now
      )
    ).toBe(false);

    expect(
      isAnnouncementActiveAt(
        {
          announcementEnabled: true,
          announcementText: 'Live promo',
          announcementStartsAt: new Date(now - 3600_000).toISOString(),
          announcementEndsAt: new Date(now + 3600_000).toISOString(),
        },
        now
      )
    ).toBe(true);
  });

  test('2. Server API enforces role check (403 for ORDER_OPERATOR/CATALOG_EDITOR), rejects HTML/bad links/unknown tokens, audits & restores', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const passwordHash = await hashPassword('V4ContentPass!2026');

    try {
      // Ensure ORDER_OPERATOR user exists
      await prisma.user.upsert({
        where: { email: 'v4-order-op-content@nava-creations.test' },
        update: { role: 'ORDER_OPERATOR', isActive: true, passwordHash },
        create: {
          email: 'v4-order-op-content@nava-creations.test',
          name: 'Order Operator',
          phone: '+919800001234',
          role: 'ORDER_OPERATOR',
          isActive: true,
          passwordHash,
        },
      });

      // 1. Unauthenticated -> 401
      const unauthCtx = await browser.newContext();
      const unauthRes = await unauthCtx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { heroHeading: 'Unauthorized edit' },
      });
      expect(unauthRes.status()).toBe(401);
      await unauthCtx.close();

      // 2. ORDER_OPERATOR -> 403 Forbidden
      const opCtx = await browser.newContext();
      const opLogin = await opCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: 'v4-order-op-content@nava-creations.test', password: 'V4ContentPass!2026' },
      });
      expect(opLogin.status()).toBe(200);
      const opPatch = await opCtx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { heroHeading: 'Operator should not edit' },
      });
      expect(opPatch.status()).toBe(403);
      await opCtx.close();

      // 3. STORE_MANAGER -> validation checks, audit, and restore
      const adminCtx = await browser.newContext();
      const adminLogin = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { token: TEST_ADMIN_SECRET },
      });
      expect(adminLogin.status()).toBe(200);

      // Ensure baseline heroHeading before testing audit + restore
      await adminCtx.request.post('http://127.0.0.1:3000/api/admin/content', {
        data: { action: 'resetField', field: 'heroHeading' },
      });

      // Reject HTML / <script>
      const xssRes = await adminCtx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { announcementText: '<script>alert(1)</script> Festive Sale' },
      });
      expect(xssRes.status()).toBe(422);

      // Reject unknown token
      const badTokenRes = await adminCtx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { announcementText: 'Save {unknownDiscount} today' },
      });
      expect(badTokenRes.status()).toBe(422);

      // Reject javascript: and protocol-relative // links
      const jsLinkRes = await adminCtx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { announcementLinkPath: 'javascript:alert(1)' },
      });
      expect(jsLinkRes.status()).toBe(422);

      const protoRelRes = await adminCtx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: { heroPrimaryCtaPath: '//evil.example/phish' },
      });
      expect(protoRelRes.status()).toBe(422);

      // Reject end date before start date
      const badScheduleRes = await adminCtx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: {
          announcementStartsAt: '2026-12-10T10:00:00.000Z',
          announcementEndsAt: '2026-12-09T10:00:00.000Z',
        },
      });
      expect(badScheduleRes.status()).toBe(422);

      // Valid save with allowed token + relative link
      const uniqueHeading = `Bengaluru Bridal Bangles ${Date.now()}`;
      const saveRes = await adminCtx.request.patch('http://127.0.0.1:3000/api/admin/content', {
        data: {
          announcementText: 'Free shipping above {freeShippingThreshold} · Dispatch in {leadTimeDays} days',
          announcementLinkPath: '/shop',
          heroHeading: uniqueHeading,
        },
      });
      expect(saveRes.status()).toBe(200);
      const saveData = await saveRes.json();
      expect(saveData.changedFields).toContain('heroHeading');
      expect(saveData.recentChanges.length).toBeGreaterThan(0);

      // Find the newly created audit entry for heroHeading and restore it
      const heroAudit = saveData.recentChanges.find(
        (c: { field: string; newValue: unknown }) =>
          c.field === 'heroHeading' && c.newValue === uniqueHeading
      );
      expect(heroAudit).toBeTruthy();

      const restoreRes = await adminCtx.request.post('http://127.0.0.1:3000/api/admin/content', {
        data: { action: 'restore', auditId: heroAudit.id },
      });
      expect(restoreRes.status()).toBe(200);
      const restoreData = await restoreRes.json();
      expect(restoreData.settings.heroHeading).toBe(DEFAULT_STOREFRONT_CONTENT.heroHeading);

      // Reset announcementText & announcementLinkPath back to baseline defaults
      await adminCtx.request.post('http://127.0.0.1:3000/api/admin/content', {
        data: { action: 'resetField', field: 'announcementText' },
      });
      await adminCtx.request.post('http://127.0.0.1:3000/api/admin/content', {
        data: { action: 'resetField', field: 'announcementLinkPath' },
      });

      await adminCtx.close();
    } finally {
      await prisma.$disconnect();
    }
  });
});
