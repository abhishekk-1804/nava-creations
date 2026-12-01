import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@nava/db';
import { verifyAdminSession } from '@/lib/auth';
import { CampaignService } from '@/lib/campaign-service';
import { istDateTimeLocalToIso } from '@/lib/format-utils';
import { ValidationError } from '@nava/shared';

export async function GET(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const campaigns = await CampaignService.listCampaigns({
    includeTestData: sp.get('includeTestData') === 'true',
    status: sp.get('status') || 'ALL',
    search: sp.get('search') || '',
  });

  return NextResponse.json({ success: true, campaigns });
}

export async function POST(request: NextRequest) {
  const session = await verifyAdminSession(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const created = await CampaignService.createCampaign({
      name: body.name,
      slug: body.slug,
      description: body.description,
      status: body.status,
      objective: body.objective,
      channelTags: Array.isArray(body.channelTags) ? body.channelTags : [],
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
      budgetPaise: body.budgetPaise !== undefined && body.budgetPaise !== null ? Number(body.budgetPaise) : null,
      isTest: Boolean(body.isTest),
      startsAt: body.startsAt ? istDateTimeLocalToIso(String(body.startsAt)) : null,
      endsAt: body.endsAt ? istDateTimeLocalToIso(String(body.endsAt)) : null,
      createdByUserId: session.userId,
    });

    await prisma.auditLog
      .create({
        data: {
          userId: session.userId,
          action: 'CAMPAIGN_CREATED',
          entity: 'Campaign',
          entityId: created.id,
          newValues: { name: created.name, slug: created.slug, status: created.status, actorRole: session.role },
        },
      })
      .catch(() => {});

    return NextResponse.json({ success: true, campaign: created }, { status: 201 });
  } catch (err: unknown) {
    if (err instanceof ValidationError) {
      return NextResponse.json({ error: 'Validation failed', message: err.message }, { status: 422 });
    }
    const message = err instanceof Error ? err.message : 'Failed to create campaign';
    return NextResponse.json({ error: 'Failed to create campaign', message }, { status: 400 });
  }
}
