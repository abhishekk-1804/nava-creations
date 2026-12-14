'use client';

import React, { useEffect, useState } from 'react';

interface ProfileData {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  hasPassword: boolean;
  emailVerified: boolean;
  phoneVerified: boolean;
}

interface SessionItem {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export function AccountProfileView() {
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [nameInput, setNameInput] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [pRes, sRes] = await Promise.all([
        fetch('/api/account/profile', { cache: 'no-store' }),
        fetch('/api/account/sessions', { cache: 'no-store' }),
      ]);
      if (pRes.ok) {
        const pData = await pRes.json();
        if (pData.profile) {
          setProfile(pData.profile);
          setNameInput(pData.profile.name || '');
        }
      }
      if (sRes.ok) {
        const sData = await sRes.json();
        setSessions(Array.isArray(sData.sessions) ? sData.sessions : []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const res = await fetch('/api/account/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nameInput }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setMessage({ tone: 'ok', text: 'Profile name updated.' });
      await loadAll();
    } else {
      setMessage({ tone: 'err', text: data.error || 'Update failed.' });
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    const res = await fetch('/api/account/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setMessage({ tone: 'ok', text: data.message || 'Password changed cleanly.' });
      setCurrentPassword('');
      setNewPassword('');
      await loadAll();
    } else {
      setMessage({ tone: 'err', text: data.error || 'Password change failed.' });
    }
  };

  const handleSignOutAllDevices = async () => {
    setMessage(null);
    const res = await fetch('/api/account/sessions', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keepCurrent: false }),
    });
    if (res.ok) {
      window.location.assign('/login');
    }
  };

  return (
    <div className="space-y-6" data-testid="account-profile-page">
      <div className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6">
        <h1 className="font-serif text-2xl font-medium text-stone-900">Profile &amp; Security</h1>
        <p className="text-[13px] text-stone-600 mt-0.5">
          Manage your name, verified contact details, password, and active sessions.
        </p>
      </div>

      {message && (
        <div
          data-testid="profile-feedback-banner"
          className={`p-4 rounded-xl border text-[13px] ${
            message.tone === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {message.text}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center text-[13px] text-stone-500">
          Loading profile...
        </div>
      ) : (
        <>
          <form onSubmit={handleSaveName} className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 space-y-4 text-[13px]">
            <h2 className="font-serif text-lg font-medium text-stone-900">Personal Information</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="profile-name-input" className="block text-xs font-semibold text-stone-700 mb-1">
                  Full Name
                </label>
                <input
                  id="profile-name-input"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-stone-700 mb-1">Email &amp; Mobile</span>
                <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200 space-y-1 text-xs">
                  <div>
                    Email: {profile?.email || 'Not linked'}{' '}
                    {profile?.email && (
                      <span className="text-emerald-700 font-semibold">
                        ({profile.emailVerified ? 'Verified' : 'Unverified'})
                      </span>
                    )}
                  </div>
                  <div>
                    Mobile: {profile?.phone || 'Not linked'}{' '}
                    {profile?.phone && (
                      <span className="text-emerald-700 font-semibold">
                        ({profile.phoneVerified ? 'Verified' : 'Unverified'})
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
            <button
              type="submit"
              data-testid="save-profile-name-btn"
              className="min-h-[44px] px-5 py-2 bg-brand-maroon text-white rounded-xl font-semibold hover:bg-brand-deepMaroon"
            >
              Save Profile
            </button>
          </form>

          <form onSubmit={handleChangePassword} className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 space-y-4 text-[13px]">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-medium text-stone-900">Password</h2>
              <button
                type="button"
                onClick={() => setShowPw((p) => !p)}
                className="min-h-[40px] px-3 text-xs font-semibold text-brand-maroon"
              >
                {showPw ? 'Hide' : 'Show'}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {profile?.hasPassword && (
                <div>
                  <label htmlFor="profile-curr-pw" className="block text-xs font-semibold text-stone-700 mb-1">
                    Current Password
                  </label>
                  <input
                    id="profile-curr-pw"
                    type={showPw ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    data-testid="current-password-input"
                    className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
                  />
                </div>
              )}
              <div>
                <label htmlFor="profile-new-pw" className="block text-xs font-semibold text-stone-700 mb-1">
                  New Password (minimum 6 characters)
                </label>
                <input
                  id="profile-new-pw"
                  type={showPw ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={6}
                  data-testid="new-password-input"
                  className="w-full min-h-[44px] px-3.5 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl"
                />
              </div>
            </div>
            <button
              type="submit"
              data-testid="change-password-btn"
              className="min-h-[44px] px-5 py-2 bg-stone-900 text-white rounded-xl font-semibold hover:bg-stone-800"
            >
              Update Password &amp; Revoke Old Sessions
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 space-y-4 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-lg font-medium text-stone-900">
                  Active Devices ({sessions.length})
                </h2>
                <p className="text-xs text-stone-500">
                  Revoke every active session across phones and browsers immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={handleSignOutAllDevices}
                data-testid="sign-out-all-devices-btn"
                className="min-h-[44px] px-4 py-2 border border-rose-300 text-rose-700 hover:bg-rose-50 rounded-xl font-semibold"
              >
                Sign out of all devices
              </button>
            </div>
            <div className="divide-y divide-stone-100">
              {sessions.map((s) => (
                <div key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-medium text-stone-900 truncate max-w-md">
                      {s.userAgent || 'Browser Session'} {s.isCurrent ? '(Current Device)' : ''}
                    </div>
                    <div className="text-stone-500">
                      Started {new Date(s.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 font-semibold">
                    Active
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
