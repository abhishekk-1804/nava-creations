import { prisma } from '@nava/db';
import { isIsolatedTestGate } from './env-validator';
import { authRateLimiter } from './rate-limiter';

export type ProductGuardEntry =
  | { kind: 'PUBLISHED'; slug: string; publishAtMs: number | null; expiresAt: number }
  | { kind: 'DRAFT'; slug: string; publishAtMs: number | null; expiresAt: number }
  | { kind: 'ARCHIVED'; slug: string; expiresAt: number }
  | { kind: 'REDIRECT'; slug: string; redirectSlug: string; targetPublishAtMs: number | null; expiresAt: number }
  | { kind: 'MISSING'; slug: string; expiresAt: number };

export type CollectionGuardEntry =
  | { kind: 'PUBLISHED'; slug: string; publishAtMs: number | null; expiresAt: number }
  | { kind: 'UNPUBLISHED'; slug: string; publishAtMs: number | null; expiresAt: number }
  | { kind: 'MISSING'; slug: string; expiresAt: number };

const POSITIVE_TTL_MS = 45_000;
const NEGATIVE_TTL_MS = 15_000;
const MAX_PRODUCT_ENTRIES = 2000;
const MAX_COLLECTION_ENTRIES = 500;
const CATALOG_GUARD_MISS_LIMIT = 60;
const CATALOG_GUARD_WINDOW_SECONDS = 60;
const PREVIEW_RATE_LIMIT = 30;
const PREVIEW_RATE_WINDOW_SECONDS = 60;

export type ProductGuardResolution =
  | { entry: ProductGuardEntry; rateLimited?: false; cacheStatus: 'HIT' | 'MISS'; dbQueries: number }
  | { entry?: undefined; rateLimited: true; retryAfterSeconds: number; cacheStatus: 'RATE_LIMITED'; dbQueries: 0 };

export type CollectionGuardResolution =
  | { entry: CollectionGuardEntry; rateLimited?: false; cacheStatus: 'HIT' | 'MISS'; dbQueries: number }
  | { entry?: undefined; rateLimited: true; retryAfterSeconds: number; cacheStatus: 'RATE_LIMITED'; dbQueries: 0 };

async function checkCatalogMissRateLimit(
  clientIpKey?: string,
  bypass?: boolean
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  if (!clientIpKey || bypass) {
    return { allowed: true, retryAfterSeconds: 0 };
  }
  const rateKey = `catalog-guard:${clientIpKey}`;
  const status = await authRateLimiter.checkDistributed(
    rateKey,
    CATALOG_GUARD_MISS_LIMIT,
    CATALOG_GUARD_WINDOW_SECONDS
  );
  if (!status.allowed) {
    return { allowed: false, retryAfterSeconds: Math.max(1, status.resetInSeconds) };
  }
  await authRateLimiter.recordFailure(rateKey, CATALOG_GUARD_WINDOW_SECONDS);
  return { allowed: true, retryAfterSeconds: 0 };
}

export async function checkPreviewEndpointRateLimit(
  clientIpKey?: string
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  if (!clientIpKey) {
    return { allowed: true, retryAfterSeconds: 0 };
  }
  const rateKey = `catalog-preview:${clientIpKey}`;
  const status = await authRateLimiter.checkDistributed(
    rateKey,
    PREVIEW_RATE_LIMIT,
    PREVIEW_RATE_WINDOW_SECONDS
  );
  if (!status.allowed) {
    return { allowed: false, retryAfterSeconds: Math.max(1, status.resetInSeconds) };
  }
  await authRateLimiter.recordFailure(rateKey, PREVIEW_RATE_WINDOW_SECONDS);
  return { allowed: true, retryAfterSeconds: 0 };
}

interface CatalogGuardStore {
  products: Map<string, ProductGuardEntry>;
  collections: Map<string, CollectionGuardEntry>;
  totalDbQueries: number;
  totalCacheHits: number;
}

const globalForCatalogGuard = globalThis as unknown as {
  __nava_catalog_guard_store__?: CatalogGuardStore;
};

function getStore(): CatalogGuardStore {
  if (!globalForCatalogGuard.__nava_catalog_guard_store__) {
    globalForCatalogGuard.__nava_catalog_guard_store__ = {
      products: new Map(),
      collections: new Map(),
      totalDbQueries: 0,
      totalCacheHits: 0,
    };
  }
  return globalForCatalogGuard.__nava_catalog_guard_store__;
}

function setBounded<T>(map: Map<string, T>, key: string, value: T, maxSize: number): void {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function computeExpiry(now: number, baseTtlMs: number, publishAtMs: number | null): number {
  let expiresAt = now + baseTtlMs;
  if (publishAtMs !== null && publishAtMs > now && publishAtMs < expiresAt) {
    expiresAt = publishAtMs;
  }
  return expiresAt;
}

async function applyTestDbDelayIfEnabled(headers?: Headers): Promise<void> {
  if (!isIsolatedTestGate()) return;
  const raw = headers?.get('x-nava-test-db-delay-ms') || process.env.NAVA_TEST_DB_DELAY_MS || '';
  const delayMs = Number(raw);
  if (Number.isFinite(delayMs) && delayMs > 0) {
    await new Promise((r) => setTimeout(r, Math.min(2000, delayMs)));
  }
}

function isTestCacheBypass(headers?: Headers): boolean {
  return isIsolatedTestGate() && headers?.get('x-nava-test-cache-bypass') === '1';
}

function maybeThrowTestSimulatedDbError(headers?: Headers): void {
  if (isIsolatedTestGate() && headers?.get('x-nava-test-simulate-db-error') === '1') {
    throw new Error('SIMULATED_CATALOG_DB_FAILURE');
  }
}

export async function resolveProductGuardStatus(
  slug: string,
  options?: { headers?: Headers; skipCacheWrite?: boolean; clientIpKey?: string }
): Promise<ProductGuardResolution> {
  maybeThrowTestSimulatedDbError(options?.headers);
  const store = getStore();
  const key = slug.trim();
  const now = Date.now();
  const bypass = isTestCacheBypass(options?.headers);

  if (!bypass) {
    const cached = store.products.get(key);
    if (cached && cached.expiresAt > now) {
      // Refresh LRU position cleanly
      store.products.delete(key);
      store.products.set(key, cached);
      store.totalCacheHits += 1;
      return { entry: cached, cacheStatus: 'HIT', dbQueries: 0 };
    }
    if (cached) {
      store.products.delete(key);
    }
  }

  const rateLimit = await checkCatalogMissRateLimit(options?.clientIpKey, bypass);
  if (!rateLimit.allowed) {
    return {
      rateLimited: true,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
      cacheStatus: 'RATE_LIMITED',
      dbQueries: 0,
    };
  }

  let dbQueries = 0;
  await applyTestDbDelayIfEnabled(options?.headers);
  dbQueries += 1;
  store.totalDbQueries += 1;

  const prod = await prisma.product.findUnique({
    where: { slug: key },
    select: { slug: true, status: true, publishAt: true },
  });

  let entry: ProductGuardEntry;

  if (!prod) {
    await applyTestDbDelayIfEnabled(options?.headers);
    dbQueries += 1;
    store.totalDbQueries += 1;

    const redirectRow = await prisma.slugRedirect.findUnique({
      where: { oldSlug: key },
      include: { product: { select: { slug: true, status: true, publishAt: true } } },
    });

    const target = redirectRow?.product;
    const targetPubMs = target?.publishAt ? target.publishAt.getTime() : null;
    if (target && target.status === 'PUBLISHED' && (targetPubMs === null || targetPubMs <= Date.now())) {
      entry = {
        kind: 'REDIRECT',
        slug: key,
        redirectSlug: target.slug,
        targetPublishAtMs: targetPubMs,
        expiresAt: Date.now() + POSITIVE_TTL_MS,
      };
    } else {
      entry = {
        kind: 'MISSING',
        slug: key,
        expiresAt: computeExpiry(Date.now(), NEGATIVE_TTL_MS, targetPubMs),
      };
    }
  } else if (prod.status === 'ARCHIVED') {
    entry = {
      kind: 'ARCHIVED',
      slug: prod.slug,
      expiresAt: Date.now() + POSITIVE_TTL_MS,
    };
  } else if (prod.status === 'PUBLISHED') {
    const publishAtMs = prod.publishAt ? prod.publishAt.getTime() : null;
    entry = {
      kind: 'PUBLISHED',
      slug: prod.slug,
      publishAtMs,
      expiresAt: computeExpiry(Date.now(), POSITIVE_TTL_MS, publishAtMs),
    };
  } else {
    const publishAtMs = prod.publishAt ? prod.publishAt.getTime() : null;
    entry = {
      kind: 'DRAFT',
      slug: prod.slug,
      publishAtMs,
      expiresAt: computeExpiry(Date.now(), NEGATIVE_TTL_MS, publishAtMs),
    };
  }

  if (!bypass && !options?.skipCacheWrite) {
    setBounded(store.products, key, entry, MAX_PRODUCT_ENTRIES);
  }

  return { entry, cacheStatus: 'MISS', dbQueries };
}

export async function resolveCollectionGuardStatus(
  slug: string,
  options?: { headers?: Headers; skipCacheWrite?: boolean; clientIpKey?: string }
): Promise<CollectionGuardResolution> {
  maybeThrowTestSimulatedDbError(options?.headers);
  const store = getStore();
  const key = slug.trim();
  const now = Date.now();
  const bypass = isTestCacheBypass(options?.headers);

  if (!bypass) {
    const cached = store.collections.get(key);
    if (cached && cached.expiresAt > now) {
      store.collections.delete(key);
      store.collections.set(key, cached);
      store.totalCacheHits += 1;
      return { entry: cached, cacheStatus: 'HIT', dbQueries: 0 };
    }
    if (cached) {
      store.collections.delete(key);
    }
  }

  const rateLimit = await checkCatalogMissRateLimit(options?.clientIpKey, bypass);
  if (!rateLimit.allowed) {
    return {
      rateLimited: true,
      retryAfterSeconds: rateLimit.retryAfterSeconds,
      cacheStatus: 'RATE_LIMITED',
      dbQueries: 0,
    };
  }

  let dbQueries = 0;
  await applyTestDbDelayIfEnabled(options?.headers);
  dbQueries += 1;
  store.totalDbQueries += 1;

  const col = await prisma.collection.findUnique({
    where: { slug: key },
    select: { status: true, publishAt: true },
  });

  let entry: CollectionGuardEntry;
  if (!col) {
    entry = {
      kind: 'MISSING',
      slug: key,
      expiresAt: Date.now() + NEGATIVE_TTL_MS,
    };
  } else {
    const publishAtMs = col.publishAt ? col.publishAt.getTime() : null;
    if (col.status === 'PUBLISHED') {
      entry = {
        kind: 'PUBLISHED',
        slug: key,
        publishAtMs,
        expiresAt: computeExpiry(Date.now(), POSITIVE_TTL_MS, publishAtMs),
      };
    } else {
      entry = {
        kind: 'UNPUBLISHED',
        slug: key,
        publishAtMs,
        expiresAt: computeExpiry(Date.now(), NEGATIVE_TTL_MS, publishAtMs),
      };
    }
  }

  if (!bypass && !options?.skipCacheWrite) {
    setBounded(store.collections, key, entry, MAX_COLLECTION_ENTRIES);
  }

  return { entry, cacheStatus: 'MISS', dbQueries };
}

export function invalidateCatalogGuardCache(params?: {
  productSlugs?: (string | null | undefined)[];
  collectionSlugs?: (string | null | undefined)[];
}): void {
  const store = getStore();
  const pSlugs = (params?.productSlugs || [])
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .map((s) => s.trim());

  if (pSlugs.length > 0) {
    const slugSet = new Set(pSlugs);
    for (const s of slugSet) {
      store.products.delete(s);
    }
    for (const [k, v] of store.products.entries()) {
      if (v.kind === 'REDIRECT' && slugSet.has(v.redirectSlug)) {
        store.products.delete(k);
      }
    }
  }

  const cSlugs = (params?.collectionSlugs || [])
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    .map((s) => s.trim());

  if (cSlugs.length > 0) {
    for (const s of cSlugs) {
      store.collections.delete(s);
    }
  } else if (pSlugs.length === 0) {
    store.collections.clear();
  }
}

export function getCatalogGuardStats() {
  const store = getStore();
  return {
    totalDbQueries: store.totalDbQueries,
    totalCacheHits: store.totalCacheHits,
    productCacheSize: store.products.size,
    collectionCacheSize: store.collections.size,
  };
}
