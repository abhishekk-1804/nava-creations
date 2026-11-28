'use client';

import React, { useEffect, useState } from 'react';
import { formatIndianDateTime } from '@/lib/format-utils';
import { humanizeAuditEntity } from '@/lib/human-labels';
import { AdminResponsiveTable, TruncatedCell } from '@/components/admin/admin-responsive-table';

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
  'Payment',
  'Order',
  'Refund',
  'ReturnRequest',
  'Quote',
  'Enquiry',
  'PRODUCT',
  'CATEGORY',
  'COLLECTION',
  'STUDIO_SETTINGS',
  'STOREFRONT_CONTENT',
  'STAFF_USER',
  'USER_SECURITY',
  'PRODUCT_REVIEW',
  'Customer',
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
          className="text-base sm:text-[13px] border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 min-h-[44px]"
        >
          {ENTITY_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt === 'ALL' ? 'All Areas' : humanizeAuditEntity(opt)}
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
          className="text-base sm:text-[13px] border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 min-h-[44px]"
        />

        <input
          type="date"
          aria-label="From date (IST)"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          className="text-base sm:text-[13px] border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 min-h-[44px]"
        />

        <input
          type="date"
          aria-label="To date (IST)"
          value={dateTo}
          onChange={(e) => {
            setDateTo(e.target.value);
            setPage(1);
          }}
          className="text-base sm:text-[13px] border border-stone-300 rounded-lg px-3 py-2 bg-white text-stone-900 min-h-[44px]"
        />
      </div>

      <AdminResponsiveTable
        tableId="admin-audit"
        caption="Studio audit activity trail"
        rows={logs}
        getRowId={(r) => r.id}
        loading={loading}
        loadingText="Loading audit logs..."
        emptyText="No audit entries found."
        tableTestId="admin-audit-table"
        columns={[
          {
            key: 'timestamp',
            header: 'Timestamp (IST)',
            priority: 'primary',
            locked: true,
            stickyLeft: true,
            cellClassName: 'whitespace-nowrap text-stone-700',
            renderCell: (row) => formatIndianDateTime(row.createdAt),
          },
          {
            key: 'person',
            header: 'Person',
            priority: 'primary',
            cellClassName: 'font-medium text-stone-900',
            renderCell: (row) => (
              <TruncatedCell text={row.actorLabel || 'System'} maxWidthClass="max-w-[130px]" />
            ),
            renderExpanderValue: (row) => row.actorLabel || 'System',
          },
          {
            key: 'summary',
            header: 'Activity Summary',
            priority: 'primary',
            cellClassName: 'text-stone-900 min-w-0',
            renderCell: (row) => {
              const summaryText = row.sentence || row.action;
              return (
                <div className="space-y-2 min-w-0">
                  <TruncatedCell text={summaryText} maxWidthClass="max-w-[200px] 2xl:max-w-[320px]" />
                  {expandedId === row.id && (
                    <pre className="p-3 rounded bg-stone-50 border border-stone-200 text-xs font-mono text-stone-800 whitespace-pre-wrap break-all overflow-x-auto max-w-md">
                      {JSON.stringify({ oldValues: row.oldValues, newValues: row.newValues }, null, 2)}
                    </pre>
                  )}
                </div>
              );
            },
            renderExpanderValue: (row) => row.sentence || row.action,
          },
          {
            key: 'area',
            header: 'Area',
            priority: 'secondary',
            cellClassName: 'text-xs font-medium text-stone-700',
            renderCell: (row) => (
              <TruncatedCell text={humanizeAuditEntity(row.entity)} maxWidthClass="max-w-[130px]" />
            ),
            renderExpanderValue: (row) => humanizeAuditEntity(row.entity),
          },
          {
            key: 'details',
            header: 'Details',
            priority: 'primary',
            locked: true,
            alignRight: true,
            cellClassName: 'whitespace-nowrap',
            renderCell: (row) => (
              <button
                type="button"
                data-testid="audit-expand-btn"
                onClick={() => setExpandedId(expandedId === row.id ? null : row.id)}
                className="text-xs font-semibold text-brand-maroon hover:underline px-2 py-1"
              >
                {expandedId === row.id ? 'Hide' : 'Details'}
              </button>
            ),
          },
        ]}
      />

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
