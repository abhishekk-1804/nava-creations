'use client';

import React, { useState } from 'react';
import Link from 'next/link';

export function AdminDangerZoneClient() {
  const [identifier, setIdentifier] = useState('');
  const [reason, setReason] = useState('');
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [reauthPassword, setReauthPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAnonymize = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      if (reauthPassword) {
        const reauthRes = await fetch('/api/admin/reauth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: reauthPassword }),
        });
        if (!reauthRes.ok) {
          const rd = await reauthRes.json().catch(() => ({}));
          throw new Error(rd.error || 'Password re-authentication failed.');
        }
      }

      const res = await fetch(
        `/api/admin/customers/${encodeURIComponent(identifier.trim())}/anonymize`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            reason: reason.trim(),
            confirmPhrase: confirmPhrase.trim(),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Anonymization failed.');
      }
      setResult(data.message || 'Customer personal data anonymized.');
      setIdentifier('');
      setReason('');
      setConfirmPhrase('');
      setReauthPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium text-rose-900">
          Danger Zone
        </h1>
        <p className="text-sm text-stone-600 mt-1">
          Irreversible administrative actions. Studio Owner role, password re-entry, typed confirmation, and an audit reason are mandatory.
        </p>
      </div>

      <form
        onSubmit={handleAnonymize}
        className="bg-white rounded-xl border-2 border-rose-200 p-6 shadow-sm space-y-4"
      >
        <h2 className="text-sm font-semibold uppercase tracking-wider text-rose-900">
          Anonymize Customer Personal Data (DPDP Erasure)
        </h2>
        <p className="text-xs text-stone-600">
          Permanently scrubs name, email, phone, and saved addresses while preserving accounting and order history.
        </p>

        {error && (
          <div role="alert" className="p-3 bg-rose-50 border border-rose-300 text-rose-800 rounded text-sm">
            {error}
          </div>
        )}
        {result && (
          <div
            data-testid="admin-anonymize-result"
            className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 rounded text-sm"
          >
            {result}
          </div>
        )}

        <div className="space-y-3">
          <input
            type="text"
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Customer Email or User ID"
            data-testid="admin-anonymize-input"
            className="w-full px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px]"
          />
          <input
            type="text"
            required
            minLength={5}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Mandatory audit reason (e.g. Verified DPDP erasure request)"
            data-testid="admin-anonymize-reason"
            className="w-full px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px]"
          />
          <input
            type="text"
            required
            value={confirmPhrase}
            onChange={(e) => setConfirmPhrase(e.target.value)}
            placeholder='Type ANONYMIZE to confirm'
            data-testid="admin-anonymize-confirm"
            className="w-full px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px] font-mono"
          />
          <input
            type="password"
            value={reauthPassword}
            onChange={(e) => setReauthPassword(e.target.value)}
            placeholder="Confirm your Studio Owner password"
            data-testid="admin-anonymize-password"
            className="w-full px-3 py-2.5 border border-stone-300 rounded-lg text-base sm:text-sm min-h-[44px]"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          data-testid="admin-anonymize-btn"
          className="px-5 py-2.5 min-h-[44px] bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold rounded-lg disabled:opacity-50"
        >
          {loading ? 'Anonymizing...' : 'Permanently Anonymize Customer'}
        </button>
      </form>

      <div className="bg-stone-50 rounded-xl border border-stone-200 p-5 text-sm text-stone-700 space-y-2">
        <strong className="text-stone-900 block">Permanent Product Deletion</strong>
        <p>
          To prevent accidental catalog loss, permanent product deletion is located inside the Danger Zone section on each individual product&apos;s Edit page.
        </p>
        <Link href="/admin/products" className="text-brand-maroon font-semibold hover:underline inline-block">
          Go to Products Catalogue &rarr;
        </Link>
      </div>
    </div>
  );
}
