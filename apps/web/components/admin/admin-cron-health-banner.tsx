'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { formatIndianDateTime } from '@/lib/format-utils';

export function AdminCronHealthBanner() {
  const [health, setHealth] = useState<{
    healthy?: boolean;
    stale?: boolean;
    lastRunAt?: string | null;
    releasedCount?: number;
    message?: string;
  } | null>(null);

  useEffect(() => {
    fetch('/api/admin/cron/health', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setHealth(data);
      })
      .catch(() => {});
  }, []);

  if (!health) {
    return null;
  }

  const isHealthy = health.healthy && !health.stale;

  return (
    <div
      data-testid="admin-cron-health-banner"
      className={`rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
        isHealthy
          ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
          : 'bg-amber-50 border-amber-300 text-amber-950'
      }`}
    >
      <div className="space-y-0.5">
        <span className="font-semibold block">
          Reservation Expiry Cron: {isHealthy ? 'Healthy' : 'Attention Required (Stale or Never Run)'}
        </span>
        <span className="text-stone-700 block">
          {health.lastRunAt
            ? `Last release sweep: ${formatIndianDateTime(health.lastRunAt)}`
            : 'No reservation-release run logged yet — schedule /api/cron/release-reservations every 5 minutes.'}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Link
          href="/admin/payments"
          className="px-3 py-1.5 bg-white border border-stone-300 rounded-lg font-semibold text-stone-800 hover:bg-stone-50"
        >
          Payment Review Queue
        </Link>
        <Link
          href="/admin/audit"
          className="px-3 py-1.5 bg-stone-900 text-white rounded-lg font-semibold hover:bg-stone-800"
        >
          Audit Logs
        </Link>
      </div>
    </div>
  );
}
