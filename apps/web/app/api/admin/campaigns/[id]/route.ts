import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { CampaignService } from '@/lib/campaign-service';
import { NotFoundError, ValidationError } from '@nava/shared';
import { istDateTimeLocalToIso } from '@/lib/format-utils';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await request.json();

    const updated = await CampaignService.updateCampaign(id, {
      name: body.name,
      description: body.description,
      status: body.status,
      objective: body.objective,
      channelTags: body.channelTags,
      utmSource: body.utmSource,
      utmMedium: body.utmMedium,
      utmCampaign: body.utmCampaign,
      landingUrl: body.landingUrl,
      bannerTitle: body.bannerTitle,
      bannerSubtitle: body.bannerSubtitle,
      bannerDesktopImageUrl: body.bannerDesktopImageUrl,
      bannerMobileImageUrl: body.bannerMobileImageUrl,
      bannerCtaLabel: body.bannerCtaLabel,
      bannerCtaHref: body.bannerCtaHref,
      budgetPaise: body.budgetPaise,
      startsAt:
        body.startsAt === undefined
          ? undefined
          : body.startsAt
          ? istDateTimeLocalToIso(String(body.startsAt))
          : null,
      endsAt:
        body.endsAt === undefined
          ? undefined
          : body.endsAt
          ? istDateTimeLocalToIso(String(body.endsAt))
          : null,
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'CAMPAIGN_UPDATED',
          entity: 'Campaign',
          entityId: updated.id,
          newValues: { status: updated.status, actorRole: session.role },
        },
      })
      .catch(() => {});

    return NextResponse.json({ success: true, campaign: updated });
  } catch (err: unknown) {
    if (err instanceof NotFoundError) {
      return NextResponse.json({ error: 'Not found', message: err.message }, { status: 404 });
    }
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to update campaign';
    return NextResponse.json({ error: 'Failed to update campaign', message }, { status: 400 });
  }
}
