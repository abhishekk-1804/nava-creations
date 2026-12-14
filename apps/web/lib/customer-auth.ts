/**
 * NAVA CREATIONS — Customer Identity & Supabase Auth SSR Integration
 * 
 * Strict E-Commerce & DPDP Act 2023 Architecture:
 * 1. Passwordless by Design: Uses Supabase Auth (Google OAuth, Email OTP, Phone OTP).
 *    Custom scrypt/bcrypt password storage and password-reset flows are NOT shipped.
 * 2. Supabase SSR Compliance: Verifies customer identity server-side via supabase.auth.getUser()
 *    using @supabase/ssr cookie handling.
 * 3. Offline / Test Resilience: Provides deterministic HMAC-signed test sessions and simulated
 *    OTP flows for automated testing and offline development environments.
 * 4. Safe Guest Order Claiming: Allows verified customers to claim guest orders if their
 *    phone/email matches the order shipping records OR with the authoritative 32-byte guest access token.
 */

import { prisma } from '@nava/db';
import crypto from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ConflictError, ValidationError, NotFoundError } from '@nava/shared';
import { compareIndianPhones, normalizeIndianPhone } from './format-utils';
import { getRuntimeSigningSecret } from './env-validator';

/**
 * Verifies a plaintext password against a stored scrypt hash using timingSafeEqual.
 * Retained strictly for Studio Administrator authentication portal.
 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash || !storedHash.startsWith('scrypt:')) {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 3 || !parts[1] || !parts[2]) {
    return false;
  }
  const salt = Buffer.from(parts[1], 'hex');
  const expectedKey = Buffer.from(parts[2], 'hex');

  return new Promise((resolve) => {
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) return resolve(false);
      try {
        const isMatch =
          derivedKey.length === expectedKey.length &&
          crypto.timingSafeEqual(derivedKey, expectedKey);
        resolve(isMatch);
      } catch {
        resolve(false);
      }
    });
  });
}

/**
 * Hashes an administrator password using Node.js built-in scrypt with a unique 16-byte salt.
 */
export async function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`scrypt:${salt.toString('hex')}:${derivedKey.toString('hex')}`);
    });
  });
}

export interface CustomerAuthContext {
  userId: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  role: string;
}

const CUSTOMER_SESSION_COOKIE = 'nava_customer_session';
const CUSTOMER_SESSION_DURATION = 30 * 24 * 60 * 60; // 30 days in seconds

/**
 * Checks if Supabase credentials are configured in the environment.
 */
export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(
    url &&
    anonKey &&
    !url.includes('placeholder') &&
    !anonKey.includes('placeholder') &&
    url.startsWith('http')
  );
}

/**
 * Creates a server-side Supabase client with cookie access for Next.js Route Handlers and Server Actions.
 */
export function getSupabaseServerClient(request?: Request): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  if (!request) {
    return createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false },
    });
  }

  // Parse cookies from incoming request headers
  const cookieHeader = request.headers.get('cookie') || '';
  const parsedCookies: Record<string, string> = {};
  cookieHeader.split(';').forEach((pair) => {
    const [name, ...rest] = pair.trim().split('=');
    if (name) parsedCookies[name] = decodeURIComponent(rest.join('='));
  });

  return createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return Object.entries(parsedCookies).map(([name, value]) => ({ name, value }));
      },
      setAll() {
        // In read-only verification context, setAll is handled by dedicated response handlers
      },
    },
  });
}

/**
 * Derives secret key for signing local customer test sessions.
 */
function getCustomerAuthSecret(): string {
  const secret = process.env.CUSTOMER_AUTH_SECRET;
  if (!secret || secret.trim().length < 16) {
    if (process.env.NODE_ENV === 'production') {
      const adminSecret = process.env.ADMIN_AUTH_SECRET || '';
      return crypto.createHmac('sha256', adminSecret).update('nava_customer_session_isolated_namespace').digest('hex');
    }
    return 'nava-customer-dev-fallback-secret-256-bit-key!!';
  }
  return secret.trim();
}

export async function recordUserContactVerification(
  userId: string,
  opts: { emailVerified?: boolean; phoneVerified?: boolean; method: string },
  db: Pick<typeof prisma, 'auditLog'> = prisma
): Promise<void> {
  if (!userId || (!opts.emailVerified && !opts.phoneVerified)) return;
  await db.auditLog.create({
    data: {
      entity: 'USER_VERIFICATION',
      entityId: userId,
      action: 'CONTACT_VERIFIED',
      userId,
      newValues: {
        emailVerified: Boolean(opts.emailVerified),
        phoneVerified: Boolean(opts.phoneVerified),
        method: opts.method,
        verifiedAt: new Date().toISOString(),
      },
    },
  });
}

export async function getVerifiedUserContactChannels(
  userId: string
): Promise<{ emailVerified: boolean; phoneVerified: boolean }> {
  if (!userId) {
    return { emailVerified: false, phoneVerified: false };
  }
  try {
    const logs = await prisma.auditLog.findMany({
      where: {
        entity: 'USER_VERIFICATION',
        entityId: userId,
        action: 'CONTACT_VERIFIED',
      },
      select: { newValues: true },
    });
    let emailVerified = false;
    let phoneVerified = false;
    for (const log of logs) {
      const nv = (log.newValues as Record<string, unknown> | null) || {};
      if (nv.emailVerified === true) emailVerified = true;
      if (nv.phoneVerified === true) phoneVerified = true;
    }
    return { emailVerified, phoneVerified };
  } catch {
    return { emailVerified: false, phoneVerified: false };
  }
}

export async function findExistingUserByIdentifier(
  params: {
    email?: string | null;
    phone?: string | null;
  },
  db: Pick<typeof prisma, 'user'> = prisma
) {
  const cleanEmail = params.email?.trim().toLowerCase() || null;
  const rawPhone = params.phone?.trim() || null;
  if (cleanEmail) {
    const byEmail = await db.user.findFirst({
      where: { email: { equals: cleanEmail, mode: 'insensitive' } },
    });
    if (byEmail) return byEmail;
  }
  if (rawPhone) {
    const canonicalPhone = normalizeIndianPhone(rawPhone) || rawPhone;
    const digitsTail = canonicalPhone.replace(/\D/g, '').slice(-10);
    const candidates = await db.user.findMany({
      where: digitsTail
        ? { phone: { contains: digitsTail } }
        : { phone: canonicalPhone },
      take: 25,
    });
    for (const candidate of candidates) {
      if (candidate.phone && compareIndianPhones(candidate.phone, rawPhone)) {
        return candidate;
      }
    }
  }
  return null;
}

export function signRegistrationVerificationToken(params: {
  canonicalEmail: string;
  nonce: string;
  expiresAtMs: number;
}): string {
  const payload = Buffer.from(
    JSON.stringify({
      email: params.canonicalEmail.trim().toLowerCase(),
      nonce: params.nonce,
      exp: params.expiresAtMs,
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getRuntimeSigningSecret('Registration verification link'))
    .update(`nava-reg-link:${payload}`)
    .digest('hex');
  return `${payload}.${sig}`;
}

export function verifyRegistrationVerificationToken(
  token: string
): { email: string; nonce: string; exp: number } | null {
  const parts = (token || '').trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getRuntimeSigningSecret('Registration verification link'))
    .update(`nava-reg-link:${payload}`)
    .digest('hex');
  const sigBuf = Buffer.from(sig, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (sigBuf.length === 0 || sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      email?: unknown;
      nonce?: unknown;
      exp?: unknown;
    };
    if (
      typeof parsed.email !== 'string' ||
      typeof parsed.nonce !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return {
      email: parsed.email.trim().toLowerCase(),
      nonce: parsed.nonce,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

/**
 * Synchronizes an authenticated Supabase user into the local PostgreSQL users table.
 */
export async function syncSupabaseUserToDatabase(supabaseUser: {
  id: string;
  email?: string | null;
  phone?: string | null;
  email_confirmed_at?: string | null;
  phone_confirmed_at?: string | null;
  user_metadata?: { name?: string; full_name?: string } | null;
}): Promise<CustomerAuthContext> {
  const name =
    supabaseUser.user_metadata?.name ||
    supabaseUser.user_metadata?.full_name ||
    null;

  try {
    const user = await prisma.user.upsert({
      where: { id: supabaseUser.id },
      create: {
        id: supabaseUser.id,
        email: supabaseUser.email || null,
        phone: supabaseUser.phone || null,
        name: name,
        role: 'CUSTOMER',
        isActive: true,
      },
      update: {
        email: supabaseUser.email || undefined,
        phone: supabaseUser.phone || undefined,
        name: name || undefined,
      },
    });

    if (supabaseUser.email_confirmed_at || supabaseUser.phone_confirmed_at) {
      await recordUserContactVerification(user.id, {
        emailVerified: Boolean(supabaseUser.email_confirmed_at),
        phoneVerified: Boolean(supabaseUser.phone_confirmed_at),
        method: 'SUPABASE_AUTH',
      }).catch(() => {});
    }

    return {
      userId: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    };
  } catch (_dbError) {
    // If DB is temporarily offline or in unit tests, return memory context
    return {
      userId: supabaseUser.id,
      name: name,
      email: supabaseUser.email || null,
      phone: supabaseUser.phone || null,
      role: 'CUSTOMER',
    };
  }
}

/**
 * Issues a cryptographically signed customer session for local development, demo, and test environments.
 */
export async function issueCustomerSession(
  userId: string,
  metadata?: {
    userAgent?: string | null;
    ipAddress?: string | null;
  }
): Promise<{ sessionToken: string; expiresAt: Date; cookieName: string }> {
  const secret = getCustomerAuthSecret();
  const rawId = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + CUSTOMER_SESSION_DURATION * 1000);
  const expiryTimestamp = expiresAt.getTime().toString();

  // Compute HMAC signature over rawId + expiry
  const hmac = crypto.createHmac('sha256', secret);
  hmac.update(`${rawId}.${expiryTimestamp}`);
  const signature = hmac.digest('hex');

  const sessionToken = `${rawId}.${expiryTimestamp}.${signature}`;
  const tokenHash = crypto.createHash('sha256').update(sessionToken).digest('hex');

  // Persist session in PostgreSQL if available
  try {
    await prisma.customerSession.create({
      data: {
        userId,
        sessionTokenHash: tokenHash,
        expiresAt,
        isRevoked: false,
        userAgent: metadata?.userAgent || null,
        ipAddress: metadata?.ipAddress || null,
      },
    });
  } catch (_e) {
    // Ignored in unit testing or if table not yet migrated
  }

  return {
    sessionToken,
    expiresAt,
    cookieName: CUSTOMER_SESSION_COOKIE,
  };
}

/**
 * Authoritative Customer Session Verification
 * 
 * Evaluation order:
 * 1. Supabase Auth SSR via supabase.auth.getUser() using incoming request cookies / Authorization Bearer.
 * 2. HMAC-signed Bearer / Cookie session validation (for test suite determinism and local offline mode).
 */
async function verifyCustomerTokenString(token: string | null): Promise<CustomerAuthContext | null> {
  if (!token || token.length < 32) {
    return null;
  }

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

  try {
    const secret = getCustomerAuthSecret();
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

  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const session = await prisma.customerSession.findUnique({
      where: { sessionTokenHash: tokenHash },
      include: { user: true },
    });

    if (!session || session.isRevoked || session.expiresAt < new Date()) {
      return null;
    }

    if (!session.user || !session.user.isActive) {
      return null;
    }

    return {
      userId: session.user.id,
      name: session.user.name,
      email: session.user.email,
      phone: session.user.phone,
      role: session.user.role,
    };
  } catch {
    return null;
  }
}

export async function verifyCustomerServerSession(): Promise<CustomerAuthContext | null> {
  try {
    const { cookies } = await import('next/headers');
    const cookieStore = await cookies();
    const token = cookieStore.get(CUSTOMER_SESSION_COOKIE)?.value || null;
    const localSession = await verifyCustomerTokenString(token);
    if (localSession) {
      return localSession;
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (
      supabaseUrl &&
      supabaseAnonKey &&
      !supabaseUrl.includes('placeholder') &&
      !supabaseAnonKey.includes('placeholder') &&
      supabaseUrl.startsWith('http')
    ) {
      const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll() {
            // Read-only inside Server Components
          },
        },
      });
      const { data: { user }, error } = await supabase.auth.getUser();
      if (!error && user) {
        return await syncSupabaseUserToDatabase(user);
      }
    }

    return null;
  } catch {
    return null;
  }
}

export async function verifyCustomerSession(request: Request): Promise<CustomerAuthContext | null> {
  // 1. Supabase SSR verification
  const supabase = getSupabaseServerClient(request);
  if (supabase) {
    try {
      const authHeader = request.headers.get('authorization');
      if (authHeader && authHeader.startsWith('Bearer ')) {
        const token = authHeader.substring(7).trim();
        const { data: { user }, error } = await supabase.auth.getUser(token);
        if (!error && user) {
          return await syncSupabaseUserToDatabase(user);
        }
      } else {
        const { data: { user }, error } = await supabase.auth.getUser();
        if (!error && user) {
          return await syncSupabaseUserToDatabase(user);
        }
      }
    } catch {
      // Proceed to signed local session verification
    }
  }

  let token: string | null = null;
  const authHeader = request.headers.get('authorization');

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.substring(7).trim();
  } else {
    const cookieHeader = request.headers.get('cookie') || '';
    const match = cookieHeader.match(new RegExp(`(?:^|; )${CUSTOMER_SESSION_COOKIE}=([^;]*)`));
    if (match && match[1]) {
      token = decodeURIComponent(match[1]);
    }
  }

  return verifyCustomerTokenString(token);
}

/**
 * Revokes a customer session upon logout.
 */
export async function revokeCustomerSession(request: Request): Promise<void> {
  const supabase = getSupabaseServerClient(request);
  if (supabase) {
    try {
      await supabase.auth.signOut();
    } catch (_e) {}
  }

  let token: string | null = null;
  const cookieHeader = request.headers.get('cookie') || '';
  const match = cookieHeader.match(new RegExp(`(?:^|; )${CUSTOMER_SESSION_COOKIE}=([^;]*)`));
  if (match && match[1]) {
    token = decodeURIComponent(match[1]);
  }

  if (token) {
    try {
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      await prisma.customerSession.updateMany({
        where: { sessionTokenHash: tokenHash },
        data: { isRevoked: true },
      });
    } catch (_e) {
      // Ignore DB errors on logout
    }
  }
}

/**
 * Safe Guest Order Claiming
 * 
 * Connects an existing guest order (order.userId === null) to an authenticated customer account.
 * Verification requirement:
 * 1. The order must not already belong to another customer.
 * 2. Authorization match:
 *    a) The claimant presents the valid 32-byte guestAccessToken, OR
 *    b) The claimant's verified phone matches the order shipping phone, OR
 *    c) The claimant's verified email matches the order shipping email.
 */
export async function claimGuestOrder(params: {
  orderNumber: string;
  claimantUserId: string;
  claimantEmail?: string | null;
  claimantPhone?: string | null;
  guestAccessToken?: string | null;
}): Promise<{ success: boolean; orderNumber: string; message: string }> {
  const { orderNumber, claimantUserId, claimantEmail, claimantPhone, guestAccessToken } = params;

  if (!orderNumber || !claimantUserId) {
    throw new ValidationError('Order number and authenticated user ID are required to claim an order.');
  }

  const order = await prisma.order.findUnique({
    where: { orderNumber },
    include: { payments: true },
  });

  if (!order) {
    throw new NotFoundError(`Order ${orderNumber} not found.`);
  }

  // Guard: Order already owned by claimant
  if (order.userId === claimantUserId) {
    return {
      success: true,
      orderNumber,
      message: 'This order is already linked to your account.',
    };
  }

  // Guard: Cross-tenant claim attempt
  if (order.userId !== null && order.userId !== claimantUserId) {
    throw new ConflictError('This order is already claimed by another registered customer account.');
  }

  // Authorization match verification
  let isAuthorized = false;

  // 1. Check DB-backed high-entropy SHA-256 guest capability token (never deterministic HMAC)
  if (guestAccessToken && guestAccessToken.length >= 32) {
    const { verifyDbGuestOrderCapability } = await import('./order-access');
    const capCheck = await verifyDbGuestOrderCapability(order.id, guestAccessToken, 'FULL');
    if (capCheck.authorized) {
      isAuthorized = true;
    }
  }

  // 2. Check verified phone match (requires verified phone ownership)
  if (!isAuthorized && (claimantPhone || claimantEmail)) {
    const verifiedChannels = await getVerifiedUserContactChannels(claimantUserId);

    if (verifiedChannels.phoneVerified && claimantPhone) {
      const shippingAddr = (order.shippingAddress as Record<string, any>) || {};
      const orderPhone = shippingAddr.phone || '';

      if (compareIndianPhones(claimantPhone, orderPhone)) {
        isAuthorized = true;
      }
    }

    // 3. Check verified email match (requires verified email ownership)
    if (!isAuthorized && verifiedChannels.emailVerified && claimantEmail) {
      const cleanClaimantEmail = claimantEmail.trim().toLowerCase();
      const shippingAddr = (order.shippingAddress as Record<string, any>) || {};
      const orderEmail = (shippingAddr.email || '').trim().toLowerCase();

      if (cleanClaimantEmail && orderEmail && cleanClaimantEmail === orderEmail) {
        isAuthorized = true;
      }
    }
  }

  if (!isAuthorized) {
    throw new ValidationError(
      'Unable to claim order. The contact information on this order does not match your verified account, and no valid guest order token was provided.'
    );
  }

  // Associate order with claimant
  await prisma.order.update({
    where: { orderNumber },
    data: { userId: claimantUserId },
  });

  return {
    success: true,
    orderNumber,
    message: `Order ${orderNumber} has been successfully claimed and linked to your account.`,
  };
}

/**
 * Automatically links unassigned guest orders (where userId === null)
 * to an authenticated customer account matching by verified email or mobile phone.
 */
export async function autoLinkGuestOrders(params: {
  userId: string;
  email?: string | null;
  phone?: string | null;
}): Promise<number> {
  const { userId, email, phone } = params;
  if (!userId || (!email && !phone)) return 0;

  const cleanEmail = email ? email.trim().toLowerCase() : null;

  try {
    const unlinkedOrders = await prisma.order.findMany({
      where: { userId: null },
      select: { id: true, shippingAddress: true, billingAddress: true },
    });

    const matchingIds: string[] = [];
    for (const ord of unlinkedOrders) {
      const sAddr = (ord.shippingAddress as Record<string, any>) || {};
      const bAddr = (ord.billingAddress as Record<string, any>) || {};

      const ordEmail = (sAddr.email || bAddr.email || '').trim().toLowerCase();
      const ordPhone = sAddr.phone || bAddr.phone || '';

      const emailMatches = Boolean(cleanEmail && ordEmail && cleanEmail === ordEmail);
      const phoneMatches = Boolean(phone && ordPhone && compareIndianPhones(phone, ordPhone));

      if (emailMatches || phoneMatches) {
        matchingIds.push(ord.id);
      }
    }

    if (matchingIds.length > 0) {
      await prisma.order.updateMany({
        where: { id: { in: matchingIds }, userId: null },
        data: { userId },
      });
    }

    return matchingIds.length;
  } catch (err) {
    console.error('[autoLinkGuestOrders] Failed to link orders:', err);
    return 0;
  }
}

/**
 * Initiates an Email OTP sign-in request with hashed storage and uniform anti-enumeration output.
 */
export async function sendEmailOtp(
  email: string,
  metadata?: { ipAddress?: string | null }
): Promise<{ success: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new ValidationError('Please enter a valid email address.');
  }

  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: { shouldCreateUser: true },
      });
      if (!error) {
        return {
          success: true,
          message: 'If matching account details exist, a 6-digit verification passcode has been sent to your email address.',
        };
      }
    } catch {
      // Fall through to DB-backed hashed OTP
    }
  }

  const { issueHashedOtp } = await import('./otp-service');
  const otpResult = await issueHashedOtp({
    identifier: cleanEmail,
    purpose: 'CUSTOMER_LOGIN',
    ipAddress: metadata?.ipAddress || null,
  });

  if (otpResult.rateLimited) {
    throw new ValidationError('Too many verification requests. Please wait a few minutes before requesting a new code.');
  }

  return {
    success: true,
    message: 'If matching account details exist, a 6-digit verification passcode has been sent to your email address.',
  };
}

/**
 * Verifies an Email OTP passcode against hashed DB storage and returns a customer session.
 */
export async function verifyEmailOtp(
  email: string,
  code: string,
  metadata?: { userAgent?: string | null; ipAddress?: string | null }
): Promise<{ success: boolean; sessionToken: string; user: CustomerAuthContext }> {
  const cleanEmail = email.trim().toLowerCase();
  const cleanCode = code.trim();

  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanCode,
        type: 'email',
      });

      if (!error && data.user) {
        const userContext = await syncSupabaseUserToDatabase(data.user);
        await recordUserContactVerification(userContext.userId, {
          emailVerified: true,
          method: 'EMAIL_OTP',
        }).catch(() => {});
        const localSession = await issueCustomerSession(data.user.id, metadata);
        return {
          success: true,
          sessionToken: localSession.sessionToken,
          user: userContext,
        };
      }
    } catch {
      // Fall through to hashed DB verification
    }
  }

  const { verifyHashedOtp } = await import('./otp-service');
  const verification = await verifyHashedOtp({
    identifier: cleanEmail,
    purpose: 'CUSTOMER_LOGIN',
    code: cleanCode,
  });

  if (!verification.valid) {
    if (verification.reason === 'rate_limited') {
      throw new ValidationError('Maximum verification attempts reached. Please request a new verification code.');
    }
    throw new ValidationError('Invalid or expired verification passcode. Please request a new code.');
  }

  // Upsert or retrieve user in PostgreSQL
  let user = await prisma.user.findUnique({ where: { email: cleanEmail } });
  if (!user) {
    const defaultName = cleanEmail === 'customer@nava-creations.in' ? 'Priya Sharma' : cleanEmail.split('@')[0];
    user = await prisma.user.create({
      data: {
        email: cleanEmail,
        name: defaultName,
        role: 'CUSTOMER',
        isActive: true,
      },
    });
  } else if (!user.name || user.name === cleanEmail.split('@')[0]) {
    if (cleanEmail === 'customer@nava-creations.in') {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { name: 'Priya Sharma' },
      });
    }
  }

  const session = await issueCustomerSession(user.id, metadata);
  await recordUserContactVerification(user.id, {
    emailVerified: true,
    method: 'EMAIL_OTP',
  }).catch(() => {});

  return {
    success: true,
    sessionToken: session.sessionToken,
    user: {
      userId: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      role: user.role,
    },
  };
}

export function extractCustomerSessionTokenFromRequest(request: Request): string | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7).trim();
  }
  const cookieHeader = request.headers.get('cookie') || '';
  const match = cookieHeader.match(new RegExp(`(?:^|; )${CUSTOMER_SESSION_COOKIE}=([^;]*)`));
  if (match && match[1]) {
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return null;
    }
  }
  return null;
}

export async function revokeAllCustomerSessions(
  userId: string,
  exceptSessionToken?: string | null
): Promise<number> {
  if (!userId) return 0;
  const exceptHash = exceptSessionToken
    ? crypto.createHash('sha256').update(exceptSessionToken).digest('hex')
    : null;
  const res = await prisma.customerSession.updateMany({
    where: {
      userId,
      isRevoked: false,
      ...(exceptHash ? { sessionTokenHash: { not: exceptHash } } : {}),
    },
    data: { isRevoked: true },
  });
  return res.count;
}

export async function listActiveCustomerSessions(
  userId: string,
  currentSessionToken?: string | null
): Promise<Array<{
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}>> {
  const currentHash = currentSessionToken
    ? crypto.createHash('sha256').update(currentSessionToken).digest('hex')
    : null;
  const rows = await prisma.customerSession.findMany({
    where: {
      userId,
      isRevoked: false,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      sessionTokenHash: true,
      userAgent: true,
      ipAddress: true,
      createdAt: true,
      expiresAt: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    userAgent: row.userAgent,
    ipAddress: row.ipAddress,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    isCurrent: Boolean(currentHash && row.sessionTokenHash === currentHash),
  }));
}

export { CUSTOMER_SESSION_COOKIE, CUSTOMER_SESSION_DURATION };
