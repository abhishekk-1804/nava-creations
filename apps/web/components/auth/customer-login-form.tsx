'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRightIcon, AlertCircleIcon, CheckIcon, UserIcon } from '@/components/icons';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { sanitizeRedirectPath, resolveSafeRedirectUrl } from '@/lib/redirect-utils';
import { RegistrationOtpVerifyForm } from './registration-otp-verify-form';

interface CustomerLoginFormProps {
  initialRedirect: string;
  initialError?: string | null;
  initialResetToken?: string | null;
}

export function CustomerLoginForm({
  initialRedirect,
  initialError,
  initialResetToken,
}: CustomerLoginFormProps) {
  const router = useRouter();
  const redirectUrl = sanitizeRedirectPath(initialRedirect, '/account');

  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showSignInPassword, setShowSignInPassword] = useState(false);
  const [showResetPanel, setShowResetPanel] = useState(Boolean(initialResetToken));
  const [resetIdentifier, setResetIdentifier] = useState('');
  const resetToken = initialResetToken || '';
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [regName, setRegName] = useState('');
  const [regIdentifier, setRegIdentifier] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [regVerificationPending, setRegVerificationPending] = useState(false);
  const [regPendingIdentifier, setRegPendingIdentifier] = useState('');
  const [regVerificationNotice, setRegVerificationNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const cleanIdentifier = identifier.trim();
    if (!cleanIdentifier || !password) {
      setError('Please provide your email/phone and password.');
      setLoading(false);
      return;
    }

    const isEmail = cleanIdentifier.includes('@');
    const formattedIdentifier = isEmail ? cleanIdentifier.toLowerCase() : cleanIdentifier;

    try {
      if (isSupabaseConfigured()) {
        const supabase = createClient();
        const credentials = isEmail
          ? { email: formattedIdentifier, password }
          : { phone: formattedIdentifier, password };

        const { data, error: signInError } = await supabase.auth.signInWithPassword(credentials);

        if (signInError) {
          throw new Error(signInError.message);
        }

        if (data?.session) {
          await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: formattedIdentifier, password, redirect: redirectUrl }),
          }).catch(() => {});

          setSuccess('Signed in successfully! Redirecting...');
          router.refresh();
          window.location.assign(redirectUrl);
          return;
        }
      }

      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: formattedIdentifier,
          email: isEmail ? formattedIdentifier : undefined,
          phone: !isEmail ? formattedIdentifier : undefined,
          password,
          redirect: redirectUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed. Please check your credentials.');
      }

      setSuccess('Signed in successfully! Redirecting...');
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://navacreations.in';
      const safeTarget = resolveSafeRedirectUrl(data.redirectTo || redirectUrl, origin, '/account');
      router.refresh();
      window.location.assign(safeTarget);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    if (regName.trim().length < 2) {
      setError('Please enter your full name (minimum 2 characters).');
      setLoading(false);
      return;
    }

    const cleanIdentifier = regIdentifier.trim();
    if (!cleanIdentifier) {
      setError('Please enter your email address or mobile number.');
      setLoading(false);
      return;
    }

    const isEmail = cleanIdentifier.includes('@');
    const normalizedIdentifier = isEmail ? cleanIdentifier.toLowerCase() : cleanIdentifier;

    if (isEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedIdentifier)) {
        setError('Please enter a valid email address.');
        setLoading(false);
        return;
      }
    } else {
      const digitCount = normalizedIdentifier.replace(/\D/g, '').length;
      if (digitCount < 10 || !/^[+\d\s()-]{10,20}$/.test(normalizedIdentifier)) {
        setError('Please enter a valid email address or 10-digit mobile number.');
        setLoading(false);
        return;
      }
    }

    if (regPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      setLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName.trim(),
          identifier: normalizedIdentifier,
          password: regPassword,
          redirect: redirectUrl,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Account creation failed.');
      }

      if (data.verificationRequired) {
        setRegPendingIdentifier(normalizedIdentifier);
        setRegVerificationNotice(
          data.message ||
            'Please enter the 6-digit verification code or follow your confirmation link to finish creating your account.'
        );
        setRegVerificationPending(true);
        return;
      }

      setSuccess('Account created! Redirecting...');
      const origin = typeof window !== 'undefined' ? window.location.origin : 'https://navacreations.in';
      const safeTarget = resolveSafeRedirectUrl(data.redirectTo || redirectUrl, origin, '/account');
      router.refresh();
      window.location.assign(safeTarget);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account creation failed');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      if (isSupabaseConfigured()) {
        const supabase = createClient();
        const origin = window.location.origin;
        const { error: oauthError } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: {
            redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(redirectUrl)}`,
          },
        });
        if (oauthError) throw oauthError;
      } else {
        setError('Google sign-in is not configured in this environment. Please use Email & Password.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-brand-cream/30 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="w-12 h-12 rounded-full bg-brand-sand/60 border border-brand-gold/40 flex items-center justify-center text-brand-maroon mx-auto mb-4">
          <UserIcon className="w-6 h-6" />
        </div>
        <span className="font-serif text-2xl tracking-[0.2em] font-semibold text-brand-maroon block">
          NAVA
        </span>
        <span className="text-xs uppercase tracking-widest text-brand-darkGold block font-medium mt-0.5">
          Customer Account Login
        </span>
        <p className="mt-2 text-xs text-stone-600">
          Sign in to view your orders, track shipments, and manage saved addresses.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <div className="bg-white border border-brand-sand py-8 px-6 sm:px-10 rounded-2xl shadow-sm space-y-6">
          <div className="flex border-b border-stone-200 gap-6 text-sm" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              data-testid="login-mode-signin-tab"
              onClick={() => {
                setMode('signin');
                setError(null);
              }}
              className={`pb-3 font-serif font-semibold tracking-wide border-b-2 min-h-[44px] transition-colors ${
                mode === 'signin'
                  ? 'border-brand-maroon text-brand-maroon'
                  : 'border-transparent text-stone-600 hover:text-stone-900'
              }`}
            >
              Login
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              data-testid="login-mode-register-tab"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`pb-3 font-serif font-semibold tracking-wide border-b-2 min-h-[44px] transition-colors ${
                mode === 'register'
                  ? 'border-brand-maroon text-brand-maroon'
                  : 'border-transparent text-stone-600 hover:text-stone-900'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div
              role="alert"
              data-testid="login-error-banner"
              className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl flex items-start gap-2.5"
            >
              <AlertCircleIcon className="w-4 h-4 mt-0.5 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl flex items-center gap-2">
              <CheckIcon className="w-4 h-4 flex-shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {mode === 'signin' ? (
            <form onSubmit={handleSignIn} className="space-y-4">
              <div className="border-b border-stone-100 pb-2">
                <h2 className="text-base font-serif font-semibold text-stone-900 tracking-wide">
                  Sign In
                </h2>
                <p className="text-xs text-stone-500 mt-0.5">
                  Enter your credentials to access your NAVA account.
                </p>
              </div>
              <div>
                <label
                  htmlFor="identifier"
                  className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1.5"
                >
                  Email Address or Mobile Number
                </label>
                <input
                  id="identifier"
                  name="identifier"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="name@example.com or +91 98765 43210"
                  className="w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl focus:border-brand-maroon focus:bg-white focus:outline-none transition-colors"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="password"
                    className="block text-xs font-semibold text-stone-700 uppercase tracking-wider"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    data-testid="toggle-forgot-password-btn"
                    onClick={() => {
                      setShowResetPanel((prev) => !prev);
                      setError(null);
                    }}
                    className="text-xs text-brand-maroon hover:underline font-medium min-h-[44px] px-1"
                  >
                    {showResetPanel ? 'Hide reset' : 'Forgot password?'}
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="password"
                    name="password"
                    type={showSignInPassword ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full min-h-[44px] pl-4 pr-16 py-2.5 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl focus:border-brand-maroon focus:bg-white focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    data-testid="toggle-signin-password-btn"
                    aria-label={showSignInPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowSignInPassword((prev) => !prev)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] px-2.5 text-xs font-semibold text-stone-600 hover:text-brand-maroon rounded-lg"
                  >
                    {showSignInPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              {showResetPanel && (
                <div
                  data-testid="forgot-password-panel"
                  className="p-3.5 rounded-xl border border-brand-sand bg-brand-cream/40 space-y-2.5 text-xs"
                >
                  <p className="font-semibold text-stone-900">
                    {initialResetToken ? 'Set a New Password' : 'Reset Your Password'}
                  </p>
                  {!initialResetToken ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={resetIdentifier}
                        onChange={(e) => setResetIdentifier(e.target.value)}
                        placeholder="Registered email or mobile number"
                        data-testid="forgot-password-identifier-input"
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs bg-white border border-stone-300 rounded-lg"
                      />
                      <button
                        type="button"
                        data-testid="forgot-password-submit-btn"
                        onClick={async () => {
                          setError(null);
                          setSuccess(null);
                          const res = await fetch('/api/auth/forgot-password', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ identifier: resetIdentifier || identifier }),
                          });
                          const data = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            setError(data.error || 'Could not start password reset.');
                          } else {
                            setSuccess(data.message || 'Password reset link prepared.');
                          }
                        }}
                        className="w-full min-h-[44px] py-2 px-3 bg-stone-900 text-white rounded-lg font-semibold hover:bg-stone-800"
                      >
                        Send Reset Link
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <input
                        type="password"
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        placeholder="New password (minimum 6 characters)"
                        data-testid="reset-password-new-input"
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs bg-white border border-stone-300 rounded-lg"
                      />
                      <button
                        type="button"
                        data-testid="reset-password-submit-btn"
                        onClick={async () => {
                          setError(null);
                          setSuccess(null);
                          const res = await fetch('/api/auth/reset-password', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ token: resetToken, newPassword: resetNewPassword }),
                          });
                          const data = await res.json().catch(() => ({}));
                          if (!res.ok) {
                            setError(data.error || 'Invalid or expired reset link.');
                          } else {
                            setSuccess(data.message || 'Password updated. Please sign in.');
                            setShowResetPanel(false);
                          }
                        }}
                        className="w-full min-h-[44px] py-2 px-3 bg-brand-maroon text-white rounded-lg font-semibold hover:bg-brand-deepMaroon"
                      >
                        Update Password
                      </button>
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 min-h-[44px] bg-brand-maroon hover:bg-brand-deepMaroon text-white font-medium text-xs rounded-xl tracking-wider uppercase transition-colors shadow-sm disabled:opacity-60 flex items-center justify-center gap-2"
              >
                <span>{loading ? 'Signing in...' : 'Sign In'}</span>
                <ArrowRightIcon className="w-3.5 h-3.5" />
              </button>
            </form>
          ) : regVerificationPending ? (
            <RegistrationOtpVerifyForm
              identifier={regPendingIdentifier}
              notice={regVerificationNotice}
              redirectUrl={redirectUrl}
              onError={setError}
              onSuccess={(msg) => setSuccess(msg)}
              onBack={() => {
                setRegVerificationPending(false);
                setError(null);
              }}
            />
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <label
                  htmlFor="reg-name"
                  className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1.5"
                >
                  Full Name *
                </label>
                <input
                  id="reg-name"
                  name="name"
                  type="text"
                  required
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="e.g. Radhika Menon"
                  className="w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl focus:border-brand-maroon focus:bg-white focus:outline-none transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-identifier"
                  className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1.5"
                >
                  Email Address or Mobile Number *
                </label>
                <input
                  id="reg-identifier"
                  name="identifier"
                  type="text"
                  required
                  value={regIdentifier}
                  onChange={(e) => setRegIdentifier(e.target.value)}
                  placeholder="name@example.com or +91 98765 43210"
                  className="w-full min-h-[44px] px-4 py-2.5 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl focus:border-brand-maroon focus:bg-white focus:outline-none transition-colors"
                />
              </div>

              <div>
                <label
                  htmlFor="reg-password"
                  className="block text-xs font-semibold text-stone-700 uppercase tracking-wider mb-1.5"
                >
                  Password *
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    name="password"
                    type={showRegPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full min-h-[44px] pl-4 pr-16 py-2.5 text-base sm:text-sm bg-stone-50 border border-stone-200 rounded-xl focus:border-brand-maroon focus:bg-white focus:outline-none transition-colors"
                  />
                  <button
                    type="button"
                    data-testid="toggle-reg-password-btn"
                    aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowRegPassword((prev) => !prev)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[40px] px-2.5 text-xs font-semibold text-stone-600 hover:text-brand-maroon rounded-lg"
                  >
                    {showRegPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 min-h-[44px] bg-brand-maroon hover:bg-brand-deepMaroon text-white font-medium text-xs rounded-xl tracking-wider uppercase transition-colors shadow-sm disabled:opacity-60 flex items-center justify-center gap-2"
              >
                <span>{loading ? 'Creating account...' : 'Create Account'}</span>
                <ArrowRightIcon className="w-3.5 h-3.5" />
              </button>
            </form>
          )}

          {/* Secondary Option: Continue with Google */}
          <div className="relative my-4">
            <div className="absolute inset-0 flex items-center" aria-hidden="true">
              <div className="w-full border-t border-stone-200" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-3 text-stone-600 font-medium tracking-wider">
                Or continue with
              </span>
            </div>
          </div>

          <button
            type="button"
            data-testid="google-signin-btn"
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full py-3 px-4 min-h-[44px] border border-stone-300 hover:border-stone-400 bg-white text-stone-700 font-medium text-xs rounded-xl tracking-wider transition-colors shadow-sm flex items-center justify-center gap-3 disabled:opacity-60"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
              />
            </svg>
            <span>{loading ? 'Connecting to Google...' : 'Continue with Google'}</span>
          </button>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-stone-100">
            <div className="flex items-center justify-between text-xs text-stone-600">
              <span>New to NAVA Creations?</span>
              <Link
                href={`/register?redirect=${encodeURIComponent(redirectUrl)}`}
                prefetch={true}
                className="text-brand-maroon font-semibold hover:underline"
              >
                Join Atelier Account
              </Link>
            </div>
            <div className="mt-2 pt-2 border-t border-stone-100 text-center">
              <Link
                href="/admin/login"
                data-testid="studio-team-login-link"
                className="inline-flex items-center justify-center min-h-[44px] px-2 text-xs text-stone-600 hover:text-brand-maroon underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-maroon rounded"
              >
                Studio team? Sign in here
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
