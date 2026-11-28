'use client';

import React, { useEffect, useState } from 'react';
import { formatIndianDate } from '@/lib/format-utils';
import { humanizeRole } from '@/lib/human-labels';

interface SessionRow {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export function AdminSecurityClient({
  mustChangePassword: initialMustChange,
  role,
}: {
  mustChangePassword: boolean;
  role: string;
}) {
  const [mustChange, setMustChange] = useState(initialMustChange);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [recoveryRemaining, setRecoveryRemaining] = useState(0);
  const [require2faForApprovers, setRequire2faForApprovers] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [setupToken, setSetupToken] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    try {
      const [sRes, tRes] = await Promise.all([
        fetch('/api/admin/sessions', { cache: 'no-store' }),
        fetch('/api/admin/2fa', { cache: 'no-store' }),
      ]);
      if (sRes.ok) {
        const sData = await sRes.json();
        setSessions(sData.sessions || []);
      }
      if (tRes.ok) {
        const tData = await tRes.json();
        setTotpEnabled(Boolean(tData.totpEnabled));
        setRecoveryRemaining(tData.recoveryCodesRemaining || 0);
        setRequire2faForApprovers(Boolean(tData.require2faForApprovers));
      }
    } catch {
      // Ignore transient error
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch('/api/admin/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Failed to update password.');
      return;
    }
    setMustChange(false);
    setCurrentPassword('');
    setNewPassword('');
    setMessage('Password updated successfully.');
  };

  const handleStart2fa = async () => {
    setError(null);
    const res = await fetch('/api/admin/2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'setup' }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not start 2FA setup.');
      return;
    }
    setQrDataUrl(data.qrDataUrl);
    setManualSecret(data.manualSecret);
    setSetupToken(data.setupToken);
  };

  const handleEnable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const res = await fetch('/api/admin/2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'enable', setupToken, totpCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Invalid 2FA verification code.');
      return;
    }
    setRecoveryCodes(data.recoveryCodes || []);
    setQrDataUrl(null);
    setManualSecret(null);
    setSetupToken(null);
    setTotpCode('');
    setMessage('Two-factor authentication is now enabled. Save your recovery codes.');
    await loadAll();
  };

  const handleDisable2fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (reauthPassword) {
      const rRes = await fetch('/api/admin/reauth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: reauthPassword, totpCode: disableCode }),
      });
      if (!rRes.ok) {
        const rd = await rRes.json().catch(() => ({}));
        setError(rd.error || 'Password re-authentication failed.');
        return;
      }
    }
    const res = await fetch('/api/admin/2fa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'disable', totpCode: disableCode }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || 'Could not disable 2FA.');
      return;
    }
    setDisableCode('');
    setReauthPassword('');
    setMessage('Two-factor authentication disabled.');
    await loadAll();
  };

  const handleRevokeSession = async (sessionId?: string) => {
    const url = sessionId ? `/api/admin/sessions?sessionId=${encodeURIComponent(sessionId)}` : '/api/admin/sessions?scope=all';
    const res = await fetch(url, { method: 'DELETE' });
    const data = await res.json().catch(() => ({}));
    if (data.revokedAll || data.signedOutCurrent) {
      window.location.href = '/admin/login';
      return;
    }
    await loadAll();
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
          Account Security, 2FA &amp; Active Sessions
        </h1>
        <p className="text-sm text-stone-600 mt-1">
          Role: {humanizeRole(role)} · Manage your password, authenticator 2FA, and signed-in devices.
        </p>
      </div>

      {mustChange && (
        <div role="alert" data-testid="force-password-change-banner" className="p-4 rounded-xl border-2 border-amber-400 bg-amber-50 text-stone-900 text-sm font-medium">
          Your account is using a temporary password. Please set a new personal password below before continuing.
        </div>
      )}

      {error && (
        <div role="alert" className="p-3.5 rounded-xl border border-rose-300 bg-rose-50 text-rose-800 text-sm">
          {error}
        </div>
      )}

      {message && (
        <div className="p-3.5 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-800 text-sm">
          {message}
        </div>
      )}

      {/* Change Password */}
      <form onSubmit={handleChangePassword} className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800">
          Change Password
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current Password"
            data-testid="security-current-pw"
            className="px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px]"
          />
          <input
            type="password"
            required
            minLength={10}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New Password (min 10 characters)"
            data-testid="security-new-pw"
            className="px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px]"
          />
        </div>
        <button
          type="submit"
          data-testid="security-save-pw-btn"
          className="px-4 py-2.5 min-h-[44px] bg-stone-900 hover:bg-stone-800 text-white text-sm font-semibold rounded-lg"
        >
          Update Password
        </button>
      </form>

      {/* Two-Factor Authentication */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800">
              Two-Factor Authentication (Authenticator App)
            </h2>
            <p className="text-xs text-stone-600 mt-0.5">
              {require2faForApprovers
                ? 'Studio policy requires 2FA before approving payments.'
                : 'Recommended for Studio Owner and Store Manager accounts.'}
            </p>
          </div>
          <span className={`px-2.5 py-1 rounded text-xs font-semibold ${totpEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-stone-100 text-stone-700'}`}>
            {totpEnabled ? `Enabled (${recoveryRemaining} recovery codes left)` : 'Disabled'}
          </span>
        </div>

        {!totpEnabled && !qrDataUrl && (
          <button
            type="button"
            onClick={handleStart2fa}
            data-testid="2fa-start-setup-btn"
            className="px-4 py-2.5 min-h-[44px] bg-brand-maroon hover:bg-brand-deepMaroon text-white text-sm font-semibold rounded-lg"
          >
            Set Up Authenticator App
          </button>
        )}

        {qrDataUrl && (
          <form onSubmit={handleEnable2fa} className="space-y-4 pt-2 border-t border-stone-100">
            <p className="text-sm text-stone-700">
              Scan this QR code with Google Authenticator, 1Password, or Authy, then enter the 6-digit code below.
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrDataUrl} alt="2FA QR Code" className="w-44 h-44 border border-stone-200 rounded-lg bg-white p-2" />
            {manualSecret && (
              <p className="text-xs text-stone-600 font-mono break-all">
                Manual setup key: {manualSecret}
              </p>
            )}
            <div className="flex flex-wrap gap-3 items-center">
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6}"
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="6-digit code"
                data-testid="2fa-verify-code-input"
                className="px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px] w-44 font-mono"
              />
              <button
                type="submit"
                data-testid="2fa-enable-submit-btn"
                className="px-4 py-2.5 min-h-[44px] bg-brand-maroon text-white text-sm font-semibold rounded-lg"
              >
                Verify &amp; Enable 2FA
              </button>
            </div>
          </form>
        )}

        {recoveryCodes && (
          <div data-testid="2fa-recovery-codes-box" className="p-4 rounded-xl border-2 border-amber-400 bg-amber-50 space-y-2">
            <p className="text-sm font-semibold text-stone-900">
              One-Time Recovery Codes (Shown Once Only)
            </p>
            <div className="grid grid-cols-2 gap-2 font-mono text-xs text-stone-900">
              {recoveryCodes.map((c) => (
                <code key={c} className="bg-white p-1.5 rounded border border-amber-200">{c}</code>
              ))}
            </div>
          </div>
        )}

        {totpEnabled && (
          <form onSubmit={handleDisable2fa} className="pt-3 border-t border-stone-100 flex flex-wrap gap-3 items-center">
            <input
              type="password"
              required
              value={reauthPassword}
              onChange={(e) => setReauthPassword(e.target.value)}
              placeholder="Current Password"
              className="px-3 py-2.5 border border-stone-300 rounded-lg text-sm min-h-[44px]"
            />
            <input
              type="text"
              required
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value)}
              placeholder="6-digit code or recovery code"
              className="px-3 py-2.5 border border-stone-300 rounded-lg text-sm min-h-[44px]"
            />
            <button
              type="submit"
              className="px-4 py-2.5 min-h-[44px] border border-rose-300 text-rose-800 rounded-lg text-sm font-semibold hover:bg-rose-50"
            >
              Disable 2FA
            </button>
          </form>
        )}
      </div>

      {/* Active Sessions */}
      <div className="bg-white rounded-xl border border-stone-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800">
            Active Sessions ({sessions.length})
          </h2>
          <button
            type="button"
            onClick={() => handleRevokeSession()}
            data-testid="sign-out-everywhere-btn"
            className="px-3.5 py-2 min-h-[44px] border border-rose-300 text-rose-800 rounded-lg text-xs font-semibold hover:bg-rose-50"
          >
            Sign Out Everywhere
          </button>
        </div>

        <div className="space-y-2">
          {sessions.map((s) => (
            <div key={s.id} className="p-3 rounded-lg border border-stone-200 bg-stone-50 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5">
                <div className="font-semibold text-stone-900">
                  {s.isCurrent ? 'Current Device' : 'Other Device'} · IP {s.ipAddress || 'Unknown'}
                </div>
                <div className="text-stone-600 break-all">{s.userAgent || 'Browser session'}</div>
                <div className="text-stone-500">
                  Last active: {formatIndianDate(s.lastSeenAt)} · Expires: {formatIndianDate(s.expiresAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRevokeSession(s.id)}
                className="px-3 py-2 min-h-[44px] border border-stone-300 rounded text-xs font-medium text-stone-800 hover:bg-white"
              >
                {s.isCurrent ? 'Sign Out This Device' : 'Revoke'}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
