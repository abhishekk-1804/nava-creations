import crypto from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
import {
  hashOtpCode,
} from '../../lib/otp-service';
import {
  signRegistrationVerificationToken,
} from '../../lib/customer-auth';
import { normalizeIndianPhone } from '../../lib/format-utils';

export function canonicalizeRegistrationIdentifier(rawIdentifier: string): string {
  const clean = rawIdentifier.trim();
  if (clean.includes('@')) {
    return clean.toLowerCase();
  }
  return normalizeIndianPhone(clean) || clean;
}

export async function prepareTestRegistrationOtp(
  prisma: any,
  rawIdentifier: string,
  code = '654321'
): Promise<string> {
  const canonicalId = canonicalizeRegistrationIdentifier(rawIdentifier);
  const codeHash = hashOtpCode(canonicalId, 'REGISTER_VERIFY', code);

  await prisma.otpVerification.updateMany({
    where: {
      identifier: canonicalId.toLowerCase(),
      purpose: 'REGISTER_VERIFY',
      usedAt: null,
    },
    data: { usedAt: new Date() },
  });

  await prisma.otpVerification.create({
    data: {
      identifier: canonicalId.toLowerCase(),
      purpose: 'REGISTER_VERIFY',
      codeHash,
      attempts: 0,
      maxAttempts: 5,
      expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    },
  });

  return code;
}

export async function prepareSignedEmailVerificationUrl(
  prisma: any,
  email: string,
  redirect = '/account'
): Promise<string> {
  const cleanEmail = email.trim().toLowerCase();
  const latest = await prisma.auditLog.findFirst({
    where: {
      entity: 'PENDING_REGISTRATION',
      entityId: cleanEmail,
      action: 'REGISTER_CHALLENGE',
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!latest) {
    throw new Error(`No pending registration challenge found for ${cleanEmail}`);
  }

  const nonce = crypto.randomBytes(24).toString('hex');
  const linkNonceHash = crypto.createHash('sha256').update(nonce).digest('hex');
  const expiresAtMs = Date.now() + 10 * 60 * 1000;
  const currentValues = (latest.newValues as Record<string, unknown>) || {};

  await prisma.auditLog.update({
    where: { id: latest.id },
    data: {
      newValues: {
        ...currentValues,
        linkNonceHash,
        expiresAtMs,
      },
    },
  });

  const token = signRegistrationVerificationToken({
    canonicalEmail: cleanEmail,
    nonce,
    expiresAtMs,
  });

  return `/api/auth/verify-registration?token=${encodeURIComponent(token)}&redirect=${encodeURIComponent(redirect)}`;
}

export async function registerAndVerifyCustomerApi(
  request: APIRequestContext,
  prisma: any,
  payload: {
    name: string;
    identifier?: string;
    email?: string;
    phone?: string;
    password?: string;
    redirect?: string;
  },
  headers: Record<string, string> = {}
) {
  const regRes = await request.post('/api/auth/register', {
    headers,
    data: payload,
  });
  expect([200, 201]).toContain(regRes.status());
  expect(regRes.headers()['set-cookie']).toBeUndefined();
  const regBody = await regRes.json();
  expect(regBody.success).toBe(true);
  expect(regBody.verificationRequired).toBe(true);
  expect(regBody.user).toBeUndefined();

  const rawPrimary = payload.identifier || payload.email || payload.phone || '';
  const otp = await prepareTestRegistrationOtp(prisma, rawPrimary);

  const verifyRes = await request.post('/api/auth/verify-registration', {
    headers,
    data: {
      identifier: rawPrimary,
      otp,
      redirect: payload.redirect,
    },
  });
  expect(verifyRes.status()).toBe(200);
  const setCookie = verifyRes.headers()['set-cookie'] || '';
  const match = setCookie.match(/nava_customer_session=([^;]+)/);
  const sessionCookie = match?.[1] || '';
  expect(sessionCookie).toBeTruthy();

  const verifyBody = await verifyRes.json();
  expect(verifyBody.success).toBe(true);
  expect(verifyBody.user?.id).toBeTruthy();

  return {
    regRes,
    verifyRes,
    body: verifyBody,
    sessionCookie,
    user: verifyBody.user as {
      id: string;
      name: string | null;
      email: string | null;
      phone: string | null;
      role: string;
    },
  };
}

export async function verifyRegistrationUiStep(
  page: Page,
  prisma: any,
  rawIdentifier: string,
  otpCode = '654321'
) {
  await expect(page.locator('[data-testid="registration-verification-notice"]')).toBeVisible({
    timeout: 10000,
  });
  await prepareTestRegistrationOtp(prisma, rawIdentifier, otpCode);
  await page.locator('[data-testid="reg-verify-otp-input"]').fill(otpCode);
  await page.locator('[data-testid="reg-verify-submit-btn"]').click();
  await expect(page).toHaveURL(/\/account/, { timeout: 15000 });
}
