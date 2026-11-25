import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { isDatabaseAvailable } from '@/lib/catalog-service';

export const dynamic = 'force-dynamic';

/**
 * Admin-only Cron Health Endpoint
 * Reports the last recorded execution time & stats for /api/cron/release-reservations
 * along with overdue under_review queue alerts.
 */
export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let lastRunAt: string | null = null;
  let lastReleasedCount = 0;
  let rewardsCredited = { cashbacksCredited: 0, referralsCredited: 0 };
  let overdueUnderReviewCount = 0;

  if (isDatabaseAvailable()) {
    try {
      const cronRecord = await prisma.storeSetting.findUnique({
        where: { key: 'last_cron_release_reservations' },
      });
      if (cronRecord?.value) {
        const parsed = JSON.parse(cronRecord.value);
        lastRunAt = parsed.lastRunAt || cronRecord.updatedAt.toISOString();
        lastReleasedCount = Number(parsed.releasedCount) || 0;
        if (parsed.rewardsCredited) {
          rewardsCredited = parsed.rewardsCredited;
        }
      }

      overdueUnderReviewCount = await prisma.order.count({
        where: {
          paymentState: 'under_review',
          verificationDeadlineAt: { lte: new Date() },
        },
      });
    } catch {
      // Non-fatal read fallback
    }
  }

  const staleThresholdMs = 10 * 60 * 1000;
  const isStale = !lastRunAt || Date.now() - new Date(lastRunAt).getTime() > staleThresholdMs;

  return NextResponse.json({
    success: true,
    cronJob: 'release-reservations',
    lastRunAt,
    isStale,
    lastReleasedCount,
    rewardsCredited,
    overdueUnderReviewCount,
  });
}
