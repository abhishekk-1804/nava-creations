import { prisma } from '@nava/db';
import { ReviewService } from './review-service';
import { NotificationService } from './notification-service';
import { ADMIN_ACTIVITY_ALLOWLIST, describeAdminActivity } from './activity-allowlist';

export interface OwnerDashboardDto {
  includeTestOrders: boolean;
  needsAttention: {
    paymentsPendingReview: number;
    paymentsOverdue: number;
    newEnquiries: number;
    openQuotes: number;
    readyToPackOrShip: number;
    lowStockVariants: number;
    pendingReviews: number;
    cronLastRunAt: string | null;
    cronIsStale: boolean;
  };
  deliveryHealth: {
    sentToday: number;
    capturedToday: number;
    failedOrBouncedToday: number;
    pendingOutboxCount: number;
    skippedToday: number;
    outboxWorkerLastRunAt: string | null;
    outboxWorkerHealthy: boolean;
    channels: {
      emailConfigured: boolean;
      emailProvider: string;
      telegramConfigured: boolean;
      telegramChatCount: number;
      whatsappCloudConfigured: boolean;
    };
  };
  todaySnapshot: {
    ordersToday: number;
    verifiedRevenueTodayPaise: number;
    thisWeekRevenuePaise: number;
    lastWeekRevenuePaise: number;
  };
  recentActivity: Array<{
    id: string;
    action: string;
    entity: string;
    entityId: string;
    sentence: string;
    actorName: string;
    actorRole: string;
    createdAt: string;
  }>;
}

function getIstDayStartUtc(now = new Date()): Date {
  const istOffsetMs = 330 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  istNow.setUTCHours(0, 0, 0, 0);
  return new Date(istNow.getTime() - istOffsetMs);
}

export class OwnerDashboardService {
  static async getCommandCenterData(options: { includeTestOrders?: boolean } = {}): Promise<OwnerDashboardDto> {
    const includeTestOrders = Boolean(options.includeTestOrders);
    const now = new Date();
    const istTodayStart = getIstDayStartUtc(now);
    const sevenDaysAgo = new Date(istTodayStart.getTime() - 6 * 24 * 60 * 60 * 1000);
    const fourteenDaysAgo = new Date(istTodayStart.getTime() - 13 * 24 * 60 * 60 * 1000);
    const overdueCutoff = new Date(now.getTime() - 20 * 60 * 60 * 1000);

    const testOrderFilter = includeTestOrders
      ? {}
      : {
          isTestOrder: false,
          items: { none: { variant: { product: { isTest: true } } } },
        };

    const [
      paymentsPendingReview,
      paymentsOverdue,
      newEnquiries,
      openQuotes,
      readyToPackOrShip,
      inventoryItems,
      adminReviews,
      lastCronLog,
      ordersTodayRows,
      thisWeekRows,
      lastWeekRows,
      recentAuditRows,
      deliveryCountsToday,
      pendingOutboxCount,
      outboxHeartbeat,
    ] = await Promise.all([
      prisma.order.count({
        where: {
          ...testOrderFilter,
          paymentState: { in: ['under_review', 'paid_late', 'amount_mismatch'] },
        },
      }),
      prisma.order.count({
        where: {
          ...testOrderFilter,
          paymentState: 'under_review',
          updatedAt: { lte: overdueCutoff },
        },
      }),
      prisma.enquiry.count({ where: { status: 'NEW' } }),
      prisma.quote.count({ where: { status: { in: ['DRAFT', 'SENT'] } } }),
      prisma.order.count({
        where: {
          ...testOrderFilter,
          status: { in: ['PAYMENT_CONFIRMED', 'PROCESSING'] },
          paymentState: { in: ['paid', 'cod_pending'] },
        },
      }),
      prisma.inventoryItem.findMany({
        select: { availableQty: true, reservedQty: true },
      }),
      ReviewService.listAllReviewsForAdmin('HIDDEN').catch(() => []),
      prisma.auditLog.findFirst({
        where: { entity: 'CRON_JOB' },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.order.findMany({
        where: {
          ...testOrderFilter,
          createdAt: { gte: istTodayStart },
          status: { not: 'CANCELLED' },
        },
        select: { totalPaise: true, paymentState: true, status: true },
      }),
      prisma.order.findMany({
        where: {
          ...testOrderFilter,
          createdAt: { gte: sevenDaysAgo },
          paymentState: 'paid',
        },
        select: { totalPaise: true },
      }),
      prisma.order.findMany({
        where: {
          ...testOrderFilter,
          createdAt: { gte: fourteenDaysAgo, lt: sevenDaysAgo },
          paymentState: 'paid',
        },
        select: { totalPaise: true },
      }),
      prisma.auditLog.findMany({
        where: {
          action: { in: [...ADMIN_ACTIVITY_ALLOWLIST] },
          entity: { not: 'FUNNEL_EVENT' },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
        include: { user: { select: { name: true, email: true, role: true } } },
      }),
      prisma.notificationDelivery
        .groupBy({
          by: ['status'],
          where: { createdAt: { gte: istTodayStart } },
          _count: { _all: true },
        })
        .catch(() => [] as Array<{ status: string; _count: { _all: number } }>),
      prisma.notificationDelivery
        .count({
          where: { status: { in: ['PENDING', 'RETRY_PENDING'] } },
        })
        .catch(() => 0),
      prisma.systemHeartbeat
        .findUnique({ where: { jobName: 'process-notifications' } })
        .catch(() => null),
    ]);

    let sentToday = 0;
    let capturedToday = 0;
    let failedOrBouncedToday = 0;
    let skippedToday = 0;
    for (const grp of deliveryCountsToday) {
      const cnt = grp._count?._all || 0;
      if (grp.status === 'SENT' || grp.status === 'DELIVERED') sentToday += cnt;
      else if (grp.status === 'TEST_CAPTURED') capturedToday += cnt;
      else if (grp.status === 'FAILED' || grp.status === 'BOUNCED') failedOrBouncedToday += cnt;
      else if (grp.status === 'SKIPPED_UNCONFIGURED') skippedToday += cnt;
    }

    const outboxWorkerLastRunAt = outboxHeartbeat ? outboxHeartbeat.lastRunAt.toISOString() : null;
    const outboxWorkerHealthy = Boolean(
      outboxHeartbeat && now.getTime() - outboxHeartbeat.lastRunAt.getTime() <= 15 * 60 * 1000
    );
    const channelCfg = NotificationService.getChannelConfigurationStatus();

    const lowStockVariants = inventoryItems.filter(
      (item) => Math.max(0, item.availableQty - item.reservedQty) <= 5
    ).length;

    const cronLastRunAt = lastCronLog ? lastCronLog.createdAt.toISOString() : null;
    const cronIsStale = !lastCronLog || now.getTime() - lastCronLog.createdAt.getTime() > 60 * 60 * 1000;

    const ordersToday = ordersTodayRows.length;
    const verifiedRevenueTodayPaise = ordersTodayRows
      .filter((o) => o.paymentState === 'paid' || o.status === 'PAYMENT_CONFIRMED')
      .reduce((sum, o) => sum + o.totalPaise, 0);

    const thisWeekRevenuePaise = thisWeekRows.reduce((sum, o) => sum + o.totalPaise, 0);
    const lastWeekRevenuePaise = lastWeekRows.reduce((sum, o) => sum + o.totalPaise, 0);

    const recentActivity = recentAuditRows.map((log) => {
      const newObj = (log.newValues && typeof log.newValues === 'object' ? log.newValues : {}) as Record<string, unknown>;
      return {
        id: log.id,
        action: log.action,
        entity: log.entity,
        entityId: log.entityId,
        sentence: describeAdminActivity({
          action: log.action,
          entity: log.entity,
          entityId: log.entityId,
          newValues: newObj,
        }),
        actorName: log.user?.name || log.user?.email || String(newObj.actorRole || 'Studio System'),
        actorRole: log.user?.role || String(newObj.actorRole || 'SYSTEM'),
        createdAt: log.createdAt.toISOString(),
      };
    });

    return {
      includeTestOrders,
      needsAttention: {
        paymentsPendingReview,
        paymentsOverdue,
        newEnquiries,
        openQuotes,
        readyToPackOrShip,
        lowStockVariants,
        pendingReviews: Array.isArray(adminReviews) ? adminReviews.length : 0,
        cronLastRunAt,
        cronIsStale,
      },
      deliveryHealth: {
        sentToday,
        capturedToday,
        failedOrBouncedToday,
        pendingOutboxCount,
        skippedToday,
        outboxWorkerLastRunAt,
        outboxWorkerHealthy,
        channels: {
          emailConfigured: channelCfg.emailConfigured,
          emailProvider: channelCfg.emailProvider,
          telegramConfigured: channelCfg.telegramConfigured,
          telegramChatCount: channelCfg.telegramChatCount,
          whatsappCloudConfigured: channelCfg.whatsappCloudConfigured,
        },
      },
      todaySnapshot: {
        ordersToday,
        verifiedRevenueTodayPaise,
        thisWeekRevenuePaise,
        lastWeekRevenuePaise,
      },
      recentActivity,
    };
  }
}
