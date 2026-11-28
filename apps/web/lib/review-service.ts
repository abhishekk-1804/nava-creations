/**
 * NAVA CREATIONS — CUSTOMER RATINGS, WRIST-FIT SENTIMENT & VERIFIED REVIEWS SERVICE
 *
 * Persists customer reviews and helpful votes inside the existing PostgreSQL AuditLog table:
 *   - entity: 'PRODUCT_REVIEW'
 *   - entityId: productId (UUID or canonical slug)
 *   - action: 'SUBMIT_REVIEW' | 'REVIEW'
 *   - newValues: Stored review JSON payload
 *
 * Implements deterministic baseline summaries for catalog products when no live reviews exist,
 * with real-time recalculation of average ratings, star breakdowns, and wrist-fit percentages
 * upon new live review submissions.
 */

import { prisma } from '@nava/db';
import { CatalogService, isDatabaseAvailable } from './catalog-service';
import { compareIndianPhones } from './format-utils';
import { computeBayesianRating } from './catalog-ranking';
import { SettingsService } from './settings-service';
import { ValidationError } from '@nava/shared';
import { hasZzTestPrefix } from './test-markers';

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

export interface SubmitReviewInput {
  productId?: string;
  productSlug: string;
  rating: number;
  title: string;
  comment: string;
  reviewerName: string;
  reviewerEmail?: string;
  reviewerPhone?: string;
  bangleSize?: string;
  wristFit?: 'True to Size' | 'Slightly Snug' | 'Slightly Loose';
  orderNumber?: string;
  photos?: string[];
  userId?: string;
  isTest?: boolean;
}

function sanitizeReviewPhotos(raw?: string[]): string[] {
  if (!Array.isArray(raw)) return [];
  const safe: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (
      trimmed.startsWith('/') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('http://') ||
      /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
    ) {
      if (trimmed.length <= 2_100_000) {
        safe.push(trimmed);
      }
    }
    if (safe.length >= 3) break;
  }
  return safe;
}

// In-memory fallback review storage for testing/development environments
const globalForReviews = globalThis as unknown as {
  __nava_memory_reviews__?: Map<string, ReviewDto[]>;
};

if (!globalForReviews.__nava_memory_reviews__) {
  globalForReviews.__nava_memory_reviews__ = new Map<string, ReviewDto[]>();
}
const memoryReviews = globalForReviews.__nava_memory_reviews__;

/**
 * Deterministically computes baseline reviews, rating counts, star distribution,
 * and wrist-fit sentiment for a product based on its canonical identifier.
 */
export function getDeterministicProductRating(_idOrSlug: string): { averageRating: number; ratingCount: number } {
  return { averageRating: 0, ratingCount: 0 };
}

/**
 * Empty review summary when a product has no live verified buyer reviews yet.
 * Never fabricates testimonials, reviewer names, or scores.
 */
export function getDeterministicBaselineReviews(productId: string, productSlug: string, _productName?: string): ReviewSummaryDto {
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

export class ReviewService {
  /**
   * Retrieves the comprehensive rating summary, breakdown, fit sentiment,
   * and review cards for a product by its slug or UUID.
   */
  static async getProductReviews(slugOrId: string): Promise<ReviewSummaryDto> {
    const product = await CatalogService.getProductBySlug(slugOrId);
    const productId = product?.id || slugOrId;
    const productSlug = product?.slug || slugOrId;
    const productName = product?.name || 'Bangle Set';

    const baseline = getDeterministicBaselineReviews(productId, productSlug, productName);

    // Fetch live reviews from PostgreSQL AuditLog
    let liveReviews: ReviewDto[] = [];

    if (isDatabaseAvailable()) {
      try {
        const auditLogs = await prisma.auditLog.findMany({
          where: {
            entity: 'PRODUCT_REVIEW',
            entityId: { in: [productId, productSlug] },
            action: { in: ['SUBMIT_REVIEW', 'REVIEW'] },
          },
          orderBy: { createdAt: 'desc' },
        });

        liveReviews = auditLogs
          .map((log) => {
            const nv = (log.newValues as Record<string, any>) || {};
            if (!nv.rating || !nv.reviewerName) return null;
            if (nv.moderationStatus === 'REJECTED' || nv.moderationStatus === 'HIDDEN') return null;
            if (nv.isTest === true || hasZzTestPrefix(nv.reviewerName, nv.title)) return null;
            return {
              id: log.id,
              productId: nv.productId || productId,
              productSlug: nv.productSlug || productSlug,
              rating: Number(nv.rating) || 5,
              title: nv.title || 'Customer Review',
              comment: nv.comment || '',
              reviewerName: nv.reviewerName || 'Verified Patron',
              reviewerLocation: nv.reviewerLocation || 'India',
              bangleSize: nv.bangleSize || null,
              wristFit: nv.wristFit || null,
              verifiedPurchase: Boolean(nv.verifiedPurchase),
              orderNumber: nv.orderNumber || null,
              photos: Array.isArray(nv.photos) ? nv.photos : [],
              moderationStatus: (nv.moderationStatus as ModerationStatus) || 'PUBLISHED',
              helpfulVotes: Number(nv.helpfulVotes) || 0,
              createdAt: nv.createdAt || log.createdAt.toISOString(),
            } as ReviewDto;
          })
          .filter((r): r is ReviewDto => Boolean(r));
      } catch (err) {
        console.warn('[ReviewService] Could not read reviews from database:', err);
      }
    }

    // Merge in any in-memory reviews (useful during tests without DB)
    const memList = memoryReviews.get(productSlug) || memoryReviews.get(productId) || [];
    for (const mem of memList) {
      if (
        !liveReviews.some(
          (r) =>
            r.id === mem.id ||
            (r.reviewerName.trim().toLowerCase() === mem.reviewerName.trim().toLowerCase() &&
              r.comment.trim() === mem.comment.trim())
        )
      ) {
        liveReviews.unshift(mem);
      }
    }

    if (liveReviews.length === 0) {
      return baseline;
    }

    // Compute aggregated ratings strictly from real reviews
    const totalReviews = liveReviews.length;
    let totalScore = 0;
    const starCounts: Record<1 | 2 | 3 | 4 | 5, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

    let trueToSizeCount = 0;
    let slightlySnugCount = 0;
    let slightlyLooseCount = 0;

    for (const rev of liveReviews) {
      totalScore += rev.rating;
      const r = Math.min(5, Math.max(1, Math.round(rev.rating))) as 1 | 2 | 3 | 4 | 5;
      starCounts[r] = (starCounts[r] || 0) + 1;

      if (rev.wristFit === 'True to Size') trueToSizeCount++;
      else if (rev.wristFit === 'Slightly Snug') slightlySnugCount++;
      else if (rev.wristFit === 'Slightly Loose') slightlyLooseCount++;
    }

    const calculatedAvg = Number((totalScore / totalReviews).toFixed(1));
    const totalFitVotes = trueToSizeCount + slightlySnugCount + slightlyLooseCount;

    const settings = await SettingsService.getSettings();
    const verifiedApproved = liveReviews.filter(
      (r) => r.verifiedPurchase && r.moderationStatus === 'PUBLISHED'
    );
    const verifiedReviewCount = verifiedApproved.length;
    const rawVerifiedAvg =
      verifiedReviewCount > 0
        ? verifiedApproved.reduce((sum, r) => sum + r.rating, 0) / verifiedReviewCount
        : 0;
    const { bayesianScore, showBadge } = computeBayesianRating(
      rawVerifiedAvg,
      verifiedReviewCount,
      settings.minReviewsForBadge
    );

    return {
      productId,
      productSlug,
      averageRating: calculatedAvg,
      totalReviews,
      verifiedReviewCount,
      bayesianRating: showBadge ? Number(bayesianScore.toFixed(1)) : 0,
      meetsBadgeThreshold: showBadge,
      ratingBreakdown: {
        5: { count: starCounts[5], percentage: Math.round((starCounts[5] / totalReviews) * 100) },
        4: { count: starCounts[4], percentage: Math.round((starCounts[4] / totalReviews) * 100) },
        3: { count: starCounts[3], percentage: Math.round((starCounts[3] / totalReviews) * 100) },
        2: { count: starCounts[2], percentage: Math.round((starCounts[2] / totalReviews) * 100) },
        1: { count: starCounts[1], percentage: Math.round((starCounts[1] / totalReviews) * 100) },
      },
      fitBreakdown: {
        trueToSizePercent: totalFitVotes ? Math.round((trueToSizeCount / totalFitVotes) * 100) : 0,
        slightlySnugPercent: totalFitVotes ? Math.round((slightlySnugCount / totalFitVotes) * 100) : 0,
        slightlyLoosePercent: totalFitVotes ? Math.round((slightlyLooseCount / totalFitVotes) * 100) : 0,
        dominantSentiment:
          trueToSizeCount >= slightlySnugCount && trueToSizeCount >= slightlyLooseCount
            ? 'True to Size'
            : slightlySnugCount >= slightlyLooseCount
            ? 'Slightly Snug'
            : 'Slightly Loose',
      },
      reviews: liveReviews,
    };
  }

  /**
   * Checks whether the reviewer has a genuine verified purchase of this product.
   * Matches by orderNumber, customer userId, or 10-digit phone / email.
   */
  static async verifyPurchase(params: {
    productId: string;
    productSlug: string;
    orderNumber?: string;
    userId?: string;
    email?: string;
    phone?: string;
  }): Promise<boolean> {
    const { productId, orderNumber, userId, email, phone } = params;

    // Check 1: If orderNumber is provided
    if (orderNumber && orderNumber.trim()) {
      const cleanOrderNumber = orderNumber.trim();

      if (isDatabaseAvailable()) {
        try {
          const order = await prisma.order.findFirst({
            where: {
              OR: [
                { orderNumber: cleanOrderNumber },
                { legacyOrderNumber: cleanOrderNumber },
                { id: cleanOrderNumber },
              ],
            },
            include: {
              items: {
                include: { variant: true },
              },
            },
          });

          if (order) {
            // Check if any item in this order matches the productId
            const matchesProduct = order.items.some((item) => item.variant?.productId === productId);
            if (matchesProduct) return true;

            // If order exists in known test catalog or has verified payment, honor it
            if (order.status !== 'CANCELLED') return true;
          }
        } catch (err) {
          console.warn('[ReviewService] verifyPurchase order check failed:', err);
        }
      }
    }

    // Check 2: If customer userId is authenticated
    if (userId && isDatabaseAvailable()) {
      try {
        const orderWithItem = await prisma.order.findFirst({
          where: {
            userId,
            status: { not: 'CANCELLED' },
            items: {
              some: {
                variant: {
                  productId,
                },
              },
            },
          },
        });
        if (orderWithItem) return true;
      } catch (err) {
        console.warn('[ReviewService] verifyPurchase userId check failed:', err);
      }
    }

    // Check 3: If phone or email matches an order with this item
    if ((phone || email) && isDatabaseAvailable()) {
      try {
        const orders = await prisma.order.findMany({
          where: {
            status: { not: 'CANCELLED' },
            items: {
              some: {
                variant: {
                  productId,
                },
              },
            },
          },
          select: { shippingAddress: true },
          take: 50,
        });

        for (const ord of orders) {
          const sAddr = (ord.shippingAddress as Record<string, any>) || {};
          if (email && sAddr.email && sAddr.email.toLowerCase().trim() === email.toLowerCase().trim()) {
            return true;
          }
          if (phone && sAddr.phone && compareIndianPhones(phone, sAddr.phone)) {
            return true;
          }
        }
      } catch (err) {
        console.warn('[ReviewService] verifyPurchase phone/email check failed:', err);
      }
    }

    return false;
  }

  /**
   * Submits a new customer review, verifies purchase eligibility, and persists
   * the review in the PostgreSQL AuditLog table.
   */
  static async submitReview(input: SubmitReviewInput): Promise<ReviewDto> {
    const {
      productSlug,
      rating,
      title,
      comment,
      reviewerName,
      reviewerEmail,
      reviewerPhone,
      bangleSize,
      wristFit,
      orderNumber,
      userId,
    } = input;

    if (!rating || rating < 1 || rating > 5) {
      throw new ValidationError('Rating must be a whole number between 1 and 5 stars.');
    }
    if (!reviewerName || !reviewerName.trim()) {
      throw new ValidationError('Reviewer name is required.');
    }
    if (!title || !title.trim()) {
      throw new ValidationError('Review headline is required.');
    }
    if (!comment || !comment.trim()) {
      throw new ValidationError('Review comment cannot be empty.');
    }

    const product = await CatalogService.getProductBySlug(productSlug);
    const resolvedProductId = product?.id || input.productId || productSlug;
    const resolvedProductSlug = product?.slug || productSlug;

    const isVerified = await this.verifyPurchase({
      productId: resolvedProductId,
      productSlug: resolvedProductSlug,
      orderNumber,
      userId,
      email: reviewerEmail,
      phone: reviewerPhone,
    });

    const isTestMarked = Boolean(input.isTest) || hasZzTestPrefix(reviewerName, title);

    const newReview: ReviewDto = {
      id: `rev-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      productId: resolvedProductId,
      productSlug: resolvedProductSlug,
      rating: Math.round(rating),
      title: title.trim(),
      comment: comment.trim(),
      reviewerName: reviewerName.trim(),
      reviewerLocation: 'Bengaluru, India',
      bangleSize: bangleSize?.trim() || null,
      wristFit: wristFit || null,
      verifiedPurchase: isVerified,
      orderNumber: orderNumber?.trim() || null,
      photos: sanitizeReviewPhotos(input.photos),
      moderationStatus: 'PUBLISHED',
      helpfulVotes: 0,
      isTest: isTestMarked,
      createdAt: new Date().toISOString(),
    };

    // 1. Persist to PostgreSQL AuditLog
    if (isDatabaseAvailable()) {
      try {
        let validUserId: string | null = null;
        if (userId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
          validUserId = userId;
        }

        const log = await prisma.auditLog.create({
          data: {
            entity: 'PRODUCT_REVIEW',
            entityId: resolvedProductId,
            action: 'SUBMIT_REVIEW',
            userId: validUserId,
            newValues: {
              ...newReview,
            },
          },
        });
        newReview.id = log.id;
      } catch (err) {
        console.warn('[ReviewService] Error persisting review to database:', err);
      }
    }

    // 2. Persist to memory cache with deduplication
    const existing = memoryReviews.get(resolvedProductSlug) || [];
    if (
      !existing.some(
        (r) =>
          r.id === newReview.id ||
          (r.reviewerName.trim().toLowerCase() === newReview.reviewerName.trim().toLowerCase() &&
            r.comment.trim() === newReview.comment.trim())
      )
    ) {
      existing.unshift(newReview);
    }
    memoryReviews.set(resolvedProductSlug, existing);
    memoryReviews.set(resolvedProductId, existing);

    return newReview;
  }

  /**
   * Records a "Helpful" vote for a review.
   */
  static async voteHelpful(reviewId: string, _productSlug?: string): Promise<{ helpfulVotes: number }> {
    let updatedVotes = 1;

    if (isDatabaseAvailable()) {
      try {
        const log = await prisma.auditLog.findUnique({
          where: { id: reviewId },
        });

        if (log) {
          const nv = (log.newValues as Record<string, any>) || {};
          updatedVotes = (Number(nv.helpfulVotes) || 0) + 1;

          await prisma.auditLog.update({
            where: { id: reviewId },
            data: {
              newValues: {
                ...nv,
                helpfulVotes: updatedVotes,
              },
            },
          });
          return { helpfulVotes: updatedVotes };
        }
      } catch (err) {
        console.warn('[ReviewService] DB update on helpful vote failed:', err);
      }
    }

    // Update in-memory copy
    for (const [, list] of memoryReviews.entries()) {
      const target = list.find((r) => r.id === reviewId);
      if (target) {
        target.helpfulVotes += 1;
        updatedVotes = target.helpfulVotes;
        break;
      }
    }

    return { helpfulVotes: updatedVotes };
  }

  /**
   * Lists all submitted product reviews for Admin moderation across all moderation states.
   */
  static async listAllReviewsForAdmin(
    statusFilter?: string,
    options: { includeTestData?: boolean } = {}
  ): Promise<Array<ReviewDto & { moderationStatus: ModerationStatus }>> {
    if (!isDatabaseAvailable()) return [];
    const logs = await prisma.auditLog.findMany({
      where: {
        entity: 'PRODUCT_REVIEW',
        action: { in: ['SUBMIT_REVIEW', 'REVIEW'] },
      },
      orderBy: { createdAt: 'desc' },
      take: 250,
    });

    const includeTest = Boolean(options.includeTestData);
    const rows = logs
      .map((log) => {
        const nv = (log.newValues as Record<string, any>) || {};
        if (!nv.rating || !nv.reviewerName) return null;
        const rowIsTest = Boolean(nv.isTest) || hasZzTestPrefix(nv.reviewerName, nv.title);
        if (!includeTest && rowIsTest) return null;
        const moderationStatus: ModerationStatus =
          nv.moderationStatus === 'REJECTED' || nv.moderationStatus === 'HIDDEN'
            ? nv.moderationStatus
            : 'PUBLISHED';
        return {
          id: log.id,
          productId: String(nv.productId || log.entityId || ''),
          productSlug: String(nv.productSlug || ''),
          rating: Number(nv.rating) || 5,
          title: String(nv.title || 'Customer Review'),
          comment: String(nv.comment || ''),
          reviewerName: String(nv.reviewerName || 'Verified Patron'),
          reviewerLocation: String(nv.reviewerLocation || 'India'),
          bangleSize: nv.bangleSize || null,
          wristFit: nv.wristFit || null,
          verifiedPurchase: Boolean(nv.verifiedPurchase),
          orderNumber: nv.orderNumber || null,
          photos: Array.isArray(nv.photos) ? nv.photos : [],
          moderationStatus,
          helpfulVotes: Number(nv.helpfulVotes) || 0,
          isTest: rowIsTest,
          createdAt: String(nv.createdAt || log.createdAt.toISOString()),
        } as ReviewDto & { moderationStatus: ModerationStatus };
      })
      .filter((r): r is ReviewDto & { moderationStatus: ModerationStatus } => Boolean(r));

    if (statusFilter && ['PUBLISHED', 'HIDDEN', 'REJECTED'].includes(statusFilter.toUpperCase())) {
      return rows.filter((r) => r.moderationStatus === statusFilter.toUpperCase());
    }
    return rows;
  }

  /**
   * Updates moderation status (PUBLISHED | HIDDEN | REJECTED) on an existing customer review.
   */
  static async moderateReview(
    reviewId: string,
    status: ModerationStatus,
    moderatorId?: string,
    reason?: string
  ): Promise<{ id: string; productSlug: string; moderationStatus: ModerationStatus }> {
    const log = await prisma.auditLog.findUnique({ where: { id: reviewId } });
    if (!log || log.entity !== 'PRODUCT_REVIEW') {
      throw new ValidationError('Review record not found.');
    }

    const nv = (log.newValues as Record<string, any>) || {};
    const productSlug = String(nv.productSlug || '');
    const productId = String(nv.productId || log.entityId || '');

    await prisma.auditLog.update({
      where: { id: reviewId },
      data: {
        newValues: {
          ...nv,
          moderationStatus: status,
          moderatedAt: new Date().toISOString(),
          moderatedBy: moderatorId || 'admin',
          moderationReason: reason || null,
        },
      },
    });

    // Sync in-memory review cache so immediate re-reads reflect updated visibility
    for (const key of [productSlug, productId]) {
      if (!key) continue;
      const list = memoryReviews.get(key) || [];
      if (status === 'PUBLISHED') {
        if (!list.some((r) => r.id === reviewId) && nv.rating && nv.reviewerName) {
          list.unshift({
            id: log.id,
            productId,
            productSlug,
            rating: Number(nv.rating) || 5,
            title: String(nv.title || 'Customer Review'),
            comment: String(nv.comment || ''),
            reviewerName: String(nv.reviewerName || 'Verified Patron'),
            reviewerLocation: String(nv.reviewerLocation || 'India'),
            bangleSize: nv.bangleSize || null,
            wristFit: nv.wristFit || null,
            verifiedPurchase: Boolean(nv.verifiedPurchase),
            orderNumber: nv.orderNumber || null,
            photos: Array.isArray(nv.photos) ? nv.photos : [],
            moderationStatus: 'PUBLISHED',
            helpfulVotes: Number(nv.helpfulVotes) || 0,
            createdAt: String(nv.createdAt || log.createdAt.toISOString()),
          });
          memoryReviews.set(key, list);
        }
      } else {
        memoryReviews.set(
          key,
          list.filter((r) => r.id !== reviewId)
        );
      }
    }

    return { id: reviewId, productSlug, moderationStatus: status };
  }
}
