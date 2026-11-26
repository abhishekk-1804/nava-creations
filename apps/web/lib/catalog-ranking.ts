/**
 * NAVA CREATIONS — Server-Side Catalogue Ranking, Bayesian Ratings & Indian Bangle Synonym Search
 *
 * Pure deterministic ranking and search relevance functions.
 * Never mutates input arrays and always resolves ties via stable `(createdAt DESC, id ASC)`.
 */

export type CatalogSortOption =
  | 'recommended'
  | 'featured'
  | 'best-deals'
  | 'top-rated'
  | 'price-asc'
  | 'price-desc'
  | 'newest';

export const RECOMMENDED_RANKING_WEIGHTS = {
  discountWeight: 35,
  ratingWeight: 35,
  recencyWeight: 15,
  featuredWeight: 15,
  bayesianPriorMean: 4.2,
  bayesianSmoothingCount: 5,
  recencyWindowDays: 90,
} as const;

export const INDIAN_SEARCH_SYNONYM_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['chuda', 'chooda', 'chura', 'chuda set', 'bridal bangles', 'bridal set', 'bridal'],
  ['kada', 'kadas', 'kangan', 'kangans', 'kara', 'karas', 'bangle', 'bangles'],
  ['churi', 'churiya', 'chudiyan', 'chooriyan', 'chudi', 'choori', 'bangle', 'bangles'],
  ['return gifts', 'return gift', 'tamboolam', 'thamboolam', 'tambulam', 'thambulam', 'favours', 'favors', 'gift'],
  ['haldi', 'mehendi', 'mehndi', 'sangeet', 'festive'],
  ['kundan', 'jadau'],
  ['lac', 'laakh', 'lakh'],
  ['silk thread', 'silk-thread', 'silk', 'resham', 'thread'],
];

export interface RankableCatalogProduct {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  sku?: string | null;
  pricePaise: number;
  compareAtPricePaise?: number | null;
  isGenuineMrp?: boolean;
  isFeatured: boolean;
  category?: { id: string; name: string; slug: string } | null;
  collections?: Array<{ id: string; name: string; slug: string }>;
  variants?: Array<{ title?: string | null; size?: string | null; colour?: string | null; sku?: string | null }>;
  createdAt: string | Date;
  verifiedReviewCount?: number;
  rawVerifiedAverageRating?: number;
}

export function normalizeCatalogSort(rawSort?: string | null): CatalogSortOption {
  const s = (rawSort || 'recommended').trim().toLowerCase();
  if (
    s === 'best-deals' ||
    s === 'top-rated' ||
    s === 'price-asc' ||
    s === 'price-desc' ||
    s === 'newest' ||
    s === 'featured' ||
    s === 'recommended'
  ) {
    return s;
  }
  return 'recommended';
}

/**
 * Genuine discount counts ONLY when compareAtPricePaise > pricePaise AND `isGenuineMrp === true`.
 */
export function computeGenuineDiscountPercent(
  pricePaise: number,
  compareAtPricePaise?: number | null,
  isGenuineMrp = false
): number {
  if (!isGenuineMrp || !compareAtPricePaise || compareAtPricePaise <= pricePaise || pricePaise < 0) {
    return 0;
  }
  return Math.round(((compareAtPricePaise - pricePaise) / compareAtPricePaise) * 100);
}

/**
 * Bayesian average rating calculated solely from approved + verified-purchase reviews.
 * Products with fewer than `minReviewsForBadge` verified reviews return `0` (`showBadge: false`).
 */
export function computeBayesianRating(
  rawAverage: number,
  verifiedApprovedCount: number,
  minReviewsForBadge = 3
): { bayesianScore: number; showBadge: boolean } {
  if (!Number.isFinite(verifiedApprovedCount) || verifiedApprovedCount < minReviewsForBadge || verifiedApprovedCount <= 0) {
    return { bayesianScore: 0, showBadge: false };
  }
  const { bayesianPriorMean, bayesianSmoothingCount } = RECOMMENDED_RANKING_WEIGHTS;
  const weighted =
    (verifiedApprovedCount * rawAverage + bayesianSmoothingCount * bayesianPriorMean) /
    (verifiedApprovedCount + bayesianSmoothingCount);
  return {
    bayesianScore: Number(weighted.toFixed(4)),
    showBadge: true,
  };
}

export function computeRecommendedScore(
  item: RankableCatalogProduct,
  nowMs = Date.now(),
  minReviewsForBadge = 3
): number {
  const discountPct = computeGenuineDiscountPercent(
    item.pricePaise,
    item.compareAtPricePaise,
    Boolean(item.isGenuineMrp)
  );
  const discountPart = (discountPct / 100) * RECOMMENDED_RANKING_WEIGHTS.discountWeight;

  const { bayesianScore, showBadge } = computeBayesianRating(
    item.rawVerifiedAverageRating || 0,
    item.verifiedReviewCount || 0,
    minReviewsForBadge
  );
  const ratingPart = showBadge
    ? (Math.max(0, bayesianScore) / 5) * RECOMMENDED_RANKING_WEIGHTS.ratingWeight
    : 0;

  const createdMs = new Date(item.createdAt).getTime();
  const ageDays = Number.isFinite(createdMs) ? Math.max(0, (nowMs - createdMs) / 86_400_000) : 90;
  const recencyRatio = Math.max(0, 1 - ageDays / RECOMMENDED_RANKING_WEIGHTS.recencyWindowDays);
  const recencyPart = recencyRatio * RECOMMENDED_RANKING_WEIGHTS.recencyWeight;

  const featuredPart = item.isFeatured ? RECOMMENDED_RANKING_WEIGHTS.featuredWeight : 0;

  return Number((discountPart + ratingPart + recencyPart + featuredPart).toFixed(4));
}

export function expandSearchTerms(query: string): {
  normalizedQuery: string;
  rawTokens: string[];
  expandedTerms: string[];
} {
  const normalizedQuery = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalizedQuery) {
    return { normalizedQuery: '', rawTokens: [], expandedTerms: [] };
  }

  const rawTokens = Array.from(new Set(normalizedQuery.split(/\s+/).filter(Boolean)));
  const expanded = new Set<string>(rawTokens);
  expanded.add(normalizedQuery);

  for (const group of INDIAN_SEARCH_SYNONYM_GROUPS) {
    const matchedGroup = group.some(
      (phrase) => normalizedQuery.includes(phrase) || rawTokens.some((tok) => tok === phrase)
    );
    if (matchedGroup) {
      for (const synonym of group) {
        expanded.add(synonym);
      }
    }
  }

  return {
    normalizedQuery,
    rawTokens,
    expandedTerms: Array.from(expanded),
  };
}

/**
 * Computes relevance score for search matching.
 * Name matches strictly outrank category/collection matches, which outrank SKU/variants and description.
 */
export function computeSearchMatchScore(
  product: RankableCatalogProduct,
  rawQuery: string
): number {
  const { normalizedQuery, rawTokens, expandedTerms } = expandSearchTerms(rawQuery);
  if (!normalizedQuery) return 1;

  const name = (product.name || '').toLowerCase();
  const categoryName = (product.category?.name || '').toLowerCase();
  const collectionNames = (product.collections || []).map((c) => c.name.toLowerCase()).join(' ');
  const skuAndSlug = `${product.sku || ''} ${product.slug || ''}`.toLowerCase();
  const variantMeta = (product.variants || [])
    .map((v) => `${v.title || ''} ${v.size || ''} ${v.colour || ''} ${v.sku || ''}`.toLowerCase())
    .join(' ');
  const description = (product.description || '').toLowerCase();

  let score = 0;

  // Name match hierarchy (highest weight so name matches always beat description-only hits)
  if (name === normalizedQuery) score += 200;
  else if (name.includes(normalizedQuery)) score += 120;

  for (const tok of rawTokens) {
    if (name.includes(tok)) score += 60;
    else if (categoryName.includes(tok) || collectionNames.includes(tok)) score += 25;
    else if (skuAndSlug.includes(tok) || variantMeta.includes(tok)) score += 15;
    else if (description.includes(tok)) score += 6;
  }

  for (const syn of expandedTerms) {
    if (rawTokens.includes(syn) || syn === normalizedQuery) continue;
    if (name.includes(syn)) score += 30;
    else if (categoryName.includes(syn) || collectionNames.includes(syn)) score += 16;
    else if (skuAndSlug.includes(syn) || variantMeta.includes(syn)) score += 10;
    else if (description.includes(syn)) score += 4;
  }

  return score;
}

export function compareStableTieBreaker(
  a: { createdAt: string | Date; id: string },
  b: { createdAt: string | Date; id: string }
): number {
  const timeA = new Date(a.createdAt).getTime() || 0;
  const timeB = new Date(b.createdAt).getTime() || 0;
  if (timeB !== timeA) return timeB - timeA;
  return a.id.localeCompare(b.id);
}

/**
 * Pure non-mutating server-side sorter for storefront product listings.
 */
export function sortCatalogProducts<T extends RankableCatalogProduct>(
  items: ReadonlyArray<T>,
  options: {
    sort?: string | null;
    search?: string | null;
    minReviewsForBadge?: number;
    nowMs?: number;
  } = {}
): T[] {
  const sortMode = normalizeCatalogSort(options.sort);
  const searchQuery = (options.search || '').trim();
  const minReviews = options.minReviewsForBadge ?? 3;
  const nowMs = options.nowMs ?? Date.now();

  return [...items].sort((a, b) => {
    if (searchQuery && (sortMode === 'recommended' || sortMode === 'featured')) {
      const relDiff =
        computeSearchMatchScore(b, searchQuery) - computeSearchMatchScore(a, searchQuery);
      if (relDiff !== 0) return relDiff;
    }

    if (sortMode === 'price-asc') {
      const diff = a.pricePaise - b.pricePaise;
      if (diff !== 0) return diff;
      return compareStableTieBreaker(a, b);
    }

    if (sortMode === 'price-desc') {
      const diff = b.pricePaise - a.pricePaise;
      if (diff !== 0) return diff;
      return compareStableTieBreaker(a, b);
    }

    if (sortMode === 'newest') {
      return compareStableTieBreaker(a, b);
    }

    if (sortMode === 'best-deals') {
      const discA = computeGenuineDiscountPercent(a.pricePaise, a.compareAtPricePaise, Boolean(a.isGenuineMrp));
      const discB = computeGenuineDiscountPercent(b.pricePaise, b.compareAtPricePaise, Boolean(b.isGenuineMrp));
      if (discB !== discA) return discB - discA;
      const recDiff = computeRecommendedScore(b, nowMs, minReviews) - computeRecommendedScore(a, nowMs, minReviews);
      if (recDiff !== 0) return recDiff;
      return compareStableTieBreaker(a, b);
    }

    if (sortMode === 'top-rated') {
      const ratA = computeBayesianRating(a.rawVerifiedAverageRating || 0, a.verifiedReviewCount || 0, minReviews);
      const ratB = computeBayesianRating(b.rawVerifiedAverageRating || 0, b.verifiedReviewCount || 0, minReviews);
      if (ratB.bayesianScore !== ratA.bayesianScore) return ratB.bayesianScore - ratA.bayesianScore;
      const countDiff = (b.verifiedReviewCount || 0) - (a.verifiedReviewCount || 0);
      if (countDiff !== 0) return countDiff;
      return compareStableTieBreaker(a, b);
    }

    // Default: 'recommended' (and backwards-compatible 'featured' alias)
    const recDiff = computeRecommendedScore(b, nowMs, minReviews) - computeRecommendedScore(a, nowMs, minReviews);
    if (recDiff !== 0) return recDiff;
    return compareStableTieBreaker(a, b);
  });
}
