import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';

const FORBIDDEN_ANALYTICS_KEYS = new Set([
  'phone',
  'email',
  'utr',
  'claimedutr',
  'address',
  'shippingaddress',
  'billingaddress',
  'password',
  'token',
  'secret',
  'customername',
]);

function scrubAnalyticsValue(value: unknown, depth = 0): unknown {
  if (depth > 3 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    const trimmed = value.slice(0, 120);
    if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(trimmed) || /\b\d{10,}\b/.test(trimmed)) {
      return '[REDACTED]';
    }
    return trimmed;
  }
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) {
    return value.slice(0, 10).map((item) => scrubAnalyticsValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_ANALYTICS_KEYS.has(k.toLowerCase())) continue;
      out[k] = scrubAnalyticsValue(v, depth + 1);
    }
    return out;
  }
  return undefined;
}

export async function POST(req: NextRequest) {
  try {
    let body: any = {};
    const contentType = req.headers.get('content-type') || '';

    if (contentType.includes('application/json') || contentType.includes('text/plain')) {
      body = await req.json().catch(() => ({}));
    } else {
      const text = await req.text().catch(() => '');
      try {
        body = JSON.parse(text);
      } catch {
        body = {};
      }
    }

    const event = String(body.event || 'view_product').slice(0, 64);
    const entityId = String(body.entityId || `evt_${Date.now()}`).slice(0, 80);
    const rawMetadata = body.metadata && typeof body.metadata === 'object' ? body.metadata : {};
    const metadata = scrubAnalyticsValue(rawMetadata) as Record<string, unknown>;

    const entityType = event === 'referral_share' ? 'REFERRAL_SHARE' : 'FUNNEL_EVENT';

    // Persist into audit_logs model under restricted nava_app RLS role
    await prisma.auditLog.create({
      data: {
        action: event,
        entity: entityType,
        entityId,
        newValues: metadata as any,
      },
    }).catch(() => {
      // Swallowed silently so client never errors
    });

    return NextResponse.json({ success: true, event });
  } catch (_err) {
    // Always return 200 so beacon or fetch keepalive never throws
    return NextResponse.json({ success: true });
  }
}
