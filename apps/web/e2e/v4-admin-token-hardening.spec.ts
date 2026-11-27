import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { hashPassword } from '../lib/customer-auth';
import { validateEnvironment } from '../lib/env-validator';

const ADMIN_ROLES = ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR', 'CATALOG_EDITOR'] as const;

function resolveDbUrl(): string {
  const dbUrl = process.env.DATABASE_URL?.trim();
  if (!dbUrl || !dbUrl.includes('nava_gateb_test')) {
    throw new Error('Refusing to run hardening E2E outside isolated nava_gateb_test DATABASE_URL.');
  }
  return dbUrl;
}

async function startIsolatedProdServer(
  port: number,
  prodAdminSecret: string,
  extraEnv?: Record<string, string>
): Promise<{ baseUrl: string; stop: () => Promise<void> }> {
  const webDir = path.resolve(__dirname, '..');
  const nextCliPath = require.resolve('next/dist/bin/next', { paths: [webDir] });
  const logs: string[] = [];

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    NODE_ENV: 'production',
    APP_ENV: '',
    ADMIN_AUTH_SECRET: prodAdminSecret,
    SESSION_SIGNING_SECRET: `prod_session_${crypto.randomBytes(24).toString('hex')}`,
    UPI_WEBHOOK_SECRET: `prod_webhook_${crypto.randomBytes(24).toString('hex')}`,
    CRON_SECRET: `prod_cron_${crypto.randomBytes(24).toString('hex')}`,
    NEXT_PUBLIC_SITE_URL: 'https://navacreations.com',
    DATABASE_URL: resolveDbUrl(),
    ADMIN_BOOTSTRAP_TOKEN: '',
    UPSTASH_REDIS_REST_URL: '',
    UPSTASH_REDIS_REST_TOKEN: '',
    ...extraEnv,
  };

  const child: ChildProcess = spawn(process.execPath, [nextCliPath, 'start', '-p', String(port)], {
    cwd: webDir,
    env: childEnv,
    stdio: 'pipe',
  });

  child.stdout?.on('data', (chunk) => logs.push(String(chunk)));
  child.stderr?.on('data', (chunk) => logs.push(String(chunk)));

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 30000;
  let ready = false;

  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Isolated Next server exited prematurely (${child.exitCode}):\n${logs.join('')}`);
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.status > 0) {
        ready = true;
        break;
      }
    } catch {
      // Wait for socket bind
    }
    await new Promise((r) => setTimeout(r, 300));
  }

  if (!ready) {
    child.kill();
    throw new Error(`Timed out waiting for isolated Next server on port ${port}:\n${logs.join('')}`);
  }

  return {
    baseUrl,
    stop: async () => {
      if (child.exitCode === null) {
        child.kill();
        await Promise.race([
          new Promise<void>((resolve) => child.once('exit', () => resolve())),
          new Promise<void>((resolve) => setTimeout(resolve, 4000)),
        ]);
      }
    },
  };
}

test.describe('NAVA V4 — Admin Token Login Hardening', () => {
  test('1. Unit: validateEnvironment validates ADMIN_BOOTSTRAP_TOKEN length, distinctness, and rejects test-only prefix on prod DB', async () => {
    const baseProdEnv = {
      NODE_ENV: 'production',
      ADMIN_AUTH_SECRET: 'prod_sec_admin_9f8e7d6c5b4a32109f8e7d6c5b4a3210',
      SESSION_SIGNING_SECRET: 'prod_sec_sign_7e6d5c4b3a2910879e8d7c6b5a493827',
      UPI_WEBHOOK_SECRET: 'prod_sec_hook_5c4b3a2910879e8d7c6b5a4938271605',
      CRON_SECRET: 'prod_sec_cron_1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d',
      NEXT_PUBLIC_SITE_URL: 'https://navacreations.com',
      DATABASE_URL: 'postgresql://nava_app:pass@db.example.com:5432/nava_prod',
    };

    const shortBootstrap = validateEnvironment({
      ...baseProdEnv,
      ADMIN_BOOTSTRAP_TOKEN: 'too-short-bootstrap-token',
    });
    expect(shortBootstrap.isValid).toBe(false);
    expect(shortBootstrap.errors.some((e) => e.includes('ADMIN_BOOTSTRAP_TOKEN') && e.includes('32'))).toBe(true);

    const reusedBootstrap = validateEnvironment({
      ...baseProdEnv,
      ADMIN_BOOTSTRAP_TOKEN: baseProdEnv.ADMIN_AUTH_SECRET,
    });
    expect(reusedBootstrap.isValid).toBe(false);
    expect(reusedBootstrap.errors.some((e) => e.includes('ADMIN_BOOTSTRAP_TOKEN') && e.includes('match ADMIN_AUTH_SECRET'))).toBe(true);

    const weakBootstrap = validateEnvironment({
      ...baseProdEnv,
      ADMIN_BOOTSTRAP_TOKEN: 'placeholder_minimum_32_character_cryptographic_secret',
    });
    expect(weakBootstrap.isValid).toBe(false);

    const distinctBootstrap = validateEnvironment({
      ...baseProdEnv,
      ADMIN_BOOTSTRAP_TOKEN: 'prod_sec_bootstrap_11223344556677889900aabbccddeeff',
    });
    expect(distinctBootstrap.isValid).toBe(true);

    const testPrefixOnProdDb = validateEnvironment({
      ...baseProdEnv,
      ADMIN_AUTH_SECRET: 'test-only-e2e-admin-0123456789abcdef0123456789abcdef',
    });
    expect(testPrefixOnProdDb.isValid).toBe(false);
    expect(testPrefixOnProdDb.errors.some((e) => e.includes('test-only-e2e-'))).toBe(true);
  });

  test('2. Prod server: rejects ADMIN_AUTH_SECRET in every field, authenticates email+password with HttpOnly cookie, and rate-limits after 10 failures', async () => {
    const dbUrl = resolveDbUrl();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const prodAdminSecret = `prod_sec_signing_${crypto.randomBytes(24).toString('hex')}`;
    const tempEmail = `hardening-admin-${crypto.randomBytes(4).toString('hex')}@studio.local`;
    const tempPassword = `NavaProd!${crypto.randomBytes(8).toString('hex')}`;

    const passwordHash = await hashPassword(tempPassword);
    const createdAdmin = await prisma.user.create({
      data: {
        email: tempEmail,
        phone: `+9197${crypto.randomInt(10000000, 99999999)}`,
        name: 'Hardening Test Admin',
        role: 'STORE_MANAGER',
        passwordHash,
        isActive: true,
      },
    });

    const server = await startIsolatedProdServer(3011, prodAdminSecret);

    try {
      // (a) Posting ADMIN_AUTH_SECRET in any field returns 401 and sets NO session cookie
      const rejectedPayloads = [
        { token: prodAdminSecret },
        { secretKey: prodAdminSecret },
        { password: prodAdminSecret },
        { account: tempEmail, secretKey: prodAdminSecret },
        { email: tempEmail, password: prodAdminSecret },
      ];

      for (const payload of rejectedPayloads) {
        const res = await fetch(`${server.baseUrl}/api/admin/auth`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        expect(res.status).toBe(401);
        const setCookie = res.headers.get('set-cookie') ?? '';
        expect(setCookie).not.toContain('nava_admin_session=');
      }

      // (b) Signing in via email + password succeeds with HttpOnly session cookie
      const loginRes = await fetch(`${server.baseUrl}/api/admin/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: tempEmail, password: tempPassword }),
      });
      expect(loginRes.status).toBe(200);
      const loginBody = (await loginRes.json()) as { success?: boolean; role?: string };
      expect(loginBody.success).toBe(true);
      expect(loginBody.role).toBe('STORE_MANAGER');

      const rawSetCookie = loginRes.headers.get('set-cookie') ?? '';
      expect(rawSetCookie).toContain('nava_admin_session=');
      expect(rawSetCookie.toLowerCase()).toContain('httponly');

      const sessionCookiePair = rawSetCookie.split(';')[0] ?? '';
      expect(sessionCookiePair).toContain('nava_admin_session=');
      const ordersRes = await fetch(`${server.baseUrl}/api/admin/orders`, {
        headers: { Cookie: sessionCookiePair },
      });
      expect(ordersRes.status).toBe(200);

      // (c) 10+ failed attempts hit 429 rate limiting
      let hitRateLimit = false;
      for (let i = 0; i < 12; i++) {
        const failRes = await fetch(`${server.baseUrl}/api/admin/auth`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: prodAdminSecret }),
        });
        if (failRes.status === 429) {
          hitRateLimit = true;
          const failBody = (await failRes.json()) as { error?: string };
          expect(failBody.error).toContain('Too many failed authentication attempts');
          break;
        }
        expect(failRes.status).toBe(401);
      }
      expect(hitRateLimit).toBe(true);
    } finally {
      await server.stop();
      await prisma.adminSession.deleteMany({ where: { userId: createdAdmin.id } });
      await prisma.user.delete({ where: { id: createdAdmin.id } });
      await prisma.$disconnect();
    }
  });

  test('3. Prod server bootstrap: ADMIN_BOOTSTRAP_TOKEN works ONLY when 0 active admins exist, stops once 1 exists, and records an AuditLog entry', async () => {
    const dbUrl = resolveDbUrl();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const prodAdminSecret = `prod_sec_signing_${crypto.randomBytes(24).toString('hex')}`;
    const bootstrapToken = `prod_sec_bootstrap_${crypto.randomBytes(24).toString('hex')}`;

    const server = await startIsolatedProdServer(3012, prodAdminSecret, {
      ADMIN_BOOTSTRAP_TOKEN: bootstrapToken,
    });

    const previouslyActiveAdmins = await prisma.user.findMany({
      where: {
        role: { in: [...ADMIN_ROLES] },
        isActive: true,
      },
      select: { id: true },
    });
    const prevIds = previouslyActiveAdmins.map((u) => u.id);
    let bootstrapUserId: string | null = null;

    try {
      // While active admins exist in DB, bootstrap token must be rejected
      if (prevIds.length > 0) {
        const deniedRes = await fetch(`${server.baseUrl}/api/admin/auth`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: bootstrapToken }),
        });
        expect(deniedRes.status).toBe(401);
        expect(deniedRes.headers.get('set-cookie') ?? '').not.toContain('nava_admin_session=');
      }

      // Temporarily mark existing admins inactive so activeAdminCount === 0
      if (prevIds.length > 0) {
        await prisma.user.updateMany({
          where: { id: { in: prevIds } },
          data: { isActive: false },
        });
      }

      const bootstrapRes = await fetch(`${server.baseUrl}/api/admin/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: bootstrapToken }),
      });
      expect(bootstrapRes.status).toBe(200);
      const rawSetCookie = bootstrapRes.headers.get('set-cookie') ?? '';
      expect(rawSetCookie).toContain('nava_admin_session=');
      expect(rawSetCookie.toLowerCase()).toContain('httponly');

      // Find newly created bootstrap admin & verify AuditLog entry
      const createdBootstrapAdmin = await prisma.user.findFirst({
        where: {
          email: { startsWith: 'bootstrap-admin-' },
          role: 'SUPER_ADMIN',
          isActive: true,
        },
        orderBy: { createdAt: 'desc' },
      });
      expect(createdBootstrapAdmin).toBeTruthy();
      bootstrapUserId = createdBootstrapAdmin!.id;

      const auditEntry = await prisma.auditLog.findFirst({
        where: {
          action: 'ADMIN_BOOTSTRAP_LOGIN',
          entity: 'ADMIN_AUTH',
          entityId: bootstrapUserId,
        },
      });
      expect(auditEntry).toBeTruthy();

      // Immediately after 1 active admin exists, bootstrap token stops working
      const secondAttemptRes = await fetch(`${server.baseUrl}/api/admin/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: bootstrapToken }),
      });
      expect(secondAttemptRes.status).toBe(401);
    } finally {
      if (prevIds.length > 0) {
        await prisma.user.updateMany({
          where: { id: { in: prevIds } },
          data: { isActive: true },
        });
      }
      if (bootstrapUserId) {
        await prisma.auditLog.deleteMany({
          where: { action: 'ADMIN_BOOTSTRAP_LOGIN', entityId: bootstrapUserId },
        });
        await prisma.adminSession.deleteMany({ where: { userId: bootstrapUserId } });
        await prisma.user.delete({ where: { id: bootstrapUserId } });
      }
      await server.stop();
      await prisma.$disconnect();
    }
  });
});
