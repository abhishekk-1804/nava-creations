/**
 * Client-safe review types and empty baseline summary helper.
 * Kept strictly free of server-only imports (@nava/db, Prisma, services)
 * so client PDP components do not pull server modules into browser bundles.
 */

export type ModerationStatus = 'PUBLISHED' | 'HIDDEN' | 'REJECTED';

export interface ReviewDto {
  id: string;
  productId: string;
  productSlug: string;
  rating: number; // 1 to 5
  title: string;
  comment: string;
  reviewerName: string;
  reviewerLocation?: string;
  bangleSize?: string | null;
  wristFit?: 'True to Size' | 'Slightly Snug' | 'Slightly Loose' | null;
  verifiedPurchase: boolean;
  orderNumber?: string | null;
  photos?: string[];
  moderationStatus?: ModerationStatus;
  helpfulVotes: number;
  isTest?: boolean;
  createdAt: string; // ISO 8601 string
}

export interface RatingBreakdownItem {
  count: number;
  percentage: number;
}

export interface ReviewSummaryDto {
  productId: string;
  productSlug: string;
  averageRating: number;
  totalReviews: number;
  verifiedReviewCount?: number;
  bayesianRating?: number;
  meetsBadgeThreshold?: boolean;
  ratingBreakdown: {
    5: RatingBreakdownItem;
    4: RatingBreakdownItem;
    3: RatingBreakdownItem;
    2: RatingBreakdownItem;
    1: RatingBreakdownItem;
  };
  fitBreakdown: {
    trueToSizePercent: number;
    slightlySnugPercent: number;
    slightlyLoosePercent: number;
    dominantSentiment: string;
  };
  reviews: ReviewDto[];
}

export function getDeterministicProductRating(_idOrSlug: string): {
  averageRating: number;
  ratingCount: number;
} {
  return { averageRating: 0, ratingCount: 0 };
}

/**
 * Empty review summary when a product has no live verified buyer reviews yet.
 * Never fabricates testimonials, reviewer names, or scores.
 */
export function getDeterministicBaselineReviews(
  productId: string,
  productSlug: string,
  _productName?: string
): ReviewSummaryDto {
  return {
    productId,
    productSlug,
    averageRating: 0,
    totalReviews: 0,
    verifiedReviewCount: 0,
    bayesianRating: 0,
    meetsBadgeThreshold: false,
    ratingBreakdown: {
      5: { count: 0, percentage: 0 },
      4: { count: 0, percentage: 0 },
      3: { count: 0, percentage: 0 },
      2: { count: 0, percentage: 0 },
      1: { count: 0, percentage: 0 },
    },
    fitBreakdown: {
      trueToSizePercent: 0,
      slightlySnugPercent: 0,
      slightlyLoosePercent: 0,
      dominantSentiment: 'True to Size',
    },
    reviews: [],
  };
}
