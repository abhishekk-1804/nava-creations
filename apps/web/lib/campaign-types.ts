export const CAMPAIGN_STATUSES = [
  'DRAFT',
  'SCHEDULED',
  'ACTIVE',
  'PAUSED',
  'ENDED',
  'ARCHIVED',
] as const;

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
