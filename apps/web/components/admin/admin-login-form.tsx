'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { LockIcon, ArrowRightIcon, AlertCircleIcon, CheckIcon } from '@/components/icons';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { sanitizeRedirectPath } from '@/lib/redirect-utils';

interface AdminLoginFormProps {
  initialNext: string | null;
  showTokenTab: boolean;
}

export function AdminLoginForm({ initialNext, showTokenTab }: AdminLoginFormProps) {
  const [authMode, setAuthMode] = useState<'credentials' | 'token'>('credentials');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');
  const [requires2fa, setRequires2fa] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const effectiveMode = showTokenTab ? authMode : 'credentials';

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    const cleanEmail = email.trim().toLowerCase();

    try {
      // Primary: Authenticate via Supabase Auth when configured
      if (effectiveMode === 'credentials' && isSupabaseConfigured()) {
        const supabase = createClient();
        const { data, error: signInError } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password: password,
        });

        if (signInError) {
          throw new Error(signInError.message);
        }

        if (data?.session) {
          const authRes = await fetch('/api/admin/auth', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: cleanEmail, password, next: initialNext }),
          }).catch(() => null);
          const authData = authRes ? await authRes.json().catch(() => ({})) : {};
          const target = sanitizeRedirectPath(authData.redirectTo ?? initialNext, '/admin');

          setSuccess(true);
          setTimeout(() => {
            window.location.href = target;
          }, 200);
          return;
        }
      }

      const payload =
        effectiveMode === 'credentials' && cleanEmail
          ? {
              email: cleanEmail,
              password,
              next: initialNext,
              ...(requires2fa && totpCode.trim()
                ? totpCode.trim().toUpperCase().startsWith('NAVA-')
                  ? { recoveryCode: totpCode.trim() }
                  : { totpCode: totpCode.trim() }
                : {}),
            }
          : { token: (token || password).trim(), next: initialNext };

      const res = await fetch('/api/admin/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed');
      }

      if (data.requires2fa) {
        setRequires2fa(true);
        setLoading(false);
        return;
      }

      const target = data.mustChangePassword
        ? '/admin/security?forcePasswordChange=1'
        : sanitizeRedirectPath(data.redirectTo, '/admin');

      setSuccess(true);
      setTimeout(() => {
        window.location.href = target;
      }, 200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-900 flex flex-col justify-center py-12 sm:px-6 lg:px-8 text-white">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <div className="w-14 h-14 rounded-2xl bg-brand-deepMaroon border border-brand-gold/40 flex items-center justify-center text-brand-lightGold mx-auto mb-4 shadow-lg">
          <LockIcon className="w-7 h-7" />
        </div>
        <span className="font-serif text-2xl tracking-[0.2em] font-semibold text-white block">
          NAVA
        </span>
        <span className="text-xs uppercase tracking-widest text-brand-lightGold block font-medium">
          Studio Administration Portal
        </span>
        <p className="mt-2 text-xs text-stone-400">
          Private back-office interface for Bangalore store managers and inventory operators.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4 sm:px-0">
        <div className="bg-stone-800/90 border border-stone-700/80 py-8 px-6 sm:px-10 rounded-xl shadow-2xl backdrop-blur-sm space-y-6">
          {showTokenTab && (
            <div className="flex border-b border-stone-700 pb-2 gap-4 text-xs">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('credentials');
                  setError(null);
                }}
                className={`pb-1 font-medium transition-colors border-b-2 ${
                  effectiveMode === 'credentials'
                    ? 'border-brand-gold text-brand-lightGold'
                    : 'border-transparent text-stone-400 hover:text-stone-200'
                }`}
              >
                Email &amp; Password
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('token');
                  setError(null);
                }}
                className={`pb-1 font-medium transition-colors border-b-2 ${
                  effectiveMode === 'token'
                    ? 'border-brand-gold text-brand-lightGold'
                    : 'border-transparent text-stone-400 hover:text-stone-200'
                }`}
              >
                Auth Token
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 bg-red-950/80 border border-red-800 text-red-200 rounded text-xs flex items-center gap-2">
              <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-3 bg-emerald-950/80 border border-emerald-800 text-emerald-200 rounded text-xs flex items-center gap-2">
              <CheckIcon className="w-4 h-4 flex-shrink-0" />
              <span>Session authenticated! Redirecting to studio overview...</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            {effectiveMode === 'credentials' ? (
              <>
                <div>
                  <label
                    htmlFor="admin-login-email"
                    className="block text-xs font-semibold text-stone-300 mb-1.5 uppercase tracking-wider"
                  >
                    Admin Email
                  </label>
                  <input
                    id="admin-login-email"
                    type="email"
                    required={!showTokenTab}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="studio@navacreations.com"
                    className="w-full px-4 py-2.5 bg-stone-900 border border-stone-700 rounded-lg text-xs text-white placeholder-stone-500 focus:outline-none focus:border-brand-gold"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-login-password"
                    className="block text-xs font-semibold text-stone-300 mb-1.5 uppercase tracking-wider"
                  >
                    Admin Password
                  </label>
                  <input
                    id="admin-login-password"
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full px-4 py-2.5 bg-stone-900 border border-stone-700 rounded-lg text-xs text-white placeholder-stone-500 focus:outline-none focus:border-brand-gold"
                  />
                </div>

                {requires2fa && (
                  <div>
                    <label
                      htmlFor="admin-login-totp"
                      className="block text-xs font-semibold text-brand-lightGold mb-1.5 uppercase tracking-wider"
                    >
                      Authenticator or Recovery Code
                    </label>
                    <input
                      id="admin-login-totp"
                      type="text"
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="6-digit code or NAVA-XXXX-XXXX"
                      data-testid="admin-login-totp-input"
                      className="w-full px-4 py-2.5 bg-stone-900 border border-brand-gold rounded-lg text-xs text-white placeholder-stone-500 focus:outline-none font-mono"
                    />
                  </div>
                )}
              </>
            ) : (
              <div>
                <label
                  htmlFor="admin-login-token"
                  className="block text-xs font-semibold text-stone-300 mb-1.5 uppercase tracking-wider"
                >
                  Administrative Secret Key / Token
                </label>
                <input
                  id="admin-login-token"
                  type="password"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Enter administrative token"
                  className="w-full px-4 py-2.5 bg-stone-900 border border-stone-700 rounded-lg text-xs text-white placeholder-stone-500 focus:outline-none focus:border-brand-gold font-mono"
                />
                <span className="text-xs text-stone-400 block mt-1">
                  Bootstrap or isolated test-runner token authentication
                </span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || success}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 min-h-[44px] bg-brand-maroon hover:bg-brand-deepMaroon text-white rounded-lg text-xs font-semibold tracking-wider uppercase transition-all shadow disabled:opacity-40"
            >
              <span>{loading ? 'Verifying session...' : 'Authenticate Studio Session'}</span>
              <ArrowRightIcon className="w-4 h-4" />
            </button>
          </form>

          <div className="pt-2 border-t border-stone-700 text-center">
            <Link
              href="/"
              className="text-xs text-stone-400 hover:text-white transition-colors"
            >
              &larr; Return to Customer Storefront
            </Link>
          </div>
        </div>

        <div className="mt-6 text-center text-xs text-stone-400">
          Studio Access Governance &bull; Zero Public Registration
        </div>
      </div>
    </div>
  );
}
