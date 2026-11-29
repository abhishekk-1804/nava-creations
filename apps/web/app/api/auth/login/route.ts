import { NextRequest, NextResponse } from 'next/server';
import {
  autoLinkGuestOrders,
  findExistingUserByIdentifier,
  getVerifiedUserContactChannels,
  issueCustomerSession,
  sendEmailOtp,
  verifyEmailOtp,
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_DURATION,
} from '@/lib/customer-auth';
import { authRateLimiter } from '@/lib/rate-limiter';
import { resolveClientIp } from '@/lib/proxy-trust';
import { sanitizeRedirectPath } from '@/lib/redirect-utils';

export async function POST(request: NextRequest) {
  try {
    const ipResolution = resolveClientIp(request);
    const clientIp = ipResolution.clientIp;

    const body = await request.json().catch(() => ({}));
    const rawIdentifier = (body.identifier || body.email || body.phone || '').trim();
    const isEmail = rawIdentifier.includes('@');
    const email = isEmail ? rawIdentifier.toLowerCase() : (body.email || '').trim().toLowerCase();
    const phone = !isEmail ? rawIdentifier : (body.phone || '').trim();
    const action = body.action; // 'send_otp' | undefined
    const otp = (body.otp || body.code || '').trim();
    const password = typeof body.password === 'string' ? body.password : '';
    const redirectTo = sanitizeRedirectPath(body.redirect || body.next, '/account');

    // Rate limiting: 15 attempts per 15 mins per IP
    const rateCheck = await authRateLimiter.checkDistributed(`login:${clientIp}`, 15, 900);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        { error: `Too many login attempts. Please retry in ${rateCheck.resetInSeconds} seconds.` },
        { status: 429 }
      );
    }

    if (!rawIdentifier && !email && !phone) {
      return NextResponse.json({ error: 'Email address or mobile number is required' }, { status: 400 });
    }

    // 1. Dispatch Email OTP request (uniform anti-enumeration response, zero raw OTP leak)
    if (action === 'send_otp' || (!otp && !password)) {
      const otpRes = await sendEmailOtp(email, { ipAddress: clientIp });
      return NextResponse.json({
        success: true,
        message: otpRes.message,
      });
    }

    // 2. Verify Email OTP passcode (Passwordless flow)
    if (otp) {
      const userAgent = request.headers.get('user-agent');
      let verifyRes;
      try {
        verifyRes = await verifyEmailOtp(email, otp, {
          userAgent,
          ipAddress: clientIp,
        });
      } catch (err) {
        await authRateLimiter.recordFailure(`login:${clientIp}`, 900);
        throw err;
      }

      const response = NextResponse.json({
        success: true,
        message: 'Authenticated successfully via Email OTP',
        redirectTo,
        user: verifyRes.user,
      });

      // Auto-link guest orders only for verified contact channels
      const verified = await getVerifiedUserContactChannels(verifyRes.user.userId);
      if (verified.emailVerified || verified.phoneVerified) {
        await autoLinkGuestOrders({
          userId: verifyRes.user.userId,
          email: verified.emailVerified ? verifyRes.user.email : null,
          phone: verified.phoneVerified ? verifyRes.user.phone : null,
        }).catch(() => {});
      }

      response.cookies.set({
        name: CUSTOMER_SESSION_COOKIE,
        value: verifyRes.sessionToken,
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: CUSTOMER_SESSION_DURATION,
      });

      await authRateLimiter.reset(`login:${clientIp}`);
      return response;
    }

    // 3. Email / Phone + Password Authentication (strict verification, zero bypass)
    if (password) {
      const user = await findExistingUserByIdentifier({
        email: email || null,
        phone: phone || null,
      });
      if (!user || !user.passwordHash) {
        await authRateLimiter.recordFailure(`login:${clientIp}`, 900);
        return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
      }

      const { verifyPassword } = await import('@/lib/customer-auth');
      const isValid = await verifyPassword(password, user.passwordHash);
      if (!isValid) {
        await authRateLimiter.recordFailure(`login:${clientIp}`, 900);
        return NextResponse.json({ error: 'Invalid credentials' }, { status: 401 });
      }

      const userAgent = request.headers.get('user-agent');
      const session = await issueCustomerSession(user.id, {
        userAgent,
        ipAddress: clientIp,
      });

      // Auto-link guest orders strictly for channels verified via OTP/signed link
      const verified = await getVerifiedUserContactChannels(user.id);
      if (verified.emailVerified || verified.phoneVerified) {
        await autoLinkGuestOrders({
          userId: user.id,
          email: verified.emailVerified ? user.email : null,
          phone: verified.phoneVerified ? user.phone : null,
        }).catch(() => {});
      }

      const response = NextResponse.json({
        success: true,
        message: 'Logged in successfully',
        redirectTo,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
        },
      });

      response.cookies.set({
        name: CUSTOMER_SESSION_COOKIE,
        value: session.sessionToken,
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: CUSTOMER_SESSION_DURATION,
      });

      await authRateLimiter.reset(`login:${clientIp}`);
      return response;
    }

    return NextResponse.json(
      { error: 'Please enter the 6-digit OTP passcode sent to your email.' },
      { status: 400 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Login failed';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
