import React from 'react';
import Link from 'next/link';
import { prisma } from '@nava/db';
import { ShieldCheckIcon, AlertCircleIcon, ExternalLinkIcon } from '@/components/admin-icons';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { getImageStorageStatus } from '@/lib/image-storage';
import { formatIndianDateTime } from '@/lib/format-utils';
import { AdminSystemStorageTest } from '@/components/admin/admin-system-storage-test';

export const dynamic = 'force-dynamic';

export default async function AdminSystemPage() {
  const session = await requireAdminPageSession();
  const isDbConfigured = Boolean(
    process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('placeholder')
  );
  const mediaStatus = getImageStorageStatus();
  const emailConfigured = Boolean(process.env.RESEND_API_KEY);
  const whatsappConfigured = Boolean(
    process.env.WHATSAPP_API_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
  );

  let dbLatencyMs: number | null = null;
  let dbReachable = false;
  let lastCronAt: string | null = null;
  let waitingPayments = 0;
  let unreadAlerts = 0;

  if (isDbConfigured) {
    try {
      const t0 = Date.now();
      await prisma.$queryRaw`SELECT 1`;
      dbLatencyMs = Date.now() - t0;
      dbReachable = true;

      const [lastCron, waitingCount, unreadCount] = await Promise.all([
        prisma.auditLog.findFirst({
          where: { action: { in: ['CRON_RESERVATION_SWEEP', 'CRON_DAILY_SUMMARY'] } },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true, action: true },
        }),
        prisma.order.count({
          where: {
            paymentState: { in: ['under_review', 'paid_late', 'amount_mismatch'] },
            isTestOrder: false,
          },
        }),
        prisma.adminNotification.count({ where: { isRead: false, isTest: false } }),
      ]);
      lastCronAt = lastCron ? `${lastCron.action} at ${formatIndianDateTime(lastCron.createdAt)}` : null;
      waitingPayments = waitingCount;
      unreadAlerts = unreadCount;
    } catch {
      dbReachable = false;
    }
  }

  const uptimeSeconds = Math.floor(process.uptime());

  return (
    <div className="space-y-6 max-w-4xl text-[13px]">
      <div>
        <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
          System Diagnostics &amp; Health
        </h1>
        <p className="text-[13px] text-stone-700 mt-1">
          Live database latency, cron status, queue backlog, storage adapter, and provider configuration.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-6 space-y-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800 border-b border-stone-100 pb-2">
          Live Infrastructure Probes
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
          <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-stone-900">Process Liveness</span>
              <span className="px-2 py-0.5 rounded text-xs font-semibold bg-emerald-100 text-emerald-900">
                Uptime: {uptimeSeconds}s
              </span>
            </div>
            <p className="text-stone-700 text-xs">
              Next.js runtime is active.
            </p>
            <Link
              href="/api/health/liveness"
              target="_blank"
              className="text-brand-maroon hover:underline inline-flex items-center gap-1 font-medium text-xs pt-1"
            >
              <span>Query /api/health/liveness</span>
              <ExternalLinkIcon className="w-3 h-3" />
            </Link>
          </div>

          <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-stone-900">PostgreSQL Connectivity</span>
              <span
                className={`px-2 py-0.5 rounded text-xs font-semibold ${
                  dbReachable ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-900'
                }`}
              >
                {dbReachable ? `Connected (${dbLatencyMs}ms)` : 'Unreachable'}
              </span>
            </div>
            <p className="text-stone-700 text-xs">
              Measured via live SELECT 1 probe.
            </p>
            <Link
              href="/api/health/readiness"
              target="_blank"
              className="text-brand-maroon hover:underline inline-flex items-center gap-1 font-medium text-xs pt-1"
            >
              <span>Query /api/health/readiness</span>
              <ExternalLinkIcon className="w-3 h-3" />
            </Link>
          </div>
        </div>

        <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-800 border-b border-stone-100 pb-2 pt-2">
          Operational Subsystems
        </h2>

        <div className="space-y-3 text-[13px]">
          <div className="flex items-center justify-between p-3 bg-stone-50 rounded border border-stone-200">
            <div className="flex items-center gap-2.5">
              {lastCronAt ? (
                <ShieldCheckIcon className="w-4 h-4 text-emerald-700" />
              ) : (
                <AlertCircleIcon className="w-4 h-4 text-amber-700" />
              )}
              <span className="font-medium text-stone-900">Last Cron Run</span>
            </div>
            <span className="text-stone-800">{lastCronAt || 'No cron execution recorded yet'}</span>
          </div>

          <div className="flex items-center justify-between p-3 bg-stone-50 rounded border border-stone-200">
            <div className="flex items-center gap-2.5">
              <ShieldCheckIcon className="w-4 h-4 text-stone-700" />
              <span className="font-medium text-stone-900">Queue Backlog</span>
            </div>
            <span className="text-stone-800">
              {waitingPayments} waiting payments &bull; {unreadAlerts} unread owner alerts
            </span>
          </div>

          <div className="p-3 bg-stone-50 rounded border border-stone-200">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheckIcon
                  className={`w-4 h-4 ${
                    mediaStatus.configured ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                />
                <div>
                  <span className="font-medium text-stone-900 block">Image Storage</span>
                  <span className="text-xs text-stone-600 block">{mediaStatus.label}</span>
                </div>
              </div>
              <span className="text-stone-800" data-testid="system-image-storage-status">
                {mediaStatus.adapter === 's3' ? 'Cloudflare R2 / S3 storage' : 'Local staging storage'} ({mediaStatus.configured ? 'Active' : 'Not configured'})
              </span>
            </div>
            <AdminSystemStorageTest canTest={session.role === 'SUPER_ADMIN'} />
          </div>

          <div className="flex items-center justify-between p-3 bg-stone-50 rounded border border-stone-200">
            <div className="flex items-center gap-2.5">
              <ShieldCheckIcon
                className={`w-4 h-4 ${emailConfigured ? 'text-emerald-700' : 'text-amber-700'}`}
              />
              <span className="font-medium text-stone-900">Email Provider</span>
            </div>
            <span className="text-stone-800">{emailConfigured ? 'Configured' : 'Not configured'}</span>
          </div>

          <div className="flex items-center justify-between p-3 bg-stone-50 rounded border border-stone-200">
            <div className="flex items-center gap-2.5">
              <ShieldCheckIcon
                className={`w-4 h-4 ${whatsappConfigured ? 'text-emerald-700' : 'text-amber-700'}`}
              />
              <span className="font-medium text-stone-900">WhatsApp Utility Provider</span>
            </div>
            <span className="text-stone-800">{whatsappConfigured ? 'Configured' : 'Not configured'}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
