import React from 'react';
import Link from 'next/link';
import { CatalogService } from '@/lib/catalog-service';
import { AnalyticsService } from '@/lib/analytics-service';
import { OwnerDashboardService } from '@/lib/owner-dashboard-service';
import { SettingsService } from '@/lib/settings-service';
import { ExecutiveAnalytics } from '@/components/admin/executive-analytics';
import { AdminCronHealthBanner } from '@/components/admin/admin-cron-health-banner';
import { requireAdminPageSession } from '@/lib/admin-page-guard';
import { humanizeProductStatus, humanizeRole } from '@/lib/human-labels';
import { formatActorSummary } from '@/lib/activity-allowlist';
import {
  PackageIcon,
  LayersIcon,
  TagIcon,
  PlusIcon,
  AlertCircleIcon,
  CheckIcon,
} from '@/components/admin-icons';

export const dynamic = 'force-dynamic';

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams?: Promise<{ includeTestOrders?: string }>;
}) {
  const session = await requireAdminPageSession();
  const params = searchParams ? await searchParams : {};
  const includeTestOrders =
    params.includeTestOrders === '1' || params.includeTestOrders === 'true';

  const [commandCenter, analytics, productsResult, categories, collections, settings] = await Promise.all([
    OwnerDashboardService.getCommandCenterData({ includeTestOrders }),
    AnalyticsService.getExecutiveAnalytics({ includeTestOrders }),
    CatalogService.getPublishedProducts({ limit: 50 }),
    CatalogService.getCategories(),
    CatalogService.getPublishedCollections(),
    SettingsService.getSettings(),
  ]);

  const isManager = session.role === 'SUPER_ADMIN' || session.role === 'STORE_MANAGER';
  const canViewOrdersAndPayments = isManager || session.role === 'ORDER_OPERATOR';
  const canViewCatalog = isManager || session.role === 'CATALOG_EDITOR';
  const canEditContent = (settings.contentEditorRoles || ['SUPER_ADMIN', 'STORE_MANAGER']).includes(session.role);
  const canViewFinancials = isManager;

  const { needsAttention, deliveryHealth, todaySnapshot, recentActivity } = commandCenter;
  const vpaChangedRecently = Boolean(
    settings.vpaChangedAt &&
      Date.now() - new Date(settings.vpaChangedAt).getTime() <= 72 * 60 * 60 * 1000
  );

  const products = productsResult.items;
  const lowStockItems = products.filter((p) => {
    const totalStock = p.variants?.reduce((sum, v) => sum + (v.availableStock || 0), 0) || 0;
    return totalStock > 0 && totalStock <= 5;
  });

  const outOfStockItems = products.filter((p) => {
    const totalStock = p.variants?.reduce((sum, v) => sum + (v.availableStock || 0), 0) || 0;
    return totalStock === 0;
  });

  return (
    <div className="space-y-8 sm:space-y-10">
      {vpaChangedRecently && settings.vpaChangedAt && (
        <div
          role="alert"
          data-testid="vpa-changed-banner"
          className="p-4 rounded-xl border-2 border-rose-500 bg-rose-50 text-rose-950 flex flex-wrap items-center justify-between gap-3 shadow-sm"
        >
          <div className="space-y-0.5 text-sm">
            <strong className="block font-semibold">
              Payment details changed on{' '}
              {new Date(settings.vpaChangedAt).toLocaleString('en-IN', {
                timeZone: 'Asia/Kolkata',
                dateStyle: 'medium',
                timeStyle: 'short',
              })}{' '}
              IST
            </strong>
            <span className="text-xs text-rose-800">
              Live merchant confirmation was automatically cleared. Please verify and re-confirm in Studio Settings before accepting UPI orders.
            </span>
          </div>
          <Link
            href="/admin/settings"
            className="px-4 py-2 min-h-[44px] inline-flex items-center rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold"
          >
            Review Payment Settings
          </Link>
        </div>
      )}
      {/* Executive Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-stone-200 pb-5">
        <div>
          <span className="text-[11px] font-semibold tracking-wider text-brand-darkGold block mb-1">
            Studio Command Centre &bull; {humanizeRole(session.role)}
          </span>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-stone-900 tracking-tight">
            Studio Overview — Owner Dashboard
          </h1>
          <p className="text-xs text-stone-600 mt-1">
            Orders needing action, enquiries and quotes, low-stock alerts, packing queue, and recent studio activity.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {canViewFinancials && (
            <a
              href={includeTestOrders ? '/admin' : '/admin?includeTestOrders=1'}
              data-testid="dashboard-toggle-test-orders"
              className={`scroll-mt-24 inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] border rounded-lg text-xs font-semibold transition-colors shadow-xs ${
                includeTestOrders
                  ? 'border-amber-400 bg-amber-50 text-amber-900'
                  : 'border-stone-300 bg-white text-stone-700 hover:bg-stone-50'
              }`}
            >
              <span>{includeTestOrders ? 'Showing Test Orders' : 'Include Test Orders'}</span>
            </a>
          )}
          {canEditContent && (
            <Link
              href="/admin/settings"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] border border-stone-300 bg-white text-stone-800 rounded-lg text-xs font-semibold hover:bg-stone-50 transition-colors shadow-xs"
            >
              <span>Studio Settings</span>
            </Link>
          )}
          {canViewCatalog && (
            <Link
              href="/admin/products/new"
              data-testid="dashboard-add-product-btn"
              className="scroll-mt-24 inline-flex items-center gap-1.5 px-4 py-2 min-h-[44px] bg-brand-maroon text-white rounded-lg text-xs font-semibold hover:bg-brand-deepMaroon transition-colors shadow-xs"
            >
              <PlusIcon className="w-3.5 h-3.5" />
              <span>Add New Product</span>
            </Link>
          )}
        </div>
      </div>

      {/* 1. NEEDS ATTENTION NOW */}
      <section aria-labelledby="needs-attention-heading" className="space-y-3">
        <h2 id="needs-attention-heading" className="font-serif text-lg font-bold text-stone-900">
          Needs Attention Now
        </h2>
        <div
          data-testid="dashboard-needs-attention"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          {canViewOrdersAndPayments && (
            <Link
              href="/admin/payments"
              data-testid="attention-payments-card"
              className="bg-white p-5 rounded-xl border border-stone-200 hover:border-brand-maroon shadow-xs transition-all flex items-center justify-between min-h-[88px]"
            >
              <div>
                <span className="text-xs font-semibold text-stone-600 block">Orders Needing Payment Review</span>
                <span className="text-2xl font-bold text-stone-900 mt-1 block">
                  {needsAttention.paymentsPendingReview}
                </span>
                {needsAttention.paymentsOverdue > 0 && (
                  <span className="text-xs font-semibold text-red-700 mt-0.5 block">
                    {needsAttention.paymentsOverdue} approaching 24h cap
                  </span>
                )}
              </div>
              <span className="text-xs font-semibold text-brand-maroon">Review &rarr;</span>
            </Link>
          )}

          {canViewOrdersAndPayments && (
            <Link
              href="/admin/orders"
              data-testid="attention-orders-card"
              className="bg-white p-5 rounded-xl border border-stone-200 hover:border-brand-maroon shadow-xs transition-all flex items-center justify-between min-h-[88px]"
            >
              <div>
                <span className="text-xs font-semibold text-stone-600 block">Ready to Pack &amp; Ship</span>
                <span className="text-2xl font-bold text-stone-900 mt-1 block">
                  {needsAttention.readyToPackOrShip}
                </span>
                <span className="text-xs text-stone-600 mt-0.5 block">Verified &amp; COD orders</span>
              </div>
              <span className="text-xs font-semibold text-brand-maroon">Fulfil &rarr;</span>
            </Link>
          )}

          {canViewOrdersAndPayments && (
            <Link
              href="/admin/enquiries"
              data-testid="attention-enquiries-card"
              className="bg-white p-5 rounded-xl border border-stone-200 hover:border-brand-maroon shadow-xs transition-all flex items-center justify-between min-h-[88px]"
            >
              <div>
                <span className="text-xs font-semibold text-stone-600 block">New Enquiries &amp; Open Quotes</span>
                <span className="text-2xl font-bold text-stone-900 mt-1 block">
                  {needsAttention.newEnquiries + needsAttention.openQuotes}
                </span>
                <span className="text-xs text-stone-600 mt-0.5 block">
                  {needsAttention.newEnquiries} enquiries &bull; {needsAttention.openQuotes} quotes
                </span>
              </div>
              <span className="text-xs font-semibold text-brand-maroon">Open &rarr;</span>
            </Link>
          )}

          {canViewCatalog && (
            <Link
              href="/admin/inventory"
              data-testid="attention-lowstock-card"
              className="bg-white p-5 rounded-xl border border-stone-200 hover:border-brand-maroon shadow-xs transition-all flex items-center justify-between min-h-[88px]"
            >
              <div>
                <span className="text-xs font-semibold text-stone-600 block">Low-Stock Alerts</span>
                <span className="text-2xl font-bold text-stone-900 mt-1 block">
                  {needsAttention.lowStockVariants}
                </span>
                <span className="text-xs text-stone-600 mt-0.5 block">5 or fewer units available</span>
              </div>
              <span className="text-xs font-semibold text-brand-maroon">Adjust &rarr;</span>
            </Link>
          )}

          {canViewCatalog && (
            <Link
              href="/admin/reviews"
              data-testid="attention-reviews-card"
              className="bg-white p-5 rounded-xl border border-stone-200 hover:border-brand-maroon shadow-xs transition-all flex items-center justify-between min-h-[88px]"
            >
              <div>
                <span className="text-xs font-semibold text-stone-600 block">Hidden / Pending Reviews</span>
                <span className="text-2xl font-bold text-stone-900 mt-1 block">
                  {needsAttention.pendingReviews}
                </span>
                <span className="text-xs text-stone-600 mt-0.5 block">Moderation queue</span>
              </div>
              <span className="text-xs font-semibold text-brand-maroon">Moderate &rarr;</span>
            </Link>
          )}

          {isManager && (
            <Link
              href="/admin/system"
              data-testid="attention-cron-card"
              className={`p-5 rounded-xl border shadow-xs transition-all flex items-center justify-between min-h-[88px] ${
                needsAttention.cronIsStale
                  ? 'bg-amber-50 border-amber-300'
                  : 'bg-white border-stone-200 hover:border-brand-maroon'
              }`}
            >
              <div>
                <span className="text-xs font-semibold text-stone-700 block">Reservation Cron</span>
                <span className="text-sm font-bold text-stone-900 mt-1 block">
                  {needsAttention.cronLastRunAt
                    ? new Date(needsAttention.cronLastRunAt).toLocaleString('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        hour: '2-digit',
                        minute: '2-digit',
                        day: '2-digit',
                        month: 'short',
                      })
                    : 'No run recorded'}
                </span>
                <span className={`text-xs mt-0.5 block font-medium ${needsAttention.cronIsStale ? 'text-amber-800' : 'text-emerald-700'}`}>
                  {needsAttention.cronIsStale ? 'Stale (>1h since last run)' : 'Healthy'}
                </span>
              </div>
              <span className="text-xs font-semibold text-brand-maroon">System &rarr;</span>
            </Link>
          )}
        </div>
      </section>

      {/* 2. QUICK ACTIONS ROW (Role-aware) */}
      <section aria-labelledby="quick-actions-heading" className="space-y-3">
        <h2 id="quick-actions-heading" className="font-serif text-lg font-bold text-stone-900">
          Quick Actions
        </h2>
        <div
          data-testid="dashboard-quick-actions"
          className="flex flex-wrap gap-2.5"
        >
          {canViewCatalog && (
            <Link
              href="/admin/products/new"
              className="px-4 py-2.5 min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-brand-maroon text-white text-xs font-semibold hover:bg-brand-deepMaroon transition-colors shadow-2xs"
            >
              <PlusIcon className="w-3.5 h-3.5" />
              <span>Add New Product</span>
            </Link>
          )}
          {canViewOrdersAndPayments && (
            <Link
              href="/admin/payments"
              className="px-4 py-2.5 min-h-[44px] inline-flex items-center rounded-xl bg-white border border-stone-300 text-stone-800 text-xs font-semibold hover:border-brand-maroon transition-colors"
            >
              Review payments
            </Link>
          )}
          {canViewOrdersAndPayments && (
            <Link
              href="/admin/orders"
              className="px-4 py-2.5 min-h-[44px] inline-flex items-center rounded-xl bg-white border border-stone-300 text-stone-800 text-xs font-semibold hover:border-brand-maroon transition-colors"
            >
              Orders Queue
            </Link>
          )}
          {canViewOrdersAndPayments && (
            <Link
              href="/admin/enquiries"
              className="px-4 py-2.5 min-h-[44px] inline-flex items-center rounded-xl bg-white border border-stone-300 text-stone-800 text-xs font-semibold hover:border-brand-maroon transition-colors"
            >
              Open enquiries
            </Link>
          )}
          {canEditContent && (
            <Link
              href="/admin/content"
              className="px-4 py-2.5 min-h-[44px] inline-flex items-center rounded-xl bg-white border border-stone-300 text-stone-800 text-xs font-semibold hover:border-brand-maroon transition-colors"
            >
              Edit storefront content
            </Link>
          )}
          {canViewOrdersAndPayments && (
            <Link
              href="/admin/enquiries"
              className="px-4 py-2.5 min-h-[44px] inline-flex items-center rounded-xl bg-white border border-stone-300 text-stone-800 text-xs font-semibold hover:border-brand-maroon transition-colors"
            >
              Create quote
            </Link>
          )}
          {canViewOrdersAndPayments && (
            <Link
              href="/admin/orders"
              className="px-4 py-2.5 min-h-[44px] inline-flex items-center rounded-xl bg-white border border-stone-300 text-stone-800 text-xs font-semibold hover:border-brand-maroon transition-colors"
            >
              Print packing slips
            </Link>
          )}
        </div>
      </section>

      {/* 3. TODAY'S SNAPSHOT */}
      {canViewOrdersAndPayments && (
        <section
          aria-labelledby="today-snapshot-heading"
          data-testid="dashboard-today-snapshot"
          className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="today-snapshot-heading" className="font-serif text-lg font-bold text-stone-900">
              Today&apos;s Snapshot (IST)
            </h2>
            <span className="text-xs text-stone-600">
              {includeTestOrders ? 'Including test orders' : 'Excluding test orders'}
            </span>
          </div>

          {todaySnapshot.ordersToday === 0 && todaySnapshot.thisWeekRevenuePaise === 0 ? (
            <p data-testid="dashboard-snapshot-empty" className="text-xs text-stone-600 py-2">
              No verified orders recorded today or this week yet.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-brand-cream/40 border border-brand-sand">
                <span className="text-xs text-stone-600 font-medium block">Orders Today</span>
                <span className="text-2xl font-bold text-stone-900 mt-1 block">
                  {todaySnapshot.ordersToday}
                </span>
              </div>
              {canViewFinancials && (
                <>
                  <div className="p-4 rounded-xl bg-brand-cream/40 border border-brand-sand">
                    <span className="text-xs text-stone-600 font-medium block">Verified Revenue Today</span>
                    <span className="text-2xl font-bold text-brand-maroon mt-1 block">
                      ₹{(todaySnapshot.verifiedRevenueTodayPaise / 100).toLocaleString('en-IN')}
                    </span>
                  </div>
                  <div className="p-4 rounded-xl bg-brand-cream/40 border border-brand-sand">
                    <span className="text-xs text-stone-600 font-medium block">This Week vs Last Week</span>
                    <span className="text-lg font-bold text-stone-900 mt-1 block">
                      ₹{(todaySnapshot.thisWeekRevenuePaise / 100).toLocaleString('en-IN')}{' '}
                      <span className="text-xs font-normal text-stone-600">
                        vs ₹{(todaySnapshot.lastWeekRevenuePaise / 100).toLocaleString('en-IN')}
                      </span>
                    </span>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      )}

      {/* 3b. MESSAGE & EMAIL HEALTH (Hidden from CATALOG_EDITOR) */}
      {canViewOrdersAndPayments && (
        <section
          aria-labelledby="delivery-health-heading"
          data-testid="dashboard-delivery-health-card"
          className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-4 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="delivery-health-heading" className="font-serif text-lg font-bold text-stone-900">
                Message &amp; Email Health
              </h2>
              <p className="text-[13px] text-stone-600 mt-0.5">
                Live counts from today&apos;s customer receipts and studio alerts (IST).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/admin/orders"
                className="px-3.5 py-2 min-h-[44px] inline-flex items-center rounded-lg border border-stone-300 bg-white text-[13px] font-semibold text-stone-800 hover:border-brand-maroon transition-colors"
              >
                Review Orders
              </Link>
              {isManager && (
                <Link
                  href="/admin/settings?tab=alerts"
                  className="px-3.5 py-2 min-h-[44px] inline-flex items-center rounded-lg bg-brand-maroon text-white text-[13px] font-semibold hover:bg-brand-deepMaroon transition-colors"
                >
                  Alert Settings
                </Link>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-[13px]">
            <div className="p-4 rounded-xl bg-stone-50 border border-stone-200">
              <span className="text-stone-600 font-medium block">Sent Today</span>
              <span className="text-xl font-bold text-stone-900 mt-1 block">
                {deliveryHealth.sentToday}{' '}
                {deliveryHealth.sentToday === 1 ? 'message sent today' : 'messages sent today'}
              </span>
              {(deliveryHealth.capturedToday > 0 || deliveryHealth.skippedToday > 0) && (
                <span className="text-[13px] text-stone-600 mt-0.5 block">
                  {deliveryHealth.capturedToday > 0 ? `${deliveryHealth.capturedToday} captured in test mode` : ''}
                  {deliveryHealth.capturedToday > 0 && deliveryHealth.skippedToday > 0 ? ' · ' : ''}
                  {deliveryHealth.skippedToday > 0 ? `${deliveryHealth.skippedToday} skipped (not set up)` : ''}
                </span>
              )}
            </div>

            <div
              className={`p-4 rounded-xl border ${
                deliveryHealth.failedOrBouncedToday > 0
                  ? 'bg-red-50 border-red-200'
                  : 'bg-stone-50 border-stone-200'
              }`}
            >
              <span className="text-stone-700 font-medium block">Failed or Bounced</span>
              <span
                className={`text-xl font-bold mt-1 block ${
                  deliveryHealth.failedOrBouncedToday > 0 ? 'text-red-800' : 'text-stone-900'
                }`}
              >
                {deliveryHealth.failedOrBouncedToday > 0
                  ? `${deliveryHealth.failedOrBouncedToday} failed or bounced — review orders`
                  : '0 failed or bounced today'}
              </span>
              {deliveryHealth.pendingOutboxCount > 0 && (
                <span className="text-[13px] text-amber-800 mt-0.5 block font-medium">
                  {deliveryHealth.pendingOutboxCount} waiting to send
                </span>
              )}
            </div>

            <div
              className={`p-4 rounded-xl border ${
                deliveryHealth.outboxWorkerHealthy
                  ? 'bg-emerald-50/60 border-emerald-200'
                  : 'bg-amber-50/70 border-amber-200'
              }`}
            >
              <span className="text-stone-700 font-medium block">Background Delivery Check</span>
              <span
                className={`text-sm font-bold mt-1 block ${
                  deliveryHealth.outboxWorkerHealthy ? 'text-emerald-900' : 'text-amber-900'
                }`}
              >
                {deliveryHealth.outboxWorkerHealthy
                  ? 'Running normally'
                  : 'No recent run in the last 15 minutes'}
              </span>
              {deliveryHealth.outboxWorkerLastRunAt && (
                <span className="text-[13px] text-stone-600 mt-0.5 block">
                  Last run:{' '}
                  {new Date(deliveryHealth.outboxWorkerLastRunAt).toLocaleString('en-IN', {
                    timeZone: 'Asia/Kolkata',
                    hour: '2-digit',
                    minute: '2-digit',
                    day: '2-digit',
                    month: 'short',
                  })}{' '}
                  IST
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[13px]">
            <span
              className={`px-3 py-1 rounded-full border font-medium ${
                deliveryHealth.channels.emailConfigured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border-amber-200'
              }`}
            >
              Email: {deliveryHealth.channels.emailConfigured ? 'Ready' : 'Not configured'}
            </span>
            <span
              className={`px-3 py-1 rounded-full border font-medium ${
                deliveryHealth.channels.telegramConfigured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-amber-50 text-amber-900 border-amber-200'
              }`}
            >
              Telegram Alerts:{' '}
              {deliveryHealth.channels.telegramConfigured
                ? `Ready (${deliveryHealth.channels.telegramChatCount} chat${deliveryHealth.channels.telegramChatCount === 1 ? '' : 's'})`
                : 'Not configured'}
            </span>
            <span
              className={`px-3 py-1 rounded-full border font-medium ${
                deliveryHealth.channels.whatsappCloudConfigured
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-stone-100 text-stone-800 border-stone-300'
              }`}
            >
              WhatsApp: {deliveryHealth.channels.whatsappCloudConfigured ? 'Automated' : '1-tap manual'}
            </span>
          </div>
        </section>
      )}

      {/* 4. RECENT ACTIVITY */}
      <section
        aria-labelledby="recent-activity-heading"
        data-testid="dashboard-recent-activity"
        className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 space-y-3 shadow-xs"
      >
        <div className="flex items-center justify-between">
          <h2 id="recent-activity-heading" className="font-serif text-lg font-bold text-stone-900">
            Recent Activity
          </h2>
          {isManager && (
            <Link href="/admin/audit" className="text-xs font-semibold text-brand-maroon hover:underline">
              Full Audit Log &rarr;
            </Link>
          )}
        </div>
        {recentActivity.length === 0 ? (
          <p className="text-[13px] text-stone-600">No recent operational activity recorded yet.</p>
        ) : (
          <ul className="divide-y divide-stone-100 text-[13px]">
            {recentActivity.map((act) => (
              <li key={act.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div className="text-stone-800">
                  <span>{act.sentence}</span>
                  <span className="text-stone-600"> &bull; {formatActorSummary(act)}</span>
                </div>
                <span className="text-stone-600 whitespace-nowrap">
                  {new Date(act.createdAt).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Asia/Kolkata',
                  })}{' '}
                  IST
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Cron Health & Executive Analytics (Manager Roles) */}
      {isManager && <AdminCronHealthBanner />}
      {canViewFinancials && <ExecutiveAnalytics analytics={analytics} />}

      {/* Operational Catalog & Inventory Status Section */}
      {canViewCatalog && (
        <div className="space-y-6 pt-4 border-t border-stone-200/80">
        <div>
          <h2 className="font-serif text-xl font-bold text-stone-900">
            Catalogue &amp; Atelier Operations
          </h2>
          <p className="text-xs text-stone-600 mt-0.5">
            Real-time breakdown of published designs and stock alerts across Bengaluru ateliers.
          </p>
        </div>

        {/* Operational Metrics Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white p-5 rounded-xl border border-stone-200 shadow-sm">
            <div className="flex items-center justify-between text-stone-600 text-xs font-medium mb-3">
              <span>Catalogue Pieces</span>
              <PackageIcon className="w-4 h-4 text-brand-maroon" />
            </div>
            <div className="text-2xl font-bold text-stone-900">{products.length}</div>
            <span className="text-xs text-stone-600 mt-1 block">Active Published Pieces</span>
          </div>

          <div className="bg-white p-5 rounded-xl border border-stone-200 shadow-sm">
            <div className="flex items-center justify-between text-stone-600 text-xs font-medium mb-3">
              <span>Categories</span>
              <LayersIcon className="w-4 h-4 text-brand-darkGold" />
            </div>
            <div className="text-2xl font-bold text-stone-900">{categories.length}</div>
            <span className="text-xs text-stone-600 mt-1 block">Taxonomy Segments</span>
          </div>

          <div className="bg-white p-5 rounded-xl border border-stone-200 shadow-sm">
            <div className="flex items-center justify-between text-stone-600 text-xs font-medium mb-3">
              <span>Merchandising</span>
              <TagIcon className="w-4 h-4 text-emerald-700" />
            </div>
            <div className="text-2xl font-bold text-stone-900">{collections.length}</div>
            <span className="text-xs text-stone-600 mt-1 block">Curated Edits Published</span>
          </div>

          <div className="bg-white p-5 rounded-xl border border-stone-200 shadow-sm">
            <div className="flex items-center justify-between text-stone-600 text-xs font-medium mb-3">
              <span>Stock Alerts</span>
              <AlertCircleIcon className="w-4 h-4 text-amber-700" />
            </div>
            <div className="text-2xl font-bold text-stone-900">
              {lowStockItems.length + outOfStockItems.length}
            </div>
            <span className="text-xs text-amber-800 mt-1 block font-medium">
              {lowStockItems.length} Low &bull; {outOfStockItems.length} Sold Out
            </span>
          </div>
        </div>

      {/* Stock Alerts Notice */}
      {(lowStockItems.length > 0 || outOfStockItems.length > 0) && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-5">
          <div className="flex items-center gap-2 mb-3">
            <AlertCircleIcon className="w-5 h-5 text-amber-700" />
            <h3 className="text-sm font-semibold text-amber-900">
              Inventory Attention Required
            </h3>
          </div>
          <ul className="divide-y divide-amber-200/60 text-xs text-amber-800">
            {outOfStockItems.map((p) => (
              <li key={p.id} className="py-2 flex items-center justify-between">
                <span>{p.name}</span>
                <span className="px-2 py-0.5 rounded bg-red-100 text-red-800 font-semibold text-[10px]">
                  Sold Out
                </span>
              </li>
            ))}
            {lowStockItems.map((p) => (
              <li key={p.id} className="py-2 flex items-center justify-between">
                <span>{p.name}</span>
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-semibold text-[10px]">
                  Low Stock
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Recent Products Snapshot */}
      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-stone-100 flex items-center justify-between">
          <h2 className="font-serif text-lg font-medium text-stone-900">
            Published Products Snapshot
          </h2>
          <Link
            href="/admin/products"
            className="text-xs font-semibold text-brand-maroon hover:underline"
          >
            View Full Table &rarr;
          </Link>
        </div>

        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Atelier catalog quick table">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-stone-50 text-stone-500 font-semibold border-b border-stone-200">
                <th className="p-3">Piece Name</th>
                <th className="p-3">SKU</th>
                <th className="p-3">Category</th>
                <th className="p-3">Selling Price</th>
                <th className="p-3">Sizes / Variants</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 text-stone-700">
              {products.slice(0, 6).map((p) => (
                <tr key={p.id} className="hover:bg-stone-50/60 transition-colors">
                  <td className="p-3 font-medium text-stone-900">{p.name}</td>
                  <td className="p-3 font-mono text-stone-500">{p.sku || '—'}</td>
                  <td className="p-3">{p.category?.name || '—'}</td>
                  <td className="p-3 font-semibold text-stone-900">
                    ₹{(p.pricePaise / 100).toLocaleString('en-IN')}
                  </td>
                  <td className="p-3">
                    {p.variants?.map((v) => v.size || v.title).join(', ') || 'Standard'}
                  </td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800 inline-flex items-center gap-1">
                      <CheckIcon className="w-3 h-3" />
                      <span>{humanizeProductStatus(p.status)}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      </div>
      )}
    </div>
  );
}
