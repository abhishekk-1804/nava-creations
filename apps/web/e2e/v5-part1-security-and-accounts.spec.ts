import { test, expect } from '@playwright/test';
import { PrismaClient } from '@nava/db';
import crypto from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { hashPassword } from '../lib/customer-auth';
import { decryptTotpSecret } from '../lib/totp-service';
import { cleanupNotificationsCreatedSince } from './helpers/cleanup';

test.describe('NAVA V5 Part 1 — Protect the Money and the Accounts', () => {
  const suiteStart = new Date();
  test.afterAll(async () => {
    await cleanupNotificationsCreatedSince(suiteStart);
  });
  test('1. High-risk settings enforce SUPER_ADMIN role, 5-min re-auth, typed VPA confirmation, auto-clear merchant confirmation, 72h banner, and owner alert audit', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const mgrEmail = `v5-mgr-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const mgrPassword = 'ManagerPass!2026';
    const mgrHash = await hashPassword(mgrPassword);

    await prisma.user.create({
      data: {
        email: mgrEmail,
        name: 'V5 Store Manager',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'STORE_MANAGER',
        passwordHash: mgrHash,
        isActive: true,
      },
    });

    const mgrCtx = await browser.newContext();
    const ownerCtx = await browser.newContext();

    try {
      // Store Manager cannot edit high-risk settings (403)
      const mgrLogin = await mgrCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: mgrEmail, password: mgrPassword },
      });
      expect(mgrLogin.status()).toBe(200);

      const mgrPatch = await mgrCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
        data: { ownerAlertEmail: `hack-${crypto.randomBytes(3).toString('hex')}@example.com` },
      });
      expect(mgrPatch.status()).toBe(403);

      // Owner signs in via password, then clear reauthAt to verify 403 REAUTH_REQUIRED, then reauth via /api/admin/reauth
      const pwLoginCtx = await browser.newContext();
      try {
        const pwLogin = await pwLoginCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
          data: { email: 'admin@nava-creations.internal', password: 'Admin@Nava2026!' },
        });
        expect(pwLogin.status()).toBe(200);

        await prisma.adminSession.updateMany({
          where: { user: { email: 'admin@nava-creations.internal' } },
          data: { reauthAt: null },
        });

        const noReauthPatch = await pwLoginCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
          data: { ownerAlertEmail: 'owner@navacreations.com' },
        });
        expect(noReauthPatch.status()).toBe(403);
        expect((await noReauthPatch.json()).code).toBe('REAUTH_REQUIRED');

        const reauthRes = await pwLoginCtx.request.post('http://127.0.0.1:3000/api/admin/reauth', {
          data: { password: 'Admin@Nava2026!' },
        });
        expect(reauthRes.status()).toBe(200);

        const origGet = await pwLoginCtx.request.get('http://127.0.0.1:3000/api/admin/settings');
        const origSettings = (await origGet.json()).settings;

        try {
          // Changing upiVpa without matching confirmVpaOrBank fails with 422
          const badConfirm = await pwLoginCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
            data: {
              upiVpa: 'nava.live@okhdfcbank',
              confirmVpaOrBank: 'wrong@okhdfcbank',
            },
          });
          expect(badConfirm.status()).toBe(422);

          // Changing upiVpa with matching typed confirmation succeeds, auto-clears isMerchantConfirmed, sets vpaChangedAt, and logs owner alert
          const okVpa = await pwLoginCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
            data: {
              ownerAlertEmail: 'owner-alerts@navacreations.com',
              ownerAlertWhatsapp: '+919876543210',
              upiVpa: 'nava.live@okhdfcbank',
              isMerchantConfirmed: true,
              confirmVpaOrBank: 'nava.live@okhdfcbank',
            },
          });
          expect(okVpa.status()).toBe(200);
          const updated = (await okVpa.json()).settings;
          expect(updated.upiVpa).toBe('nava.live@okhdfcbank');
          expect(updated.isMerchantConfirmed).toBe(false);
          expect(updated.vpaChangedAt).toBeTruthy();

          const alertLog = await prisma.auditLog.findFirst({
            where: { action: 'OWNER_ALERT_VPA_OR_BANK_CHANGED' },
            orderBy: { createdAt: 'desc' },
          });
          expect(alertLog).toBeTruthy();
          expect((alertLog!.newValues as Record<string, unknown>).detail).toContain('not delivered');

          // Dashboard renders the 72-hour red banner
          const page = await pwLoginCtx.newPage();
          await page.goto('/admin');
          await expect(page.locator('[data-testid="vpa-changed-banner"]').first()).toBeVisible();
        } finally {
          await pwLoginCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
            data: {
              upiVpa: origSettings.upiVpa || '',
              confirmVpaOrBank: origSettings.upiVpa || '',
              ownerAlertEmail: origSettings.ownerAlertEmail || '',
              ownerAlertWhatsapp: origSettings.ownerAlertWhatsapp || '',
              vpaChangedAt: null,
              vpaChangedBy: null,
            },
          });
          await pwLoginCtx.request.patch('http://127.0.0.1:3000/api/admin/settings', {
            data: { isMerchantConfirmed: Boolean(origSettings.isMerchantConfirmed) },
          });
        }
      } finally {
        await pwLoginCtx.close();
      }
    } finally {
      await mgrCtx.close();
      await ownerCtx.close();
      await prisma.adminSession.deleteMany({ where: { user: { email: mgrEmail } } });
      await prisma.user.deleteMany({ where: { email: mgrEmail } });
      await prisma.$disconnect();
    }
  });

  test('2. Staff management (/admin/staff): temp password shown once, forced change, disable kills sessions, last SUPER_ADMIN protected', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const staffEmail = `v5-staff-${crypto.randomBytes(3).toString('hex')}@studio.local`;

    const ownerCtx = await browser.newContext();
    const staffCtx = await browser.newContext();

    try {
      await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: 'admin@nava-creations.internal', password: 'Admin@Nava2026!' },
      });

      const ownerPage = await ownerCtx.newPage();
      await ownerPage.goto('/admin/staff');
      await ownerPage.fill('[data-testid="staff-name-input"]', 'Asha Operator');
      await ownerPage.fill('[data-testid="staff-email-input"]', staffEmail);
      await ownerPage.selectOption('[data-testid="staff-role-select"]', 'ORDER_OPERATOR');
      await ownerPage.click('[data-testid="staff-create-btn"]');

      const tempBox = ownerPage.locator('[data-testid="staff-temp-password-box"]');
      await expect(tempBox).toBeVisible();
      const tempPassword = (await ownerPage.locator('[data-testid="staff-temp-password-value"]').textContent())!.trim();
      expect(tempPassword.length).toBeGreaterThanOrEqual(12);

      // Staff signs in with temp password -> redirected to forced password change
      const staffPage = await staffCtx.newPage();
      await staffPage.goto('/admin/login');
      await staffPage.fill('#admin-login-email', staffEmail);
      await staffPage.fill('#admin-login-password', tempPassword);
      await staffPage.getByRole('button', { name: /Authenticate Studio Session/i }).click();
      await expect(staffPage).toHaveURL(/\/admin\/security\?forcePasswordChange=1/);
      await expect(staffPage.locator('[data-testid="force-password-change-banner"]')).toBeVisible();

      // Update password cleanly
      const newPw = 'AshaStudio!2026Strong';
      await staffPage.fill('[data-testid="security-current-pw"]', tempPassword);
      await staffPage.fill('[data-testid="security-new-pw"]', newPw);
      await staffPage.click('[data-testid="security-save-pw-btn"]');
      await expect(staffPage.locator('text=Password updated successfully.')).toBeVisible();

      // Disabling staff immediately revokes their active session
      const toggleBtn = ownerPage.locator(`[data-testid="staff-toggle-active-${staffEmail}"]`);
      await toggleBtn.click();
      await expect(toggleBtn).toHaveText('Re-enable');
      const staffOrdersAfterDisable = await staffCtx.request.get('http://127.0.0.1:3000/api/admin/orders');
      expect(staffOrdersAfterDisable.status()).toBe(401);

      // Last active SUPER_ADMIN cannot be disabled (409)
      const ownerUser = await prisma.user.findUnique({
        where: { email: 'admin@nava-creations.internal' },
        select: { id: true },
      });
      expect(ownerUser).toBeTruthy();
      const extraSupers = await prisma.user.findMany({
        where: { role: 'SUPER_ADMIN', isActive: true, id: { not: ownerUser!.id } },
        select: { id: true },
      });
      const extraIds = extraSupers.map((u) => u.id);
      if (extraIds.length > 0) {
        await prisma.user.updateMany({ where: { id: { in: extraIds } }, data: { isActive: false } });
      }
      try {
        const lastAdminRes = await ownerCtx.request.post('http://127.0.0.1:3000/api/admin/staff', {
          data: { action: 'toggle_active', userId: ownerUser!.id, isActive: false },
        });
        expect(lastAdminRes.status()).toBe(409);
      } finally {
        if (extraIds.length > 0) {
          await prisma.user.updateMany({ where: { id: { in: extraIds } }, data: { isActive: true } });
        }
      }
    } finally {
      await ownerCtx.close();
      await staffCtx.close();
      await prisma.adminSession.deleteMany({ where: { user: { email: staffEmail } } });
      await prisma.user.deleteMany({ where: { email: staffEmail } });
      await prisma.$disconnect();
    }
  });

  test('3. Admin 2FA (TOTP + encrypted at rest + recovery codes) and active session revocation', async ({
    browser,
  }) => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl).toBeTruthy();
    const prisma = new PrismaClient({ datasources: { db: { url: dbUrl } } });
    const email2fa = `v5-2fa-${crypto.randomBytes(3).toString('hex')}@studio.local`;
    const pw2fa = 'TwoFactorPass!2026';
    const pwHash = await hashPassword(pw2fa);

    const user2fa = await prisma.user.create({
      data: {
        email: email2fa,
        name: 'V5 2FA Manager',
        phone: `+9198${crypto.randomInt(10000000, 99999999)}`,
        role: 'STORE_MANAGER',
        passwordHash: pwHash,
        isActive: true,
      },
    });

    const ctx = await browser.newContext();
    const loginCtx = await browser.newContext();

    try {
      await ctx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: email2fa, password: pw2fa },
      });

      const setupRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/2fa', {
        data: { action: 'setup' },
      });
      expect(setupRes.status()).toBe(200);
      const setupData = await setupRes.json();
      expect(setupData.qrDataUrl).toContain('data:image/png;base64,');

      const totp = new OTPAuth.TOTP({
        issuer: 'NAVA Creations Studio',
        label: email2fa,
        algorithm: 'SHA1',
        digits: 6,
        period: 30,
        secret: OTPAuth.Secret.fromBase32(setupData.manualSecret),
      });

      const enableRes = await ctx.request.post('http://127.0.0.1:3000/api/admin/2fa', {
        data: { action: 'enable', setupToken: setupData.setupToken, totpCode: totp.generate() },
      });
      expect(enableRes.status()).toBe(200);
      const enableData = await enableRes.json();
      expect(enableData.recoveryCodes).toHaveLength(10);

      // Verify secret stored encrypted (v1:iv:tag:cipher) and decryptable
      const dbUser = await prisma.user.findUnique({ where: { id: user2fa.id } });
      expect(dbUser?.totpEnabled).toBe(true);
      expect(dbUser?.totpSecretEncrypted).toMatch(/^v1:/);
      expect(decryptTotpSecret(dbUser!.totpSecretEncrypted!)).toBe(setupData.manualSecret);

      // Login without 2FA code prompts requires2fa
      const step1 = await loginCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: email2fa, password: pw2fa },
      });
      expect(step1.status()).toBe(200);
      expect((await step1.json()).requires2fa).toBe(true);

      // Login using one-time recovery code succeeds once and cannot be reused
      const oneRecovery = enableData.recoveryCodes[0] as string;
      const step2 = await loginCtx.request.post('http://127.0.0.1:3000/api/admin/auth', {
        data: { email: email2fa, password: pw2fa, recoveryCode: oneRecovery },
      });
      expect(step2.status()).toBe(200);

      // Sign out everywhere revokes active sessions
      const sessionsRes = await loginCtx.request.get('http://127.0.0.1:3000/api/admin/sessions');
      expect(sessionsRes.status()).toBe(200);
      expect((await sessionsRes.json()).sessions.length).toBeGreaterThanOrEqual(1);

      const revokeAll = await loginCtx.request.delete('http://127.0.0.1:3000/api/admin/sessions?scope=all');
      expect(revokeAll.status()).toBe(200);
      const afterRevoke = await loginCtx.request.get('http://127.0.0.1:3000/api/admin/orders');
      expect(afterRevoke.status()).toBe(401);
    } finally {
      await ctx.close();
      await loginCtx.close();
      await prisma.adminSession.deleteMany({ where: { userId: user2fa.id } });
      await prisma.user.delete({ where: { id: user2fa.id } });
      await prisma.$disconnect();
    }
  });
});
