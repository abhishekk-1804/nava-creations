import React from 'react';
import Link from 'next/link';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { SettingsService } from '@/lib/settings-service';
import { getImageStorageStatus } from '@/lib/image-storage';
import { humanizeRole } from '@/lib/human-labels';
import { ShieldCheckIcon, AlertCircleIcon } from '@/components/admin-icons';

export const dynamic = 'force-dynamic';

type CheckStatus = 'PASS' | 'WARN' | 'FAIL';

interface ReadinessCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  fixHref: string;
  fixLabel: string;
}

export default async function AdminReadinessPage() {
  await requireAdminPageSession();
  const settings = await SettingsService.getSettings();
  const storage = getImageStorageStatus();

  let dbOk = false;
  let testOrdersCount = 0;
  let trialProductExists = false;
  let missingPhotoCount = 0;
  let missingCostCount = 0;
  let twoFaEnabledCount = 0;
  let cronHasRun = false;

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbOk = true;

    const [
      tOrders,
      trialProd,
      noPhoto,
      noCost,
      twoFaCount,
      cronLog,
    ] = await Promise.all([
      prisma.order.count({ where: { isTestOrder: true } }),
      prisma.product.count({ where: { slug: 'nava-1-rupee-upi-trial-bangle' } }),
      prisma.product.count({
        where: {
          status: 'PUBLISHED',
          slug: { not: 'nava-1-rupee-upi-trial-bangle' },
          images: { none: {} },
        },
      }),
      prisma.product.count({
        where: {
          status: 'PUBLISHED',
          slug: { not: 'nava-1-rupee-upi-trial-bangle' },
          costPricePaise: null,
        },
      }),
      prisma.user.count({
        where: {
          role: 'SUPER_ADMIN',
          totpEnabled: true,
        },
      }),
      prisma.auditLog.findFirst({
        where: { action: { in: ['CRON_RESERVATION_SWEEP', 'CRON_DAILY_SUMMARY'] } },
        select: { id: true },
      }),
    ]);

    testOrdersCount = tOrders;
    trialProductExists = trialProd > 0;
    missingPhotoCount = noPhoto;
    missingCostCount = noCost;
    twoFaEnabledCount = twoFaCount;
    cronHasRun = Boolean(cronLog);
  } catch {
    dbOk = false;
  }

  const emailConfigured = Boolean(process.env.RESEND_API_KEY);
  const upiOk = Boolean(settings.upiVpa && !/test|example/i.test(settings.upiVpa));

  const checks: ReadinessCheck[] = [
    {
      id: 'db',
      label: 'PostgreSQL Database Connectivity',
      status: dbOk ? 'PASS' : 'FAIL',
      detail: dbOk ? 'Live database connection verified.' : 'Database unreachable.',
      fixHref: '/admin/system',
      fixLabel: 'Check System Health',
    },
    {
      id: 'upi',
      label: 'Merchant UPI VPA & Confirmation',
      status: upiOk && settings.isMerchantConfirmed ? 'PASS' : upiOk ? 'WARN' : 'FAIL',
      detail:
        upiOk && settings.isMerchantConfirmed
          ? `Confirmed VPA: ${settings.upiVpa}`
          : upiOk
          ? 'UPI VPA set, but live merchant confirmation is pending.'
          : 'Configure a valid merchant UPI VPA.',
      fixHref: '/admin/settings',
      fixLabel: 'Update Payment Settings',
    },
    {
      id: 'storage',
      label: 'Production Image Storage (R2 / S3)',
      status: storage.configured && storage.adapter === 's3' ? 'PASS' : 'WARN',
      detail:
        storage.configured && storage.adapter === 's3'
          ? 'Cloudflare R2 / S3 storage configured.'
          : storage.configured
          ? 'Using local staging storage instead of production R2 / S3 storage.'
          : 'Production image storage (R2 / S3) is not configured.',
      fixHref: '/admin/system',
      fixLabel: 'Review Storage Config',
    },
    {
      id: 'alerts',
      label: 'Owner Alert Channels (Email / WhatsApp)',
      status: emailConfigured && settings.ownerAlertEmail ? 'PASS' : 'WARN',
      detail:
        emailConfigured && settings.ownerAlertEmail
          ? `Owner alerts active (${settings.ownerAlertEmail}).`
          : 'Email provider or ownerAlertEmail not configured.',
      fixHref: '/admin/settings',
      fixLabel: 'Configure Alerts',
    },
    {
      id: '2fa',
      label: 'Owner 2FA (TOTP) Enabled',
      status: twoFaEnabledCount > 0 ? 'PASS' : 'WARN',
      detail:
        twoFaEnabledCount > 0
          ? `${twoFaEnabledCount} ${humanizeRole('SUPER_ADMIN')} account(s) protected by 2FA.`
          : `Enable 2FA on your ${humanizeRole('SUPER_ADMIN')} account before launch.`,
      fixHref: '/admin/security',
      fixLabel: 'Enable 2FA',
    },
    {
      id: 'trial-product',
      label: '₹1 Verification Product Removed',
      status: trialProductExists ? 'WARN' : 'PASS',
      detail: trialProductExists
        ? 'nava-1-rupee-upi-trial-bangle is still in the database (hidden from /shop & sitemap).'
        : 'No ₹1 trial product in catalog.',
      fixHref: '/admin/products',
      fixLabel: 'Review Products',
    },
    {
      id: 'test-orders',
      label: 'Test Orders Tagged / Cleaned',
      status: testOrdersCount === 0 ? 'PASS' : 'WARN',
      detail:
        testOrdersCount === 0
          ? 'No test orders flagged.'
          : `${testOrdersCount} order(s) flagged as test orders.`,
      fixHref: '/admin/orders',
      fixLabel: 'Review Orders',
    },
    {
      id: 'photos',
      label: 'Published Products Have Photos',
      status: missingPhotoCount === 0 ? 'PASS' : 'FAIL',
      detail:
        missingPhotoCount === 0
          ? 'All published products have at least one photo.'
          : `${missingPhotoCount} published product(s) missing photos.`,
      fixHref: '/admin/products',
      fixLabel: 'Add Product Photos',
    },
    {
      id: 'costs',
      label: 'Product Cost Prices Recorded',
      status: missingCostCount === 0 ? 'PASS' : 'WARN',
      detail:
        missingCostCount === 0
          ? 'All published products have cost prices for margin tracking.'
          : `${missingCostCount} published product(s) missing cost price.`,
      fixHref: '/admin/products',
      fixLabel: 'Update Product Costs',
    },
    {
      id: 'cron',
      label: 'Scheduled Cron Sweeps Active',
      status: cronHasRun ? 'PASS' : 'WARN',
      detail: cronHasRun
        ? 'Cron execution recorded in audit logs.'
        : 'No cron sweep recorded yet.',
      fixHref: '/admin/system',
      fixLabel: 'Check Cron Status',
    },
  ];

  const passCount = checks.filter((c) => c.status === 'PASS').length;
  const scorePct = Math.round((passCount / checks.length) * 100);
  const topFixes = checks.filter((c) => c.status !== 'PASS').slice(0, 3);

  return (
    <div className="space-y-6 max-w-5xl text-[13px]" data-testid="admin-readiness-page">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-900">
            Go-Live Readiness Checklist
          </h1>
          <p className="text-[13px] text-stone-700 mt-1">
            Live verification of payment safety, storage, security, and test-data hygiene before opening to customers.
          </p>
        </div>
        <div
          data-testid="readiness-score-badge"
          className="px-4 py-2.5 rounded-xl bg-white border border-stone-200 shadow-sm text-center"
        >
          <span className="text-xs text-stone-600 block">Readiness Score</span>
          <span className="text-2xl font-serif font-bold text-brand-maroon">{scorePct}%</span>
        </div>
      </div>

      {topFixes.length > 0 && (
        <div
          data-testid="readiness-top-fixes"
          className="bg-amber-50 border border-amber-200 rounded-xl p-5 space-y-3"
        >
          <h2 className="text-sm font-semibold text-amber-950">Top {topFixes.length} Recommended Fixes</h2>
          <div className="space-y-2">
            {topFixes.map((fix) => (
              <div
                key={fix.id}
                className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-lg border border-amber-200"
              >
                <div>
                  <span className="font-semibold text-stone-900">{fix.label}: </span>
                  <span className="text-stone-700">{fix.detail}</span>
                </div>
                <Link
                  href={fix.fixHref}
                  className="px-3 py-1.5 rounded-lg bg-brand-maroon text-white text-xs font-semibold hover:bg-brand-deepMaroon"
                >
                  {fix.fixLabel}
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm divide-y divide-stone-100">
        {checks.map((c) => (
          <div key={c.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              {c.status === 'PASS' ? (
                <ShieldCheckIcon className="w-5 h-5 text-emerald-700 flex-shrink-0 mt-0.5" />
              ) : (
                <AlertCircleIcon
                  className={`w-5 h-5 flex-shrink-0 mt-0.5 ${
                    c.status === 'FAIL' ? 'text-rose-700' : 'text-amber-700'
                  }`}
                />
              )}
              <div>
                <div className="font-semibold text-stone-900">{c.label}</div>
                <div className="text-xs text-stone-700 mt-0.5">{c.detail}</div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span
                className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                  c.status === 'PASS'
                    ? 'bg-emerald-100 text-emerald-900'
                    : c.status === 'FAIL'
                    ? 'bg-rose-100 text-rose-900'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {c.status}
              </span>
              {c.status !== 'PASS' && (
                <Link href={c.fixHref} className="text-xs font-semibold text-brand-maroon hover:underline">
                  {c.fixLabel} &rarr;
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
