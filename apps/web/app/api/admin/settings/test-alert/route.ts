import { NextRequest, NextResponse } from 'next/server';
import { verifyAdminSession } from '@/lib/auth';
import { authRateLimiter } from '@/lib/rate-limiter';
import { OwnerAlertsService } from '@/lib/owner-alerts-service';

const ALLOWED_TEST_ALERT_ROLES = new Set(['SUPER_ADMIN', 'STORE_MANAGER']);

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (!ALLOWED_TEST_ALERT_ROLES.has(session.role)) {
    return NextResponse.json(
      { error: 'Forbidden: Only Studio Owner or Store Manager can send test owner alerts.' },
      { status: 403 }
    );
  }

  const limitKey = `admin_test_alert:${session.userId}`;
  const rateCheck = await authRateLimiter.checkDistributed(limitKey, 5, 300);
  if (!rateCheck.allowed) {
    return NextResponse.json(
      { error: 'Too many test alert requests. Please wait a few minutes and try again.' },
      {
        status: 429,
        headers: { 'Retry-After': String(Math.max(1, rateCheck.resetInSeconds)) },
      }
    );
  }
  await authRateLimiter.recordFailure(limitKey, 300);

  const body = (await request.json().catch(() => ({}))) as { channel?: string };
  const rawChannel = String(body.channel || '').trim().toUpperCase();
  if (rawChannel !== 'EMAIL' && rawChannel !== 'TELEGRAM') {
    return NextResponse.json(
      { error: 'Invalid channel. Choose EMAIL or TELEGRAM.' },
      { status: 400 }
    );
  }

  const result = await OwnerAlertsService.sendTestOwnerAlert({
    channel: rawChannel,
    actorUserId: session.userId,
    actorRole: session.role,
  });

  return NextResponse.json(
    {
      success: result.ok,
      channel: result.channel,
      status: result.status,
      message: result.message,
    },
    {
      status: result.ok ? 200 : 502,
      headers: { 'Cache-Control': 'no-store' },
    }
  );
}
