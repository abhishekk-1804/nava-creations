'use client';

import React, { useEffect, useState } from 'react';
import { formatIndianDateTime } from '@/lib/format-utils';

interface AuditRow {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  userId?: string | null;
  newValues?: Record<string, unknown> | null;
  createdAt: string;
}

const ENTITY_OPTIONS = [
  'ALL',
  'ORDER_PAYMENT',
  'PRODUCT_REVIEW',
  'ORDER_NOTIFICATION',
  'NOTIFICATION_PREFERENCE',
  'FUNNEL_EVENT',
];

export default function AdminAuditClient() {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const qs = entityFilter !== 'ALL' ? `?entity=${encodeURIComponent(entityFilter)}` : '';
    fetch(`/api/admin/audit${qs}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.logs) setLogs(data.logs);
      })
      .finally(() => setLoading(false));
  }, [entityFilter]);

  return (
    <div className="p-6 sm:p-8 space-y-6 max-w-6xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
            Studio Audit &amp; Activity Log
          </h1>
          <p className="text-xs text-stone-600 mt-1">
            Inspect authoritative payment approvals, moderation actions, notification dispatches, and security events.
          </p>
        </div>

        <select
          aria-label="Filter audit logs by entity"
          data-testid="audit-entity-filter"
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-800 min-h-[40px]"
        >
          {ENTITY_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt === 'ALL' ? 'All Event Types' : opt}
            </option>
          ))}
        </select>
      </div>

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-stone-600">Loading audit logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-xs text-stone-600">No audit entries found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse" data-testid="admin-audit-table">
              <thead>
                <tr className="bg-stone-50 text-stone-700 font-semibold border-b border-stone-200">
                  <th className="p-3.5">Timestamp (IST)</th>
                  <th className="p-3.5">Entity</th>
                  <th className="p-3.5">Action</th>
                  <th className="p-3.5">Reference ID</th>
                  <th className="p-3.5">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-stone-700">
                {logs.map((row) => (
                  <tr key={row.id} className="hover:bg-stone-50/70">
                    <td className="p-3.5 whitespace-nowrap text-stone-600">
                      {formatIndianDateTime(row.createdAt)}
                    </td>
                    <td className="p-3.5 whitespace-nowrap font-semibold text-stone-900">
                      {row.entity}
                    </td>
                    <td className="p-3.5 whitespace-nowrap font-mono text-brand-maroon">
                      {row.action}
                    </td>
                    <td className="p-3.5 whitespace-nowrap font-mono text-stone-600">
                      {row.entityId}
                    </td>
                    <td className="p-3.5 max-w-md truncate font-mono text-xs text-stone-600">
                      {row.newValues ? JSON.stringify(row.newValues).slice(0, 110) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
