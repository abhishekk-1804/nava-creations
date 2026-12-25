import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { NotificationService } from '@/lib/notification-service';
import { OwnerAlertsService } from '@/lib/owner-alerts-service';

function isAuthorized(request: NextRequest): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) return false;
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ')
    ? authHeader.slice(7).trim()
    : request.headers.get('x-cron-secret')?.trim() || '';
  if (!token) return false;
  try {
    const a = Buffer.from(token, 'utf8');
    const b = Buffer.from(configuredSecret, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const url = new URL(request.url);
    const limitParam = Number(url.searchParams.get('limit') || '25');
    const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(50, Math.floor(limitParam))) : 25;

    const [stats, reconciled] = await Promise.all([
      NotificationService.processPendingOutboxBatch({
        limit,
        recordHeartbeat: true,
      }),
      OwnerAlertsService.reconcileMissingOwnerAlerts({ limit }),
    ]);

    return NextResponse.json(
      { ok: true, stats, reconciled },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Outbox sweep failed';
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function GET(request: NextRequest) {
  return POST(request);
}
