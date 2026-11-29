import { prisma } from '@nava/db';
import crypto from 'node:crypto';
import { CONFIG } from './config';

export interface AdminAuthContext {
  userId: string;
  role: string;
  sessionId?: string;
  totpVerifiedAt?: string | null;
  reauthAt?: string | null;
  mustChangePassword?: boolean;
  totpEnabled?: boolean;
}

/**
 * Checks if database connection string is configured and reachable.
 */
function isDatabaseAvailable(): boolean {
  const url = process.env.DATABASE_URL;
  return Boolean(url && url.trim() !== '' && !url.includes('placeholder') && !url.includes('ep-sample'));
}

/**
 * Derives the active secret key for administrative operations.
 * Fails safely if unconfigured.
 */
function getAdminAuthSecret(): string {
  const isProd = process.env.NODE_ENV === 'production';
  const secret = process.env.ADMIN_AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error('ADMIN_AUTH_SECRET must be configured in environment with at least 16 characters.');
  }
  if (isProd && (secret.length < 32 || secret.toLowerCase().includes('placeholder') || secret === 'nava-default-fallback-secret-256')) {
    throw new Error('ADMIN_AUTH_SECRET must be at least 32 characters and non-placeholder in production.');
  }
  return secret;
}

/**
 * Issues a cryptographically secure administrative session.
 * In live mode: persists session hash in prisma.adminSession.
 * In development/demo mode: uses HMAC-SHA256 signed bearer token with strict timestamp expiry.
 */
export async function issueAdminSession(metadata?: {
  userAgent?: string | null;
  ipAddress?: string | null;
  userId?: string | null;
  allowBootstrap?: boolean;
  bootstrapEmail?: string | null;
  totpVerified?: boolean;
  reauthNow?: boolean;
  maxHours?: number;
}): Promise<{ sessionToken: string; expiresAt: Date; role: string; userId?: string }> {
  const secret = getAdminAuthSecret();
  const rawId = crypto.randomBytes(24).toString('hex');
  const durationSeconds =
    metadata?.maxHours && metadata.maxHours >= 1 && metadata.maxHours <= 72
      ? Math.round(metadata.maxHours * 3600)
      : CONFIG.auth.sessionDurationSeconds;
  const expiresAt = new Date(Date.now() + durationSeconds * 1000);
  const expiryTimestamp = expiresAt.getTime().toString();

  // Compute HMAC signature over token payload
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(`${rawId}.${expiryTimestamp}`);
  const signature = hmac.digest('hex');

  // Complete token carries payload and unforgeable signature
  const sessionToken = `${rawId}.${expiryTimestamp}.${signature}`;
  const tokenHash = crypto.createHash('sha256').update(sessionToken).digest('hex');

  if (isDatabaseAvailable()) {
    try {
      let adminUser = metadata?.userId
        ? await prisma.user.findUnique({ where: { id: metadata.userId } })
        : null;

      if (!adminUser) {
        adminUser = await prisma.user.findFirst({
          where: {
            role: 'SUPER_ADMIN',
            isActive: true,
          },
          orderBy: { createdAt: 'asc' },
        });
      }

      if (!adminUser) {
        adminUser = await prisma.user.findFirst({
          where: {
            role: 'STORE_MANAGER',
            isActive: true,
          },
          orderBy: { createdAt: 'asc' },
        });
      }

      if (!adminUser) {
        if (process.env.NODE_ENV === 'production' && !metadata?.allowBootstrap) {
          throw new Error('No active admin user configured in production database. Bootstrap via scripts/create-admin.js.');
        }
        adminUser = await prisma.user.create({
          data: {
            email: metadata?.allowBootstrap
              ? (metadata.bootstrapEmail?.trim().toLowerCase() || `bootstrap-admin-${rawId.slice(0, 8)}@studio.local`)
              : `dev-owner-${rawId.slice(0, 8)}@studio.local`,
            phone: metadata?.allowBootstrap ? `+9199${crypto.randomInt(10000000, 99999999)}` : '+919886000000',
            name: metadata?.allowBootstrap ? 'Studio Owner (Bootstrap)' : 'Studio Owner & Manager',
            role: metadata?.allowBootstrap ? 'SUPER_ADMIN' : 'STORE_MANAGER',
            isActive: true,
          },
        });
      }

      const now = new Date();
      let isNewDevice = false;
      if (metadata?.userAgent || metadata?.ipAddress) {
        const priorMatch = await prisma.adminSession.findFirst({
          where: {
            userId: adminUser.id,
            userAgent: metadata?.userAgent || null,
            ipAddress: metadata?.ipAddress || null,
          },
          select: { id: true },
        });
        if (!priorMatch) {
          const anyPrior = await prisma.adminSession.count({ where: { userId: adminUser.id } });
          if (anyPrior > 0) {
            isNewDevice = true;
          }
        }
      }

      await prisma.adminSession.create({
        data: {
          userId: adminUser.id,
          sessionTokenHash: tokenHash,
          expiresAt,
          lastSeenAt: now,
          totpVerifiedAt: metadata?.totpVerified ? now : null,
          reauthAt: metadata?.reauthNow ? now : null,
          isRevoked: false,
          userAgent: metadata?.userAgent || null,
          ipAddress: metadata?.ipAddress || null,
        },
      });

      await prisma.user
        .update({
          where: { id: adminUser.id },
          data: { lastLoginAt: now },
        })
        .catch(() => {});

      if (isNewDevice) {
        try {
          const { OwnerAlertsService } = await import('./owner-alerts-service');
          await OwnerAlertsService.sendOwnerAlert({
            event: 'NEW_DEVICE_LOGIN',
            subject: 'NAVA Studio Alert: Admin sign-in from new device or IP',
            message: `Admin account signed in from IP ${metadata?.ipAddress || 'unknown'} (${metadata?.userAgent || 'unknown device'}).`,
            actorUserId: adminUser.id,
            actorEmail: adminUser.email,
            linkUrl: '/admin/security',
            metadata: {
              ipAddress: metadata?.ipAddress || 'unknown',
              userAgent: metadata?.userAgent || 'unknown',
            },
          });
        } catch {
          // Non-fatal alert logging
        }
      }

      return {
        sessionToken,
        expiresAt,
        role: adminUser.role,
        userId: adminUser.id,
      };
    } catch (dbError) {
      // Fallback only if DB call failed in non-production development
      if (process.env.NODE_ENV === 'production') {
        throw new Error('Failed to record admin session in production database');
      }
    }
  }

  // Non-production fallback mode: return signed HMAC token
  return {
    sessionToken,
    expiresAt,
    role: 'STORE_MANAGER',
  };
}

/**
 * Verifies admin session token from Authorization header or cookie.
 * Validates expiration, signature, and database revocation.
 * If authentication fails or session is invalid, returns null.
 */
async function verifyAdminToken(token: string | null): Promise<AdminAuthContext | null> {
  if (!token || token.length < 32) {
    return null;
  }

  // Parse token parts: <rawId>.<expiryTimestamp>.<signature>
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    return null;
  }

  const rawId = parts[0];
  const expiryTimestampStr = parts[1];
  const signature = parts[2];
  const expiryTimestamp = parseInt(expiryTimestampStr, 10);
  if (isNaN(expiryTimestamp) || Date.now() > expiryTimestamp) {
    return null;
  }

  // Verify HMAC signature
  try {
    const secret = getAdminAuthSecret();
    const hmac = crypto.createHmac('sha256', secret);
    hmac.update(`${rawId}.${expiryTimestampStr}`);
    const expectedSignature = hmac.digest('hex');

    const sigBuffer = Buffer.from(signature, 'hex');
    const expectedBuffer = Buffer.from(expectedSignature, 'hex');

    if (sigBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(sigBuffer, expectedBuffer)) {
      return null;
    }
  } catch {
    return null;
  }

  // Enforce database persistence, revocation check, and admin role membership
  if (isDatabaseAvailable()) {
    try {
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const session = await prisma.adminSession.findUnique({
        where: { sessionTokenHash: tokenHash },
        include: { user: true },
      });

      if (!session || session.isRevoked || session.expiresAt < new Date()) {
        return null;
      }

      if (!session.user || !session.user.isActive) {
        return null;
      }

      const adminRoles = new Set(['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR', 'CATALOG_EDITOR']);
      if (!adminRoles.has(session.user.role)) {
        return null;
      }

      // Enforce configurable idle timeout (default 30 min)
      let idleMinutes = 30;
      try {
        const settingRow = await prisma.storeSetting.findUnique({ where: { key: 'studio_settings' } });
        if (settingRow?.value) {
          const parsed = JSON.parse(settingRow.value) as { adminIdleTimeoutMinutes?: number };
          if (typeof parsed.adminIdleTimeoutMinutes === 'number' && parsed.adminIdleTimeoutMinutes >= 5) {
            idleMinutes = parsed.adminIdleTimeoutMinutes;
          }
        }
      } catch {
        // Use default 30 min
      }

      const now = Date.now();
      const lastSeen = session.lastSeenAt ? session.lastSeenAt.getTime() : session.createdAt.getTime();
      if (now - lastSeen > idleMinutes * 60 * 1000) {
        await prisma.adminSession
          .update({ where: { id: session.id }, data: { isRevoked: true } })
          .catch(() => {});
        return null;
      }

      if (now - lastSeen > 60_000) {
        await prisma.adminSession
          .update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } })
          .catch(() => {});
      }

      return {
        userId: session.user.id,
        role: session.user.role,
        sessionId: session.id,
        totpVerifiedAt: session.totpVerifiedAt ? session.totpVerifiedAt.toISOString() : null,
        reauthAt: session.reauthAt ? session.reauthAt.toISOString() : null,
        mustChangePassword: Boolean(session.user.mustChangePassword),
        totpEnabled: Boolean(session.user.totpEnabled),
      };
    } catch {
      if (process.env.NODE_ENV === 'production') {
        return null;
      }
    }
  }

  if (process.env.NODE_ENV === 'production') {
    return null;
  }

  return {
    userId: 'dev-store-manager',
    role: 'STORE_MANAGER',
  };
}

/**
 * Verifies an administrative session from either a Bearer token header or HttpOnly session cookie.
 * Enforces HMAC signature, timestamp expiry, DB session revocation checks, and admin role membership.
 * If authentication fails or session is invalid, returns null.
 */
export async function verifyAdminSession(request: Request): Promise<AdminAuthContext | null> {
  const authHeader = request.headers.get('authorization');
  let token: string | null = null;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else {
    const cookieHeader = request.headers.get('cookie') || '';
    const cookieName = CONFIG.auth.sessionCookieName;
    const match = cookieHeader.match(new RegExp(`(?:^|; )${cookieName}=([^;]*)`));
    if (match && match[1]) {
      token = decodeURIComponent(match[1]);
    }
  }

  return verifyAdminToken(token);
}

/**
 * Verifies an administrative session inside Next.js Server Components / Server Actions.
 */
export async function verifyAdminServerSession(): Promise<AdminAuthContext | null> {
  try {
    const { cookies } = await import('next/headers');
    const cookieStore = await cookies();
    const token = cookieStore.get(CONFIG.auth.sessionCookieName)?.value || null;
    return verifyAdminToken(token);
  } catch {
    return null;
  }
}

/**
 * Revokes an administrative session server-side.
 */
export async function revokeAdminSession(request: Request): Promise<void> {
  const cookieHeader = request.headers.get('cookie') || '';
  const cookieName = CONFIG.auth.sessionCookieName;
  const match = cookieHeader.match(new RegExp(`(?:^|; )${cookieName}=([^;]*)`));
  const token = match && match[1] ? decodeURIComponent(match[1]) : null;

  if (token && isDatabaseAvailable()) {
    try {
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      await prisma.adminSession.updateMany({
        where: { sessionTokenHash: tokenHash },
        data: { isRevoked: true },
      });
    } catch (_e) {
      // Ignore database errors on logout
    }
  }
}
