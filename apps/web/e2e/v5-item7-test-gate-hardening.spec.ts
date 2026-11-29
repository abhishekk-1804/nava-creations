import { test, expect } from '@playwright/test';
import { NextRequest } from 'next/server';
import { validateEnvironment, isIsolatedTestGate } from '../lib/env-validator';
import { GET as getSessionStatus } from '../app/api/admin/session-status/route';

const VALID_SECRET = 'prod-strong-secret-key-at-least-32-chars-long-001';
const VALID_TEST_SECRET = 'test-only-e2e-admin-secret-at-least-32-chars-long-001';

function buildBaseProdEnv(overrides: Record<string, string | undefined> = {}): Record<string, string | undefined> {
  return {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://app:secret@db.internal.example.com:5432/nava_prod',
    ADMIN_AUTH_SECRET: VALID_SECRET,
    SESSION_SIGNING_SECRET: VALID_SECRET,
    UPI_WEBHOOK_SECRET: VALID_SECRET,
    CRON_SECRET: VALID_SECRET,
    NEXT_PUBLIC_SITE_URL: 'https://navacreations.com',
    MERCHANT_UPI_VPA: 'nava@icici',
    MERCHANT_ONBOARDING_APPROVED: 'true',
    ...overrides,
  };
}

test.describe('Item 7 — Test Gate & Startup Validation Hardening', () => {
  test('1. validateEnvironment fails fatally when APP_ENV=test is set in production outside the 3-part isolated test gate', async () => {
    // Non-test DB with APP_ENV=test -> FATAL startup error
    const nonTestDbResult = validateEnvironment(
      buildBaseProdEnv({
        APP_ENV: 'test',
      })
    );
    expect(nonTestDbResult.isValid).toBe(false);
    expect(
      nonTestDbResult.errors.some((e) => e.includes('APP_ENV=test is forbidden in production'))
    ).toBe(true);

    // nava_gateb_test DB without test-only-e2e- secret prefix -> still FATAL error
    const missingPrefixResult = validateEnvironment(
      buildBaseProdEnv({
        APP_ENV: 'test',
        DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/nava_gateb_test',
        ADMIN_AUTH_SECRET: VALID_SECRET,
      })
    );
    expect(missingPrefixResult.isValid).toBe(false);
    expect(
      missingPrefixResult.errors.some((e) => e.includes('APP_ENV=test is forbidden in production'))
    ).toBe(true);

    // Non-loopback host with nava_gateb_test + test-only-e2e- secret -> still FATAL error
    const remoteHostResult = validateEnvironment(
      buildBaseProdEnv({
        APP_ENV: 'test',
        DATABASE_URL: 'postgresql://postgres:postgres@prod-db.example.com:5432/nava_gateb_test',
        ADMIN_AUTH_SECRET: VALID_TEST_SECRET,
      })
    );
    expect(remoteHostResult.isValid).toBe(false);
    expect(isIsolatedTestGate(buildBaseProdEnv({
      APP_ENV: 'test',
      DATABASE_URL: 'postgresql://postgres:postgres@prod-db.example.com:5432/nava_gateb_test',
      ADMIN_AUTH_SECRET: VALID_TEST_SECRET,
    }))).toBe(false);

    // Full 3-part isolated test gate -> valid for test harness boot
    const fullGateEnv = buildBaseProdEnv({
      APP_ENV: 'test',
      DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/nava_gateb_test',
      ADMIN_AUTH_SECRET: VALID_TEST_SECRET,
      MERCHANT_UPI_VPA: 'nava.creations@bharatpe',
    });
    expect(isIsolatedTestGate(fullGateEnv)).toBe(true);
    const fullGateResult = validateEnvironment(fullGateEnv);
    expect(fullGateResult.isValid).toBe(true);
    expect(fullGateResult.errors).toHaveLength(0);
  });

  test('2. /api/admin/session-status refuses untrusted-direct-client bypass outside the 3-part test gate', async () => {
    const envRef = process.env as Record<string, string | undefined>;
    const prevNodeEnv = envRef.NODE_ENV;
    const prevAppEnv = envRef.APP_ENV;
    const prevDbUrl = envRef.DATABASE_URL;
    const prevAdminSecret = envRef.ADMIN_AUTH_SECRET;
    const prevTrustProxy = envRef.TRUST_PROXY;

    try {
      // Simulate production host where APP_ENV=test was mistakenly set without nava_gateb_test DB
      envRef.NODE_ENV = 'production';
      envRef.APP_ENV = 'test';
      envRef.DATABASE_URL = 'postgresql://user:pass@prod-db.internal:5432/nava_prod';
      envRef.ADMIN_AUTH_SECRET = VALID_SECRET;
      envRef.TRUST_PROXY = 'false';

      let hit429 = false;
      for (let i = 0; i < 65; i++) {
        // Direct request with NO x-forwarded-for resolves clientIp = 'untrusted-direct-client'
        const req = new NextRequest('http://127.0.0.1:3000/api/admin/session-status');
        const res = await getSessionStatus(req);
        if (res.status === 429) {
          hit429 = true;
          expect(res.headers.get('cache-control')).toContain('no-store');
          break;
        }
        expect(res.status).toBe(200);
      }
      expect(hit429).toBe(true);
    } finally {
      envRef.NODE_ENV = prevNodeEnv;
      envRef.APP_ENV = prevAppEnv;
      envRef.DATABASE_URL = prevDbUrl;
      envRef.ADMIN_AUTH_SECRET = prevAdminSecret;
      envRef.TRUST_PROXY = prevTrustProxy;
    }
  });

  test('3. Live /api/admin/session-status never exposes PII and enforces rate limits on client IPs', async ({
    request,
  }) => {
    const res = await request.get('/api/admin/session-status');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toContain('no-store');
    expect(await res.json()).toEqual({ isAdmin: false });

    let limited = false;
    for (let i = 0; i < 65; i++) {
      const rlRes = await request.get('/api/admin/session-status', {
        headers: { 'x-forwarded-for': '198.51.100.201' },
      });
      if (rlRes.status() === 429) {
        limited = true;
        expect(rlRes.headers()['retry-after']).toBeTruthy();
        break;
      }
    }
    expect(limited).toBe(true);
  });
});
