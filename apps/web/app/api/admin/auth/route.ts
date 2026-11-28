import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { issueAdminSession, revokeAdminSession } from '@/lib/auth';
import { CONFIG } from '@/lib/config';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';
import { assertProductionSecrets, isLoopbackTestDatabaseUrl } from '@/lib/env-validator';
import { sanitizeRedirectPath } from '@/lib/redirect-utils';

const ADMIN_ROLES = ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR', 'CATALOG_EDITOR'] as const;

function constantTimeSecretEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function isIsolatedE2eTestTokenGateActive(configuredSecret: string): boolean {
  return (
    process.env.APP_ENV === 'test' &&
    configuredSecret.startsWith('test-only-e2e-admin-') &&
    isLoopbackTestDatabaseUrl(process.env.DATABASE_URL)
  );
}

export async function POST(request: NextRequest) {
  try {
    // SECURITY: Ensure production environment secrets are strictly configured before auth operations
    assertProductionSecrets();

    // SECURITY: Production security posture is strictly governed by NODE_ENV.
    // APP_ENV=test can NEVER downgrade production authentication or rate limiting.
    const isProd = process.env.NODE_ENV === 'production';
    const ipResolution = resolveClientIp(request);
    const clientIp = ipResolution.clientIp;
    const isIpTrusted = ipResolution.isTrusted;
    const isLoopback = clientIp === '127.0.0.1' || clientIp === '::1';

    // 1. Layer 1 Check: Client IP Rate Limiting
    // In production, rate limits apply to all trusted client IPs.
    // In dev/test (!isProd), simulated non-loopback IPs are rate limited, while raw local runner
    // loopback (127.0.0.1) is bypassed to allow high-volume automated test suites to run without self-exhaustion.
    const ipKey = isIpTrusted && (!isLoopback || isProd)
      ? `ip:${clientIp}`
      : !isIpTrusted && isProd
        ? `untrusted:${crypto.createHash('sha256').update(clientIp).digest('hex').slice(0, 12)}`
        : null;

    let ipRateCheck = null;
    if (ipKey) {
      ipRateCheck = await authRateLimiter.checkDistributed(ipKey, 10, 900);
      if (!ipRateCheck.allowed) {
        return NextResponse.json(
          {
            error: `Too many failed authentication attempts. Please retry in ${ipRateCheck.resetInSeconds} seconds.`,
          },
          {
            status: 429,
            headers: {
              'Retry-After': String(ipRateCheck.resetInSeconds),
              'X-RateLimit-Limit': '10',
              'X-RateLimit-Remaining': '0',
              'X-RateLimit-Backend': ipRateCheck.backend,
              ...(ipRateCheck.degraded ? { 'X-RateLimit-Degraded': 'true' } : {}),
              ...(!isIpTrusted ? { 'X-RateLimit-Untrusted-Proxy': 'true' } : {}),
            },
          }
        );
      }
    }

    // 2. Parse request body to extract credentials
    const body = await request.json().catch(() => ({}));
    const secretInput = (body.token || body.secretKey || body.password || '').trim();

    // 3. Optional Account Rate Limiting ONLY when an explicit non-empty account is provided
    // CRITICAL SECURITY FIX (BLK-02): NEVER fallback to a hardcoded shared 'admin' bucket.
    // In NAVA's studio secret authentication model, the web UI submits only the secret token.
    // Lacking an account identifier must NEVER lock out all studio managers globally.
    const explicitAccount = (body.account || body.username || body.email || '').trim().toLowerCase();
    let accountKey: string | null = null;
    let accountRateCheck = null;

    if (explicitAccount) {
      const accountHash = crypto.createHash('sha256').update(explicitAccount).digest('hex').slice(0, 16);
      accountKey = `acc:${accountHash}`;
      accountRateCheck = await authRateLimiter.checkDistributed(accountKey, 10, 900);
      if (!accountRateCheck.allowed) {
        return NextResponse.json(
          {
            error: `Too many failed authentication attempts. Please retry in ${accountRateCheck.resetInSeconds} seconds.`,
          },
          {
            status: 429,
            headers: {
              'Retry-After': String(accountRateCheck.resetInSeconds),
              'X-RateLimit-Limit': '10',
              'X-RateLimit-Remaining': '0',
              'X-RateLimit-Backend': accountRateCheck.backend,
              ...(accountRateCheck.degraded ? { 'X-RateLimit-Degraded': 'true' } : {}),
            },
          }
        );
      }
    }

    // Calculate effective remaining attempts for informational headers
    const effectiveRemaining = accountRateCheck && ipRateCheck
      ? Math.min(ipRateCheck.remaining, accountRateCheck.remaining)
      : accountRateCheck?.remaining ?? ipRateCheck?.remaining ?? 10;
    const rateLimitBackend = accountRateCheck?.backend || ipRateCheck?.backend || 'memory';

    if (!secretInput) {
      if (ipKey) {
        await authRateLimiter.recordFailure(ipKey, 900);
      }
      if (accountKey) {
        await authRateLimiter.recordFailure(accountKey, 900);
      }
      return NextResponse.json(
        { error: 'Administrative secret key or credentials required' },
        {
          status: 400,
          headers: {
            'X-RateLimit-Limit': '10',
            'X-RateLimit-Remaining': String(Math.max(0, effectiveRemaining - 1)),
            'X-RateLimit-Backend': rateLimitBackend,
          },
        }
      );
    }

    const configuredSecret = process.env.ADMIN_AUTH_SECRET;
    if (!configuredSecret || configuredSecret.trim().length < 16) {
      return NextResponse.json(
        { error: 'Server misconfiguration: ADMIN_AUTH_SECRET not securely configured' },
        { status: 500 }
      );
    }

    let isValid = false;
    let isBootstrapLogin = false;
    let usedPasswordLogin = false;
    let totpVerifiedOnLogin = false;
    let authenticatedAdminUser: { id: string; role: string; mustChangePassword: boolean } | null = null;

    // Production guard: if any active admin has 2FA enabled, ADMIN_TOTP_ENCRYPTION_KEY must be valid
    if (isProd && process.env.APP_ENV !== 'test') {
      const { prisma } = await import('@nava/db');
      const totpCount = await prisma.user.count({
        where: { role: { in: [...ADMIN_ROLES] }, isActive: true, totpEnabled: true },
      });
      if (totpCount > 0) {
        const { resolveTotpEncryptionKey } = await import('@/lib/totp-service');
        resolveTotpEncryptionKey();
      }
    }

    // Primary production credential flow: Email + Password against active admin User record.
    // Never fall back to ADMIN_AUTH_SECRET when email/account credentials are supplied or rejected.
    if (explicitAccount && secretInput) {
      const { prisma } = await import('@nava/db');
      const user = await prisma.user.findFirst({
        where: {
          email: explicitAccount,
          role: { in: [...ADMIN_ROLES] },
          isActive: true,
        },
      });

      if (user && user.passwordHash) {
        const { verifyPassword } = await import('@/lib/customer-auth');
        const isPasswordValid = await verifyPassword(secretInput, user.passwordHash);
        if (isPasswordValid) {
          usedPasswordLogin = true;
          if (user.totpEnabled && user.totpSecretEncrypted) {
            const totpCode = typeof body.totpCode === 'string' ? body.totpCode.trim() : '';
            const recoveryCode = typeof body.recoveryCode === 'string' ? body.recoveryCode.trim() : '';
            if (!totpCode && !recoveryCode) {
              return NextResponse.json({
                requires2fa: true,
                pending2fa: true,
                message: 'Enter your 6-digit authenticator code or a recovery code.',
              });
            }

            const totpRateKey = `totp:${user.id}`;
            const totpCheck = await authRateLimiter.checkDistributed(totpRateKey, 5, 300);
            if (!totpCheck.allowed) {
              return NextResponse.json(
                { error: `Too many 2FA attempts. Retry in ${totpCheck.resetInSeconds} seconds.` },
                { status: 429 }
              );
            }

            const { verifyTotpCode, verifyAndConsumeRecoveryCode } = await import('@/lib/totp-service');
            const ok2fa = totpCode
              ? verifyTotpCode(user.totpSecretEncrypted, user.email || user.id, totpCode)
              : await verifyAndConsumeRecoveryCode(user.id, recoveryCode);
            if (!ok2fa) {
              await authRateLimiter.recordFailure(totpRateKey, 300);
              return NextResponse.json({ error: 'Invalid authenticator or recovery code.' }, { status: 401 });
            }
            await authRateLimiter.reset(totpRateKey);
            totpVerifiedOnLogin = true;
          }

          isValid = true;
          authenticatedAdminUser = {
            id: user.id,
            role: user.role,
            mustChangePassword: Boolean(user.mustChangePassword),
          };
        }
      }
    }

    const tokenInputOnly = typeof body.token === 'string' || typeof body.secretKey === 'string';
    const configuredClean = configuredSecret.trim();

    // Optional one-time bootstrap token: distinct from signing secret, >= 32 chars,
    // allowed ONLY when zero active admin users exist in the database.
    const rawBootstrapToken = process.env.ADMIN_BOOTSTRAP_TOKEN?.trim();
    if (!isValid && !explicitAccount && tokenInputOnly && rawBootstrapToken) {
      const bootstrapConfigOk =
        rawBootstrapToken.length >= 32 &&
        !constantTimeSecretEqual(rawBootstrapToken, configuredClean);

      if (bootstrapConfigOk) {
        const { prisma } = await import('@nava/db');
        const activeAdminCount = await prisma.user.count({
          where: {
            role: { in: [...ADMIN_ROLES] },
            isActive: true,
          },
        });

        if (activeAdminCount === 0 && constantTimeSecretEqual(secretInput, rawBootstrapToken)) {
          isValid = true;
          isBootstrapLogin = true;
        }
      }
    }

    // Strictly isolated E2E test-token gate: production NEVER accepts ADMIN_AUTH_SECRET as a credential.
    // Allows E2E rate-limit/auth fixtures sending { token } or { account, secretKey } in test isolation only.
    if (
      !isValid &&
      !body.email &&
      !body.password &&
      tokenInputOnly &&
      isIsolatedE2eTestTokenGateActive(configuredClean)
    ) {
      isValid = constantTimeSecretEqual(secretInput, configuredClean);
    }

    if (!isValid) {
      if (ipKey) {
        await authRateLimiter.recordFailure(ipKey, 900);
      }
      if (accountKey) {
        await authRateLimiter.recordFailure(accountKey, 900);
      }
      return NextResponse.json(
        { error: 'Invalid administrative credentials. Access denied.' },
        {
          status: 401,
          headers: {
            'X-RateLimit-Limit': '10',
            'X-RateLimit-Remaining': String(Math.max(0, effectiveRemaining - 1)),
            'X-RateLimit-Backend': rateLimitBackend,
          },
        }
      );
    }

    // Reset rate limiter counters on successful authentication
    if (ipKey) {
      await authRateLimiter.reset(ipKey);
    }
    if (accountKey) {
      await authRateLimiter.reset(accountKey);
    }

    // Issue cryptographically signed & persisted session
    const userAgent = request.headers.get('user-agent');
    const ipAddress = clientIp;

    let maxHours = 12;
    try {
      const { SettingsService } = await import('@/lib/settings-service');
      const s = await SettingsService.getSettings();
      if (s.adminSessionMaxHours >= 1 && s.adminSessionMaxHours <= 72) {
        maxHours = s.adminSessionMaxHours;
      }
    } catch {
      // Fallback to 12h
    }

    const session = await issueAdminSession({
      userAgent,
      ipAddress,
      userId: authenticatedAdminUser?.id,
      allowBootstrap: isBootstrapLogin,
      reauthNow: usedPasswordLogin,
      totpVerified: totpVerifiedOnLogin,
      maxHours,
    });

    if (authenticatedAdminUser?.id) {
      try {
        const { prisma } = await import('@nava/db');
        const { OwnerAlertsService } = await import('@/lib/owner-alerts-service');
        const matchingDeviceCount = await prisma.adminSession.count({
          where: {
            userId: authenticatedAdminUser.id,
            ipAddress: ipAddress || null,
            userAgent: userAgent || null,
          },
        });
        if (matchingDeviceCount <= 1) {
          await OwnerAlertsService.sendOwnerAlert({
            event: 'NEW_DEVICE_LOGIN',
            subject: 'NAVA Studio Alert: New Admin Device Sign-In',
            message: `Admin account ${explicitAccount || authenticatedAdminUser.id} signed in from a new device/browser (${ipAddress || 'unknown IP'}).`,
            actorUserId: authenticatedAdminUser.id,
            linkUrl: '/admin/security',
            metadata: { ipAddress: ipAddress || 'unknown', userAgent: userAgent || 'unknown' },
          });
        }
      } catch {
        // Non-fatal alert check
      }
    }

    if (isBootstrapLogin) {
      const { prisma } = await import('@nava/db');
      await prisma.auditLog.create({
        data: {
          userId: session.userId ?? null,
          action: 'ADMIN_BOOTSTRAP_LOGIN',
          entity: 'ADMIN_AUTH',
          entityId: session.userId ?? 'bootstrap',
          newValues: {
            role: session.role,
            ipAddress: ipAddress ?? 'unknown',
            occurredAt: new Date().toISOString(),
          },
        },
      });
    }

    const rawNext =
      (typeof body.next === 'string' ? body.next : null) ??
      (typeof body.redirect === 'string' ? body.redirect : null) ??
      request.nextUrl.searchParams.get('next') ??
      request.nextUrl.searchParams.get('redirect');
    const redirectTo = sanitizeRedirectPath(rawNext, '/admin');

    const response = NextResponse.json({
      success: true,
      message: 'Administrative session established',
      role: session.role,
      mustChangePassword: Boolean(authenticatedAdminUser?.mustChangePassword),
      expiresAt: session.expiresAt.toISOString(),
      redirectTo,
    });

    response.cookies.set({
      name: CONFIG.auth.sessionCookieName,
      value: session.sessionToken,
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: CONFIG.auth.sessionDurationSeconds,
    });

    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    await revokeAdminSession(request);
    const response = NextResponse.json({
      success: true,
      message: 'Administrative session revoked successfully',
    });

    response.cookies.set({
      name: CONFIG.auth.sessionCookieName,
      value: '',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
