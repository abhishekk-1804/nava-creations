import { NextResponse, type NextRequest } from 'next/server';
import { createServerClient } from '@supabase/ssr';
import {
  syncSupabaseUserToDatabase,
  issueCustomerSession,
  autoLinkGuestOrders,
  CUSTOMER_SESSION_COOKIE,
  CUSTOMER_SESSION_DURATION,
} from '@/lib/customer-auth';
import { isSupabaseConfigured } from '@/lib/supabase/client';
import { sanitizeRedirectPath } from '@/lib/redirect-utils';
import { resolveClientIp } from '@/lib/proxy-trust';

/**
 * Supabase OAuth & OTP PKCE Authentication Callback Handler
 * 
 * Exchanges authorization code for an authenticated Supabase session,
 * persists session cookies via @supabase/ssr, syncs customer identity to PostgreSQL,
 * and securely redirects the user to /account (or requested destination).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = sanitizeRedirectPath(searchParams.get('next'), '/account');

  if (code && isSupabaseConfigured()) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

    const redirectResponse = NextResponse.redirect(new URL(next, origin));

    const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => {
            redirectResponse.cookies.set(name, value, options);
          });
        },
      },
    });

    try {
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);

      if (!error && data?.user) {
        // Synchronize customer identity into PostgreSQL and issue signed customer session cookie
        try {
          const synced = await syncSupabaseUserToDatabase(data.user);
          const { clientIp } = resolveClientIp(request);
          const session = await issueCustomerSession(synced.userId, {
            userAgent: request.headers.get('user-agent'),
            ipAddress: clientIp,
          });
          await autoLinkGuestOrders({
            userId: synced.userId,
            email: data.user.email_confirmed_at ? synced.email : null,
            phone: data.user.phone_confirmed_at ? synced.phone : null,
          }).catch(() => {});
          redirectResponse.cookies.set({
            name: CUSTOMER_SESSION_COOKIE,
            value: session.sessionToken,
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            path: '/',
            maxAge: CUSTOMER_SESSION_DURATION,
          });
        } catch (dbErr) {
          console.warn('[AUTH_CALLBACK] Customer database synchronization deferred:', dbErr);
        }

        return redirectResponse;
      }

      if (error) {
        console.error('[AUTH_CALLBACK] PKCE code exchange failed:', error.message);
        return NextResponse.redirect(
          new URL(`/login?error=${encodeURIComponent(error.message)}`, origin)
        );
      }
    } catch (exchangeErr) {
      console.error('[AUTH_CALLBACK] Unexpected error during code exchange:', exchangeErr);
      return NextResponse.redirect(
        new URL('/login?error=authentication_failed', origin)
      );
    }
  }

  // Fallback if no code provided or Supabase unconfigured
  return NextResponse.redirect(
    new URL(code ? next : '/login?error=missing_auth_code', origin)
  );
}
