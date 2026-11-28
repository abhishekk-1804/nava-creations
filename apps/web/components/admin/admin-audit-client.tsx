'use client';

import React, { useEffect, useState } from 'react';
import { formatIndianDateTime } from '@/lib/format-utils';
import { humanizeAuditEntity } from '@/lib/human-labels';

interface AuditRow {
  id: string;
  entity: string;
  entityId: string;
  action: string;
  actorLabel?: string;
  sentence?: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  createdAt: string;
}

const ENTITY_OPTIONS = [
  'ALL',
  'ORDER_PAYMENT',
  'Order',
  'STUDIO_SETTINGS',
  'PRODUCT_REVIEW',
  'ORDER_NOTIFICATION',
  'NOTIFICATION_PREFERENCE',
];

export default function AdminAuditClient({ actorRole = 'STORE_MANAGER' }: { actorRole?: string }) {
  const [logs, setLogs] = useState<AuditRow[]>([]);
  const [mode, setMode] = useState<'admin' | 'funnel'>('admin');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [personFilter, setPersonFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({
      mode,
      page: String(page),
      limit: '25',
    });
    if (entityFilter !== 'ALL') params.set('entity', entityFilter);
    if (personFilter.trim()) params.set('person', personFilter.trim());
    if (dateFrom) params.set('dateFrom', dateFrom);
    if (dateTo) params.set('dateTo', dateTo);

    fetch(`/api/admin/audit?${params.toString()}`, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.logs) {
          setLogs(data.logs);
          setTotalPages(data.totalPages || 1);
        }
      })
      .finally(() => setLoading(false));
  }, [mode, entityFilter, personFilter, dateFrom, dateTo, page]);

  const csvUrl = `/api/admin/audit?mode=${mode}&format=csv${entityFilter !== 'ALL' ? `&entity=${encodeURIComponent(entityFilter)}` : ''}`;

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-6xl text-[13px]">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
            Studio Audit &amp; Activity Log
          </h1>
          <p className="text-[13px] text-stone-700 mt-1">
            Human-readable activity log of payment approvals, store status changes, settings, and security events.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setMode('admin');
              setPage(1);
            }}
            className={`px-3 py-2 rounded-lg text-xs font-semibold min-h-[40px] border ${
              mode === 'admin'
                ? 'bg-brand-maroon text-white border-brand-maroon'
                : 'bg-white text-stone-800 border-stone-300'
            }`}
          >
            Admin Activity
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('funnel');
              setPage(1);
            }}
            className={`px-3 py-2 rounded-lg text-xs font-semibold min-h-[40px] border ${
              mode === 'funnel'
                ? 'bg-brand-maroon text-white border-brand-maroon'
                : 'bg-white text-stone-800 border-stone-300'
            }`}
          >
            Storefront Funnel Events
          </button>
          {actorRole === 'SUPER_ADMIN' && (
            <a
              href={csvUrl}
              data-testid="audit-export-csv-btn"
              className="px-3 py-2 rounded-lg text-xs font-semibold min-h-[40px] inline-flex items-center bg-white border border-stone-300 text-stone-800 hover:bg-stone-50"
            >
              Export CSV
            </a>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-white p-4 rounded-xl border border-stone-200">
        <select
          aria-label="Filter audit logs by area"
          data-testid="audit-entity-filter"
          value={entityFilter}
          onChange={(e) => {
            setEntityFilter(e.target.value);
            setPage(1);
          }}
          className="text-[13px] border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 min-h-[40px]"
        >
          {ENTITY_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt === 'ALL' ? 'All Areas' : opt}
            </option>
          ))}
        </select>

        <input
          type="search"
          aria-label="Filter by person or role"
          placeholder="Filter by person / role..."
          value={personFilter}
          onChange={(e) => {
            setPersonFilter(e.target.value);
            setPage(1);
          }}
          className="text-[13px] border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 min-h-[40px]"
        />

        <input
          type="date"
          aria-label="From date (IST)"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          className="text-[13px] border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 min-h-[40px]"
        />

        <input
          type="date"
          aria-label="To date (IST)"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setPage(1);
          }}
          className="text-[13px] border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 min-h-[40px]"
        />
      </div>

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-[13px] text-stone-700">Loading audit logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-[13px] text-stone-700">No audit entries found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[13px] border-collapse" data-testid="admin-audit-table">
              <thead>
                <tr className="bg-stone-50 text-stone-800 font-semibold border-b border-stone-200">
                  <th className="p-3.5">Timestamp (IST)</th>
                  <th className="p-3.5">Person</th>
                  <th className="p-3.5">Activity Summary</th>
                  <th className="p-3.5">Area</th>
                  <th className="p-3.5 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-stone-800">
                {logs.map((row) => (
                  <React.Fragment key={row.id}>
                    <tr className="hover:bg-stone-50/70">
                      <td className="p-3.5 whitespace-nowrap text-stone-700">
                        {formatIndianDateTime(row.createdAt)}
                      </td>
                      <td className="p-3.5 whitespace-nowrap font-medium text-stone-900">
                        {row.actorLabel || 'System'}
                      </td>
                      <td className="p-3.5 text-stone-900">{row.sentence || row.action}</td>
                      <td className="p-3.5 whitespace-nowrap text-xs font-medium text-stone-700">
                        {humanizeAuditEntity(row.entity)}
                      </td>
                      <td className="p-3.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-testid="audit-expand-btn"
                          onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}
                          className="text-xs font-semibold text-brand-maroon hover:underline"
                        >
                          {expandedId === row.id ? 'Hide' : 'Details'}
                        </button>
                      </td>
                    </tr>
                    {expandedId === row.id && (
                      <tr className="bg-stone-50">
                        <td colSpan={5} className="p-4 text-xs font-mono text-stone-800 whitespace-pre-wrap">
                          {JSON.stringify({ oldValues: row.oldValues, newValues: row.newValues }, null, 2)}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between text-[13px] text-stone-700">
        <span>
          Page {page} of {totalPages}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1.5 rounded border border-stone-300 bg-white disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-3 py-1.5 rounded border border-stone-300 bg-white disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
