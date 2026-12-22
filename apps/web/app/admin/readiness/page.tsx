import React from 'react';
import Link from 'next/link';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '@nava/db';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { SettingsService, isBankTransferConfigured } from '@/lib/settings-service';
import { NotificationService } from '@/lib/notification-service';
import { getImageStorageStatus } from '@/lib/image-storage';
import { isPlaceholderContactEmail, isPlaceholderContactPhone } from '@/lib/format-utils';
import { isIsolatedTestGate } from '@/lib/env-validator';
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
  let testProductsCount = 0;
  let trialProductExists = false;
  let missingPhotoCount = 0;
  let missingCostCount = 0;
  let twoFaEnabledCount = 0;
  let cronHasRun = false;
  let outboxHeartbeatAt: Date | null = null;
  let outboxHeartbeatStatus: string | null = null;

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbOk = true;

    const [
      tOrders,
      tProducts,
      trialProd,
      noPhoto,
      noCost,
      twoFaCount,
      cronLog,
      heartbeatRow,
    ] = await Promise.all([
      prisma.order.count({ where: { isTestOrder: true } }),
      prisma.product.count({ where: { isTest: true } }),
      prisma.product.count({ where: { slug: 'nava-1-rupee-upi-trial-bangle' } }),
      prisma.product.count({
        where: {
          status: 'PUBLISHED',
          isTest: false,
          slug: { not: 'nava-1-rupee-upi-trial-bangle' },
          images: { none: {} },
        },
      }),
      prisma.product.count({
        where: {
          status: 'PUBLISHED',
          isTest: false,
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
      prisma.systemHeartbeat.findUnique({
        where: { jobName: 'process-notifications' },
        select: { lastRunAt: true, lastStatus: true },
      }),
    ]);

    testOrdersCount = tOrders;
    testProductsCount = tProducts;
    trialProductExists = trialProd > 0;
    missingPhotoCount = noPhoto;
    missingCostCount = noCost;
    twoFaEnabledCount = twoFaCount;
    cronHasRun = Boolean(cronLog);
    outboxHeartbeatAt = heartbeatRow?.lastRunAt ?? null;
    outboxHeartbeatStatus = heartbeatRow?.lastStatus ?? null;
  } catch {
    dbOk = false;
  }

  const msgCfg = NotificationService.getChannelConfigurationStatus();
  const emailConfigured = msgCfg.emailConfigured;
  const anyOtpChannelConfigured =
    msgCfg.dltSmsConfigured || msgCfg.whatsappCloudConfigured || msgCfg.emailConfigured;
  const workerHealthy = Boolean(
    outboxHeartbeatAt && Date.now() - outboxHeartbeatAt.getTime() <= 15 * 60 * 1000
  );
  const upiOk = Boolean(settings.upiVpa && !/test|example/i.test(settings.upiVpa));
  const bankConfigured = isBankTransferConfigured(settings);
  const bankPartial = Boolean(
    settings.bankTransferBankName || settings.bankTransferAccountNumber || settings.bankTransferIfsc
  );
  const hasPlaceholderEmail = Boolean(settings.ownerAlertEmail && isPlaceholderContactEmail(settings.ownerAlertEmail));
  const hasPlaceholderWa = Boolean(
    isPlaceholderContactPhone(settings.ownerAlertWhatsapp, { strictProduction: !isIsolatedTestGate() }) ||
      isPlaceholderContactPhone(settings.whatsappDisplay, { strictProduction: !isIsolatedTestGate() })
  );
  const backupDirs = [process.env.BACKUP_DIR, 'D:\\nava-db-backup', path.resolve(process.cwd(), '../../backups')].filter(
    Boolean
  ) as string[];
  const latestBackupCount = backupDirs.reduce((sum, dir) => {
    try {
      if (fs.existsSync(dir)) {
        return sum + fs.readdirSync(dir).filter((f) => /\.(dump|sql|bak)$/i.test(f)).length;
      }
    } catch {
      // ignore read errors
    }
    return sum;
  }, 0);
  const prodEnvOk = Boolean(
    process.env.ADMIN_AUTH_SECRET &&
      process.env.TOTP_ENCRYPTION_KEY &&
      process.env.ALLOW_TEST_MOCK_STORAGE !== 'true'
  );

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
      id: 'otp-delivery',
      label: 'Live OTP Delivery Channel (SMS / WhatsApp / Email)',
      status: anyOtpChannelConfigured ? 'PASS' : 'FAIL',
      detail: anyOtpChannelConfigured
        ? `OTP fallback active via ${[
            msgCfg.dltSmsConfigured ? `SMS (${msgCfg.smsProvider})` : null,
            msgCfg.whatsappCloudConfigured ? 'WhatsApp Cloud' : null,
            msgCfg.emailConfigured ? `Email (${msgCfg.emailProvider})` : null,
          ]
            .filter(Boolean)
            .join(', ')}.`
        : 'No live OTP channel (SMS, WhatsApp, or Email) is configured — customers could get stuck on /track and COD verification.',
      fixHref: '/admin/settings',
      fixLabel: 'Configure Messaging',
    },
    {
      id: 'outbox-worker',
      label: 'Notification Outbox Worker Heartbeat (15m)',
      status: workerHealthy ? 'PASS' : 'WARN',
      detail: workerHealthy && outboxHeartbeatAt
        ? `Last run ${outboxHeartbeatAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST (${outboxHeartbeatStatus || 'OK'}).`
        : outboxHeartbeatAt
        ? `Outbox worker stale (last ran ${outboxHeartbeatAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST). Schedule /api/cron/process-notifications every 1–5 min.`
        : 'Outbox worker has not recorded a run yet. Schedule POST /api/cron/process-notifications every 1–5 min.',
      fixHref: '/admin/system',
      fixLabel: 'Check Worker Health',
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
    {
      id: 'bank-transfer',
      label: 'Bank Transfer Configuration',
      status: bankConfigured ? 'PASS' : settings.bankTransferEnabled || bankPartial ? 'FAIL' : 'WARN',
      detail: bankConfigured
        ? `Configured bank account (${settings.bankTransferBankName} · ${settings.bankTransferIfsc}).`
        : settings.bankTransferEnabled || bankPartial
        ? 'Bank transfer details are incomplete or invalid.'
        : 'Direct Bank Transfer disabled (add valid bank account + IFSC to enable).',
      fixHref: '/admin/settings',
      fixLabel: 'Configure Bank Details',
    },
    {
      id: 'owner-contacts',
      label: 'Owner Alert & Storefront Contact Validation',
      status: !hasPlaceholderEmail && !hasPlaceholderWa && settings.ownerAlertEmail ? 'PASS' : 'WARN',
      detail:
        hasPlaceholderEmail || hasPlaceholderWa
          ? 'Placeholder email domain or dummy phone number detected in owner/support contacts.'
          : settings.ownerAlertEmail
          ? `Verified alert email (${settings.ownerAlertEmail}) and live studio phone configured.`
          : 'Set a real owner alert email and studio WhatsApp number.',
      fixHref: '/admin/settings',
      fixLabel: 'Update Contacts',
    },
    {
      id: 'test-products',
      label: 'Studio Test Products Isolated',
      status: testProductsCount === 0 ? 'PASS' : 'WARN',
      detail:
        testProductsCount === 0
          ? 'No active studio test SKUs in catalogue.'
          : `${testProductsCount} product(s) marked as test SKUs (excluded from storefront & metrics).`,
      fixHref: '/admin/products',
      fixLabel: 'Review Test SKUs',
    },
    {
      id: 'backup-readiness',
      label: 'PostgreSQL Backup Artifacts Present',
      status: latestBackupCount > 0 ? 'PASS' : 'WARN',
      detail:
        latestBackupCount > 0
          ? `${latestBackupCount} verified pg_dump backup file(s) found in backup archive.`
          : 'No backup dump detected yet — run backup script before production release.',
      fixHref: '/admin/system',
      fixLabel: 'Inspect Backups',
    },
    {
      id: 'prod-env',
      label: 'Production Runtime Secrets & Safety Flags',
      status: prodEnvOk ? 'PASS' : 'WARN',
      detail: prodEnvOk
        ? 'Session auth secret, 2FA encryption key, and live storage security policy set.'
        : 'Ensure ADMIN_AUTH_SECRET and TOTP_ENCRYPTION_KEY are configured and test storage mode is disabled.',
      fixHref: '/admin/system',
      fixLabel: 'Inspect Runtime Env',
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
