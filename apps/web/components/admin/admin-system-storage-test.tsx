'use client';

import React, { useState } from 'react';
import { RefreshCwIcon, ShieldCheckIcon, AlertCircleIcon } from '@/components/admin-icons';

interface ProbeStep {
  step: string;
  passed: boolean;
  detail: string;
}

interface ProbeResponse {
  success: boolean;
  target: string;
  adapter: string;
  steps: ProbeStep[];
  testedAt: string;
  error?: string;
}

export function AdminSystemStorageTest({ canTest }: { canTest: boolean }) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ProbeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!canTest) {
    return null;
  }

  const handleTest = async () => {
    setTesting(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch('/api/admin/system/test-storage', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as ProbeResponse;
      if (!res.ok) {
        setError(data.error || `Storage probe failed (HTTP ${res.status}).`);
        return;
      }
      setResult(data);
    } catch {
      setError('Storage network failure: unable to reach the storage health endpoint.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="mt-3 p-3.5 rounded-lg bg-white border border-stone-200 space-y-3" data-testid="storage-health-probe-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold text-stone-900 text-xs">Isolated Storage Write &amp; Delete Probe</p>
          <p className="text-xs text-stone-600">
            Studio Owner only. Writes a unique temporary object to an isolated test destination, verifies read-back, deletes it, and logs an audit entry.
          </p>
        </div>
        <button
          type="button"
          data-testid="test-storage-connection-btn"
          disabled={testing}
          onClick={handleTest}
          className="min-h-[44px] px-4 py-2 rounded-lg bg-brand-maroon hover:bg-brand-deepMaroon text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
        >
          {testing && <RefreshCwIcon className="w-3.5 h-3.5 animate-spin" />}
          <span>{testing ? 'Testing Storage...' : 'Test Storage Connection'}</span>
        </button>
      </div>

      {error && (
        <div
          data-testid="storage-probe-error"
          role="alert"
          className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-xs flex items-center gap-2"
        >
          <AlertCircleIcon className="w-4 h-4 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div
          data-testid="storage-probe-success"
          className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs space-y-1.5"
        >
          <div className="flex items-center gap-2 font-semibold">
            <ShieldCheckIcon className="w-4 h-4 text-emerald-700" />
            <span>Storage probe verified cleanly against {result.target}</span>
          </div>
          <ul className="space-y-1 pl-5 list-disc text-emerald-900">
            {result.steps.map((s) => (
              <li key={s.step}>{s.detail}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
