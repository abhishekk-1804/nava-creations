import { prisma } from '@nava/db';
import { NotFoundError, ValidationError } from '@nava/shared';
import { hasZzTestPrefix } from './test-markers';

export const CAMPAIGN_STATUSES = ['DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'ENDED', 'ARCHIVED'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_OBJECTIVES = [
  'LAUNCH',
  'FESTIVE',
  'BRIDAL',
  'ACQUISITION',
  'RETENTION',
  'VIP',
  'CLEARANCE',
  'CONVERSIONS',
] as const;

export interface CampaignDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  status: CampaignStatus;
  objective: string;
  channelTags: string[];
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  landingUrl: string | null;
  taggedUrl: string | null;
  bannerTitle: string | null;
  bannerSubtitle: string | null;
  bannerDesktopImageUrl: string | null;
  bannerMobileImageUrl: string | null;
  bannerCtaLabel: string | null;
  bannerCtaHref: string | null;
  budgetPaise: number | null;
  isTest: boolean;
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
  couponCount: number;
  redemptionCount: number;
  attributedRevenuePaise: number;
}

export interface CreateCampaignInput {
  name: string;
  slug?: string;
  description?: string | null;
  status?: CampaignStatus;
  objective?: string;
  channelTags?: string[];
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  landingUrl?: string | null;
  bannerTitle?: string | null;
  bannerSubtitle?: string | null;
  bannerDesktopImageUrl?: string | null;
  bannerMobileImageUrl?: string | null;
  bannerCtaLabel?: string | null;
  bannerCtaHref?: string | null;
  budgetPaise?: number | null;
  isTest?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  createdByUserId?: string | null;
}

function normalizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildTaggedCampaignUrl(input: {
  landingUrl?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  slug: string;
}): string {
  const base = (input.landingUrl || '/collections').trim();
  const params = new URLSearchParams();
  if (input.utmSource?.trim()) params.set('utm_source', input.utmSource.trim());
  if (input.utmMedium?.trim()) params.set('utm_medium', input.utmMedium.trim());
  params.set('utm_campaign', (input.utmCampaign || input.slug).trim());
  const qs = params.toString();
  if (!qs) return base;
  return base.includes('?') ? `${base}&${qs}` : `${base}?${qs}`;
}

export class CampaignService {
  static async listCampaigns(options?: {
    includeTestData?: boolean;
    status?: string;
    search?: string;
  }): Promise<CampaignDto[]> {
    const rows = await prisma.campaign.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        coupons: {
          select: {
            id: true,
            usageCount: true,
          },
        },
        orders: {
          where: {
            isTestOrder: false,
            status: { notIn: ['CANCELLED'] },
          },
          select: {
            totalPaise: true,
            paymentState: true,
          },
        },
      },
    });

    const includeTest = Boolean(options?.includeTestData);
    const statusFilter = (options?.status || 'ALL').toUpperCase();
    const q = (options?.search || '').trim().toLowerCase();

    return rows
      .filter((r) => {
        const isTest = Boolean(r.isTest) || hasZzTestPrefix(r.name, r.slug);
        if (!includeTest && isTest) return false;
        if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
        if (q && !`${r.name} ${r.slug} ${r.description || ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .map((r) => {
        const verifiedOrders = r.orders.filter(
          (o) => !['failed', 'expired'].includes(o.paymentState)
        );
        return {
          id: r.id,
          name: r.name,
          slug: r.slug,
          description: r.description,
          status: r.status as CampaignStatus,
          objective: r.objective,
          channelTags: r.channelTags,
          utmSource: r.utmSource,
          utmMedium: r.utmMedium,
          utmCampaign: r.utmCampaign,
          landingUrl: r.landingUrl,
          taggedUrl: buildTaggedCampaignUrl({
            landingUrl: r.landingUrl,
            utmSource: r.utmSource,
            utmMedium: r.utmMedium,
            utmCampaign: r.utmCampaign,
            slug: r.slug,
          }),
          bannerTitle: r.bannerTitle,
          bannerSubtitle: r.bannerSubtitle,
          bannerDesktopImageUrl: r.bannerDesktopImageUrl,
          bannerMobileImageUrl: r.bannerMobileImageUrl,
          bannerCtaLabel: r.bannerCtaLabel,
          bannerCtaHref: r.bannerCtaHref,
          budgetPaise: r.budgetPaise,
          isTest: r.isTest,
          startsAt: r.startsAt ? r.startsAt.toISOString() : null,
          endsAt: r.endsAt ? r.endsAt.toISOString() : null,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
          couponCount: r.coupons.length,
          redemptionCount: r.coupons.reduce((s, c) => s + c.usageCount, 0),
          attributedRevenuePaise: verifiedOrders.reduce((s, o) => s + o.totalPaise, 0),
        };
      });
  }

  static async createCampaign(input: CreateCampaignInput): Promise<CampaignDto> {
    const name = (input.name || '').trim();
    if (name.length < 3) {
      throw new ValidationError('Campaign name must be at least 3 characters.');
    }

    const slug = normalizeSlug(input.slug || name);
    if (!slug || slug.length < 3) {
      throw new ValidationError('Campaign slug must be at least 3 alphanumeric characters.');
    }

    const existing = await prisma.campaign.findUnique({ where: { slug } });
    if (existing) {
      throw new ValidationError(`Campaign with slug '${slug}' already exists.`);
    }

    const status: CampaignStatus =
      input.status && CAMPAIGN_STATUSES.includes(input.status) ? input.status : 'DRAFT';
    const isTest = Boolean(input.isTest) || hasZzTestPrefix(name, slug);

    const created = await prisma.campaign.create({
      data: {
        name,
        slug,
        description: input.description?.trim() || null,
        status,
        objective: (input.objective || 'CONVERSIONS').toUpperCase(),
        channelTags: Array.isArray(input.channelTags) ? input.channelTags : [],
        utmSource: input.utmSource?.trim() || null,
        utmMedium: input.utmMedium?.trim() || null,
        utmCampaign: input.utmCampaign?.trim() || slug,
        landingUrl: input.landingUrl?.trim() || '/collections',
        bannerTitle: input.bannerTitle?.trim() || null,
        bannerSubtitle: input.bannerSubtitle?.trim() || null,
        bannerDesktopImageUrl: input.bannerDesktopImageUrl?.trim() || null,
        bannerMobileImageUrl: input.bannerMobileImageUrl?.trim() || null,
        bannerCtaLabel: input.bannerCtaLabel?.trim() || null,
        bannerCtaHref: input.bannerCtaHref?.trim() || null,
        budgetPaise: input.budgetPaise ?? null,
        isTest,
        startsAt: input.startsAt ? new Date(input.startsAt) : null,
        endsAt: input.endsAt ? new Date(input.endsAt) : null,
        createdByUserId: input.createdByUserId || null,
      },
    });

    return {
      id: created.id,
      name: created.name,
      slug: created.slug,
      description: created.description,
      status: created.status as CampaignStatus,
      objective: created.objective,
      channelTags: created.channelTags,
      utmSource: created.utmSource,
      utmMedium: created.utmMedium,
      utmCampaign: created.utmCampaign,
      landingUrl: created.landingUrl,
      taggedUrl: buildTaggedCampaignUrl({
        landingUrl: created.landingUrl,
        utmSource: created.utmSource,
        utmMedium: created.utmMedium,
        utmCampaign: created.utmCampaign,
        slug: created.slug,
      }),
      bannerTitle: created.bannerTitle,
      bannerSubtitle: created.bannerSubtitle,
      bannerDesktopImageUrl: created.bannerDesktopImageUrl,
      bannerMobileImageUrl: created.bannerMobileImageUrl,
      bannerCtaLabel: created.bannerCtaLabel,
      bannerCtaHref: created.bannerCtaHref,
      budgetPaise: created.budgetPaise,
      isTest: created.isTest,
      startsAt: created.startsAt ? created.startsAt.toISOString() : null,
      endsAt: created.endsAt ? created.endsAt.toISOString() : null,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
      couponCount: 0,
      redemptionCount: 0,
      attributedRevenuePaise: 0,
    };
  }

  static async updateCampaign(
    id: string,
    updates: Partial<CreateCampaignInput>
  ): Promise<CampaignDto> {
    const existing = await prisma.campaign.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Campaign '${id}' not found.`);
    }

    if (updates.status && !CAMPAIGN_STATUSES.includes(updates.status)) {
      throw new ValidationError(`Invalid campaign status '${updates.status}'.`);
    }

    const updated = await prisma.campaign.update({
      where: { id },
      data: {
        ...(updates.name !== undefined ? { name: updates.name.trim() } : {}),
        ...(updates.description !== undefined
          ? { description: updates.description?.trim() || null }
          : {}),
        ...(updates.status !== undefined ? { status: updates.status } : {}),
        ...(updates.objective !== undefined ? { objective: updates.objective.toUpperCase() } : {}),
        ...(updates.channelTags !== undefined ? { channelTags: updates.channelTags } : {}),
        ...(updates.utmSource !== undefined ? { utmSource: updates.utmSource?.trim() || null } : {}),
        ...(updates.utmMedium !== undefined ? { utmMedium: updates.utmMedium?.trim() || null } : {}),
        ...(updates.utmCampaign !== undefined ? { utmCampaign: updates.utmCampaign?.trim() || null } : {}),
        ...(updates.landingUrl !== undefined ? { landingUrl: updates.landingUrl?.trim() || null } : {}),
        ...(updates.bannerTitle !== undefined ? { bannerTitle: updates.bannerTitle?.trim() || null } : {}),
        ...(updates.bannerSubtitle !== undefined ? { bannerSubtitle: updates.bannerSubtitle?.trim() || null } : {}),
        ...(updates.bannerDesktopImageUrl !== undefined
          ? { bannerDesktopImageUrl: updates.bannerDesktopImageUrl?.trim() || null }
          : {}),
        ...(updates.bannerMobileImageUrl !== undefined
          ? { bannerMobileImageUrl: updates.bannerMobileImageUrl?.trim() || null }
          : {}),
        ...(updates.bannerCtaLabel !== undefined
          ? { bannerCtaLabel: updates.bannerCtaLabel?.trim() || null }
          : {}),
        ...(updates.bannerCtaHref !== undefined
          ? { bannerCtaHref: updates.bannerCtaHref?.trim() || null }
          : {}),
        ...(updates.budgetPaise !== undefined ? { budgetPaise: updates.budgetPaise } : {}),
        ...(updates.startsAt !== undefined
          ? { startsAt: updates.startsAt ? new Date(updates.startsAt) : null }
          : {}),
        ...(updates.endsAt !== undefined
          ? { endsAt: updates.endsAt ? new Date(updates.endsAt) : null }
          : {}),
      },
    });

    const list = await this.listCampaigns({ includeTestData: true });
    return list.find((c) => c.id === updated.id)!;
  }
}
