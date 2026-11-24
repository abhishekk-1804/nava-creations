import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';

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

    const event = String(body.event || 'view_product');
    const entityId = String(body.entityId || `evt_${Date.now()}`);
    const metadata = body.metadata && typeof body.metadata === 'object' ? body.metadata : {};

    const entityType = event === 'referral_share' ? 'REFERRAL_SHARE' : 'FUNNEL_EVENT';

    // Persist into audit_logs model under restricted nava_app RLS role
    await prisma.auditLog.create({
      data: {
        action: event,
        entity: entityType,
        entityId,
        newValues: metadata,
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
