import { prisma } from '@nava/db';
import { verifyProductTestToken } from './test-product-link';
import {
  PricingEngine,
  InventoryValidator,
  normalizePagination,
  buildPaginatedResult,
  ProductDto,
  CategoryDto,
  CollectionDto,
  ProductQueryOptions,
  PaginatedResult,
} from '@nava/domain';
import { ValidationError, NotFoundError, ConflictError } from '@nava/shared';
import {
  CatalogSortOption,
  computeBayesianRating,
  computeGenuineDiscountPercent,
  computeSearchMatchScore,
  expandSearchTerms,
  normalizeCatalogSort,
  sortCatalogProducts,
} from './catalog-ranking';
import { SettingsService } from './settings-service';
import {
  SAMPLE_PRODUCTS,
  SAMPLE_CATEGORIES,
  SAMPLE_COLLECTIONS,
} from './sample-data';

// Global singletons for in-memory catalog persistence during development/tests without DB
const globalForCatalog = globalThis as unknown as {
  __nava_memory_categories__?: CategoryDto[];
  __nava_memory_collections__?: CollectionDto[];
};

if (!globalForCatalog.__nava_memory_categories__) {
  globalForCatalog.__nava_memory_categories__ = JSON.parse(JSON.stringify(SAMPLE_CATEGORIES));
}

if (!globalForCatalog.__nava_memory_collections__) {
  globalForCatalog.__nava_memory_collections__ = JSON.parse(JSON.stringify(SAMPLE_COLLECTIONS));
}

const memoryCategories = globalForCatalog.__nava_memory_categories__!;
const memoryCollections = globalForCatalog.__nava_memory_collections__!;

export class DatabaseUnavailableError extends Error {
  constructor(message = 'Database is unconfigured or temporarily unreachable') {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

export interface CreateProductInput {
  name: string;
  slug?: string;
  shortDescription?: string | null;
  description?: string;
  highlights?: string[];
  materialsFinish?: string | null;
  occasionTags?: string[];
  tags?: string[];
  colourTags?: string[];
  careInstructions?: string | null;
  boxContents?: string | null;
  collectionIds?: string[];
  sku?: string;
  pricePaise: number;
  compareAtPricePaise?: number | null;
  costPricePaise?: number | null;
  categoryId: string;
  isFeatured?: boolean;
  isGenuineMrp?: boolean;
  isMadeToOrder?: boolean;
  leadTimeDays?: number | null;
  isCustomisable?: boolean;
  weightGrams?: number | null;
  packageSize?: string | null;
  giftEligible?: boolean;
  bulkEligible?: boolean;
  codEligibility?: 'INHERIT' | 'ALLOWED' | 'BLOCKED';
  seoTitle?: string | null;
  seoDescription?: string | null;
  publishAt?: string | Date | null;
  hideSoldOutSizes?: boolean;
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  initialStock?: number;
  images?: {
    url: string;
    publicId?: string | null;
    altText?: string | null;
    width?: number | null;
    height?: number | null;
    isPrimary?: boolean;
  }[];
  variants?: {
    sku: string;
    title: string;
    size?: string;
    colour?: string;
    pricePaise: number;
    mrpPaise: number;
    costPricePaise?: number | null;
    lowStockThreshold?: number | null;
    initialStock?: number;
  }[];
}

export interface UpdateProductInput {
  name?: string;
  slug?: string;
  shortDescription?: string | null;
  description?: string;
  highlights?: string[];
  materialsFinish?: string | null;
  occasionTags?: string[];
  tags?: string[];
  colourTags?: string[];
  careInstructions?: string | null;
  boxContents?: string | null;
  collectionIds?: string[];
  categoryId?: string;
  pricePaise?: number;
  compareAtPricePaise?: number | null;
  costPricePaise?: number | null;
  isFeatured?: boolean;
  isTest?: boolean;
  isGenuineMrp?: boolean;
  isMadeToOrder?: boolean;
  leadTimeDays?: number | null;
  isCustomisable?: boolean;
  weightGrams?: number | null;
  packageSize?: string | null;
  giftEligible?: boolean;
  bulkEligible?: boolean;
  codEligibility?: 'INHERIT' | 'ALLOWED' | 'BLOCKED';
  seoTitle?: string | null;
  seoDescription?: string | null;
  publishAt?: string | Date | null;
  hideSoldOutSizes?: boolean;
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  variants?: {
    id?: string;
    sku: string;
    title: string;
    size?: string | null;
    colour?: string | null;
    pricePaise: number;
    mrpPaise?: number | null;
    costPricePaise?: number | null;
    lowStockThreshold?: number | null;
    weightGrams?: number | null;
    availableQty?: number;
    initialStock?: number;
  }[];
}

export interface CreateCategoryInput {
  name: string;
  slug?: string;
  description?: string;
  imageUrl?: string | null;
  displayOrder?: number;
  parentId?: string | null;
  hsnCode?: string;
  isActive?: boolean;
}

export interface UpdateCategoryInput {
  name?: string;
  slug?: string;
  description?: string;
  imageUrl?: string | null;
  displayOrder?: number;
  parentId?: string | null;
  hsnCode?: string;
  isActive?: boolean;
}

export interface CreateCollectionInput {
  name: string;
  slug?: string;
  description?: string;
  coverImageUrl?: string;
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  displayOrder?: number;
  publishAt?: string | Date | null;
  productIds?: string[];
}

export interface UpdateCollectionInput {
  name?: string;
  description?: string;
  coverImageUrl?: string;
  status?: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  displayOrder?: number;
  publishAt?: string | Date | null;
  productIds?: string[];
  swapWithCollectionId?: string;
}

export function isDatabaseAvailable(): boolean {
  const url = process.env.DATABASE_URL;
  return Boolean(url && url.trim() !== '' && !url.includes('placeholder') && !url.includes('ep-sample'));
}

export function isDemoModePermitted(): boolean {
  // In production, fallback to fake inventory is STRICTLY FORBIDDEN unless NEXT_PUBLIC_DEMO_MODE === 'true'
  if (process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_DEMO_MODE !== 'true') {
    return false;
  }
  return true;
}

function checkReadAvailability() {
  if (!isDatabaseAvailable() && !isDemoModePermitted()) {
    throw new DatabaseUnavailableError(
      'Production database connection is offline. Mock inventory fallback is prohibited in production.'
    );
  }
}

function checkDatabaseConfigured() {
  if (!isDatabaseAvailable()) {
    throw new DatabaseUnavailableError();
  }
}

function generateSlug(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface StorefrontProductQueryOptions extends ProductQueryOptions {
  size?: string;
  minPricePaise?: number;
  maxPricePaise?: number;
  occasion?: string;
  material?: string;
  colour?: string;
  sort?: CatalogSortOption;
}

export class CatalogService {
  /**
   * Retrieves published products for public storefront listing.
   * Supports pagination, category, collection, size, price band, occasion, material, colour, sort, and search.
   */
  static async getPublishedProducts(
    options: StorefrontProductQueryOptions = {}
  ): Promise<PaginatedResult<ProductDto>> {
    const { page, limit, offset } = normalizePagination(options.page, options.limit);

    if (!isDatabaseAvailable()) {
      checkReadAvailability();
      let filtered = [...SAMPLE_PRODUCTS];

      if (options.categoryId) {
        filtered = filtered.filter(
          (p) => p.categoryId === options.categoryId || p.category?.slug === options.categoryId
        );
      }

      if (options.isFeatured !== undefined) {
        filtered = filtered.filter((p) => p.isFeatured === options.isFeatured);
      }

      if (options.collectionId) {
        filtered = filtered.filter((p) =>
          p.collections?.some((c) => c.id === options.collectionId || c.slug === options.collectionId)
        );
      }

      if (options.size) {
        const cleanSize = options.size.trim().toLowerCase();
        filtered = filtered.filter((p) =>
          p.variants?.some(
            (v) => v.isActive && ((v.size || '').toLowerCase().includes(cleanSize) || v.title.toLowerCase().includes(cleanSize))
          )
        );
      }

      if (options.minPricePaise !== undefined) {
        filtered = filtered.filter((p) => p.pricePaise >= options.minPricePaise!);
      }
      if (options.maxPricePaise !== undefined) {
        filtered = filtered.filter((p) => p.pricePaise <= options.maxPricePaise!);
      }

      if (options.colour) {
        const colTerm = options.colour.trim().toLowerCase();
        filtered = filtered.filter(
          (p) =>
            p.name.toLowerCase().includes(colTerm) ||
            (p.description || '').toLowerCase().includes(colTerm) ||
            p.variants?.some((v) => (v.colour || '').toLowerCase().includes(colTerm))
        );
      }

      if (options.occasion) {
        const occTerm = options.occasion.trim().toLowerCase();
        filtered = filtered.filter(
          (p) =>
            p.name.toLowerCase().includes(occTerm) ||
            (p.description || '').toLowerCase().includes(occTerm) ||
            (p.category?.name || '').toLowerCase().includes(occTerm) ||
            p.collections?.some((c) => c.name.toLowerCase().includes(occTerm))
        );
      }

      if (options.material) {
        const matTerm = options.material.trim().toLowerCase();
        filtered = filtered.filter(
          (p) => p.name.toLowerCase().includes(matTerm) || (p.description || '').toLowerCase().includes(matTerm)
        );
      }

      if (options.search && options.search.trim() !== '') {
        filtered = filtered.filter((p) => computeSearchMatchScore(p, options.search!) > 0);
      }

      const sortMode = normalizeCatalogSort(options.sort);
      const settings = await SettingsService.getSettings();
      const sorted = sortCatalogProducts(filtered, {
        sort: sortMode,
        search: options.search,
        minReviewsForBadge: settings.minReviewsForBadge,
      });

      const total = sorted.length;
      const paginated = sorted.slice(offset, offset + limit);
      return buildPaginatedResult(paginated, total, page, limit);
    }

    const now = new Date();
    const andConditions: any[] = [
      { status: 'PUBLISHED' },
      { isTest: false },
      { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
    ];

    if (options.categoryId) {
      andConditions.push({
        OR: [
          { categoryId: options.categoryId },
          { category: { slug: options.categoryId } },
        ],
      });
    }

    if (options.isFeatured !== undefined) {
      andConditions.push({ isFeatured: options.isFeatured });
    }

    if (options.collectionId) {
      andConditions.push({
        collections: {
          some: {
            OR: [
              { collectionId: options.collectionId },
              { collection: { slug: options.collectionId } },
            ],
          },
        },
      });
    }

    if (options.size && options.size.trim()) {
      const sz = options.size.trim();
      andConditions.push({
        variants: {
          some: {
            isActive: true,
            OR: [
              { size: { contains: sz, mode: 'insensitive' } },
              { title: { contains: sz, mode: 'insensitive' } },
            ],
          },
        },
      });
    }

    if (options.minPricePaise !== undefined) {
      andConditions.push({ pricePaise: { gte: options.minPricePaise } });
    }
    if (options.maxPricePaise !== undefined) {
      andConditions.push({ pricePaise: { lte: options.maxPricePaise } });
    }

    if (options.colour && options.colour.trim()) {
      const col = options.colour.trim();
      andConditions.push({
        OR: [
          { variants: { some: { isActive: true, colour: { contains: col, mode: 'insensitive' } } } },
          { name: { contains: col, mode: 'insensitive' } },
          { description: { contains: col, mode: 'insensitive' } },
        ],
      });
    }

    if (options.occasion && options.occasion.trim()) {
      const occ = options.occasion.trim();
      andConditions.push({
        OR: [
          { name: { contains: occ, mode: 'insensitive' } },
          { description: { contains: occ, mode: 'insensitive' } },
          { category: { name: { contains: occ, mode: 'insensitive' } } },
          { collections: { some: { collection: { name: { contains: occ, mode: 'insensitive' } } } } },
        ],
      });
    }

    if (options.material && options.material.trim()) {
      const mat = options.material.trim();
      andConditions.push({
        OR: [
          { name: { contains: mat, mode: 'insensitive' } },
          { description: { contains: mat, mode: 'insensitive' } },
        ],
      });
    }

    if (options.search && options.search.trim() !== '') {
      const { expandedTerms } = expandSearchTerms(options.search);
      const searchOrs: any[] = [];
      for (const term of expandedTerms) {
        searchOrs.push(
          { name: { contains: term, mode: 'insensitive' } },
          { description: { contains: term, mode: 'insensitive' } },
          { sku: { contains: term, mode: 'insensitive' } },
          { category: { name: { contains: term, mode: 'insensitive' } } },
          { collections: { some: { collection: { name: { contains: term, mode: 'insensitive' } } } } },
          { variants: { some: { isActive: true, colour: { contains: term, mode: 'insensitive' } } } }
        );
      }
      if (searchOrs.length > 0) {
        andConditions.push({ OR: searchOrs });
      }
    }

    const where: any = andConditions.length === 1 ? andConditions[0] : { AND: andConditions };

    const [products, reviewLogs, settings] = await Promise.all([
      prisma.product.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: {
          category: {
            select: { id: true, name: true, slug: true },
          },
          images: {
            orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }],
          },
          variants: {
            where: { isActive: true },
            include: {
              inventoryItem: true,
            },
          },
          collections: {
            include: {
              collection: {
                select: { id: true, name: true, slug: true },
              },
            },
          },
        },
      }),
      prisma.auditLog.findMany({
        where: {
          entity: 'PRODUCT_REVIEW',
          action: { in: ['SUBMIT_REVIEW', 'REVIEW'] },
        },
        select: { entityId: true, newValues: true },
      }),
      SettingsService.getSettings(),
    ]);

    const reviewAggMap = new Map<string, { sum: number; count: number }>();
    for (const log of reviewLogs) {
      const nv = (log.newValues as Record<string, any>) || {};
      if (
        !nv.rating ||
        nv.moderationStatus === 'REJECTED' ||
        nv.moderationStatus === 'HIDDEN' ||
        !nv.verifiedPurchase
      ) {
        continue;
      }
      const key = nv.productId || log.entityId;
      const curr = reviewAggMap.get(key) || { sum: 0, count: 0 };
      curr.sum += Number(nv.rating) || 0;
      curr.count += 1;
      reviewAggMap.set(key, curr);
    }

    const items: ProductDto[] = products.map((prod) => {
      const variantsDto = prod.variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        title: v.title,
        size: v.size,
        colour: v.colour,
        pricePaise: v.pricePaise,
        mrpPaise: v.mrpPaise,
        weightGrams: v.weightGrams,
        isActive: v.isActive,
        availableStock: v.inventoryItem
          ? InventoryValidator.calculateAvailableStock(v.inventoryItem)
          : 0,
      }));

      const totalAvailableStock = variantsDto.reduce(
        (sum, v) => sum + (v.availableStock || 0),
        0
      );

      const agg = reviewAggMap.get(prod.id);
      const verifiedCount = agg?.count || 0;
      const rawAverage = verifiedCount > 0 && agg ? agg.sum / verifiedCount : 0;
      const { bayesianScore, showBadge } = computeBayesianRating(
        rawAverage,
        verifiedCount,
        settings.minReviewsForBadge
      );
      const isGenuineMrp = Boolean(prod.isGenuineMrp);
      const genuineDiscountPercent = computeGenuineDiscountPercent(
        prod.pricePaise,
        prod.compareAtPricePaise,
        isGenuineMrp
      );

      return {
        id: prod.id,
        name: prod.name,
        slug: prod.slug,
        description: prod.description,
        sku: prod.sku,
        pricePaise: prod.pricePaise,
        compareAtPricePaise: prod.compareAtPricePaise,
        isGenuineMrp,
        status: prod.status,
        isFeatured: prod.isFeatured,
        isAvailable: prod.isAvailable && totalAvailableStock > 0,
        categoryId: prod.categoryId,
        category: prod.category,
        images: prod.images.map((img) => ({
          id: img.id,
          url: img.url,
          altText: img.altText,
          publicId: img.publicId,
          displayOrder: img.displayOrder,
          isPrimary: img.isPrimary,
        })),
        variants: variantsDto,
        collections: prod.collections.map((c) => ({
          id: c.collection.id,
          name: c.collection.name,
          slug: c.collection.slug,
        })),
        verifiedReviewCount: verifiedCount,
        rawVerifiedAverageRating: rawAverage,
        averageRating: showBadge ? Number(bayesianScore.toFixed(1)) : 0,
        ratingCount: showBadge ? verifiedCount : 0,
        bayesianRating: showBadge ? Number(bayesianScore.toFixed(2)) : 0,
        genuineDiscountPercent,
        createdAt: prod.createdAt.toISOString(),
        updatedAt: prod.updatedAt.toISOString(),
      };
    });

    let sortedItems = sortCatalogProducts(items, {
      sort: options.sort,
      search: options.search,
      minReviewsForBadge: settings.minReviewsForBadge,
    });

    if (options.collectionId && !options.sort) {
      const orderByProductId = new Map<string, number>();
      for (const prod of products) {
        const match = prod.collections.find(
          (cp) => cp.collectionId === options.collectionId || cp.collection.slug === options.collectionId
        );
        if (match) {
          orderByProductId.set(prod.id, match.displayOrder);
        }
      }
      sortedItems = [...items].sort((a, b) => {
        const oa = orderByProductId.get(a.id) ?? Number.MAX_SAFE_INTEGER;
        const ob = orderByProductId.get(b.id) ?? Number.MAX_SAFE_INTEGER;
        if (oa !== ob) return oa - ob;
        return a.name.localeCompare(b.name);
      });
    }

    const total = sortedItems.length;
    const paginatedItems = sortedItems.slice(offset, offset + limit);

    return buildPaginatedResult(paginatedItems, total, page, limit);
  }

  /**
   * Retrieves single published product by slug with complete details.
   */
  static async getProductBySlug(
    slug: string,
    options?: { testToken?: string | null }
  ): Promise<ProductDto | null> {
    if (!slug || slug.trim() === '') return null;
    const cleanSlug = slug.trim();

    if (!isDatabaseAvailable()) {
      checkReadAvailability();
      const found = SAMPLE_PRODUCTS.find((p) => p.slug === cleanSlug);
      return found ?? null;
    }

    const prod = await prisma.product.findUnique({
      where: { slug: cleanSlug },
      include: {
        category: {
          select: { id: true, name: true, slug: true },
        },
        images: {
          orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }],
        },
        variants: {
          where: { isActive: true },
          include: {
            inventoryItem: true,
          },
        },
        collections: {
          include: {
            collection: {
              select: { id: true, name: true, slug: true },
            },
          },
        },
      },
    });

    if (!prod) return null;
    const hasValidTestLink = prod.status === 'DRAFT' && verifyProductTestToken(prod.slug, options?.testToken);
    if (!hasValidTestLink && (prod.status !== 'PUBLISHED' || (prod.publishAt && prod.publishAt > new Date()))) {
      return null;
    }

    const variantsDto = prod.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      title: v.title,
      size: v.size,
      colour: v.colour,
      pricePaise: v.pricePaise,
      mrpPaise: v.mrpPaise,
      weightGrams: v.weightGrams,
      isActive: v.isActive,
      availableStock: v.inventoryItem
        ? InventoryValidator.calculateAvailableStock(v.inventoryItem)
        : 0,
    }));

    const totalAvailableStock = variantsDto.reduce(
      (sum, v) => sum + (v.availableStock || 0),
      0
    );

    return {
      id: prod.id,
      name: prod.name,
      slug: prod.slug,
      description: prod.description,
      sku: prod.sku,
      pricePaise: prod.pricePaise,
      compareAtPricePaise: prod.compareAtPricePaise,
      isGenuineMrp: Boolean(prod.isGenuineMrp),
      status: prod.status,
      isFeatured: prod.isFeatured,
      isAvailable: prod.isAvailable && totalAvailableStock > 0,
      categoryId: prod.categoryId,
      category: prod.category,
      images: prod.images.map((img) => ({
        id: img.id,
        url: img.url,
        altText: img.altText,
        publicId: img.publicId,
        displayOrder: img.displayOrder,
        isPrimary: img.isPrimary,
      })),
      variants: variantsDto,
      collections: prod.collections.map((c) => ({
        id: c.collection.id,
        name: c.collection.name,
        slug: c.collection.slug,
      })),
      createdAt: prod.createdAt.toISOString(),
      updatedAt: prod.updatedAt.toISOString(),
    };
  }

  /**
   * Retrieves single published product by product variant ID.
   */
  static async getProductByVariantId(variantId: string): Promise<ProductDto | null> {
    if (!variantId || variantId.trim() === '') return null;
    const cleanId = variantId.trim();

    if (!isDatabaseAvailable()) {
      checkReadAvailability();
      const found = SAMPLE_PRODUCTS.find((p) =>
        p.variants?.some((v) => v.id === cleanId) || p.id === cleanId
      );
      return found ?? null;
    }

    const variant = await prisma.productVariant.findUnique({
      where: { id: cleanId },
      include: {
        product: {
          include: {
            category: { select: { id: true, name: true, slug: true } },
            images: { orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }] },
            variants: { where: { isActive: true }, include: { inventoryItem: true } },
            collections: { include: { collection: { select: { id: true, name: true, slug: true } } } },
          },
        },
      },
    });

    if (!variant || !variant.product) return null;
    const prod = variant.product;

    const variantsDto = prod.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      title: v.title,
      size: v.size ?? null,
      colour: v.colour ?? null,
      pricePaise: v.pricePaise,
      mrpPaise: v.mrpPaise,
      weightGrams: v.weightGrams ?? null,
      isActive: v.isActive,
      availableStock: v.inventoryItem?.availableQty ?? 0,
    }));

    const isAvailable = variantsDto.some((v) => v.availableStock > 0);

    return {
      id: prod.id,
      name: prod.name,
      slug: prod.slug,
      description: prod.description ?? null,
      sku: variantsDto[0]?.sku ?? '',
      pricePaise: prod.pricePaise,
      compareAtPricePaise: prod.compareAtPricePaise,
      status: prod.status as 'DRAFT' | 'PUBLISHED' | 'ARCHIVED',
      isFeatured: prod.isFeatured,
      isAvailable,
      categoryId: prod.categoryId,
      category: prod.category
        ? {
            id: prod.category.id,
            name: prod.category.name,
            slug: prod.category.slug,
          }
        : undefined,
      images: prod.images.map((img) => ({
        id: img.id,
        url: img.url,
        altText: img.altText,
        publicId: img.publicId,
        displayOrder: img.displayOrder,
        isPrimary: img.isPrimary,
      })),
      variants: variantsDto,
      collections: prod.collections.map((c) => ({
        id: c.collection.id,
        name: c.collection.name,
        slug: c.collection.slug,
      })),
      createdAt: prod.createdAt.toISOString(),
      updatedAt: prod.updatedAt.toISOString(),
    };
  }

  /**
   * Lists active categories in hierarchical order.
   */
  static async getCategories(): Promise<CategoryDto[]> {
    if (!isDatabaseAvailable()) {
      checkReadAvailability();
      const categoryMap = new Map<string, CategoryDto>();
      const roots: CategoryDto[] = [];

      for (const cat of memoryCategories) {
        if (!cat.isActive) continue;
        if (
          cat.name.startsWith('Conc Cat') ||
          cat.slug.startsWith('conc-cat-') ||
          cat.name.startsWith('Integration Test') ||
          cat.slug.startsWith('integration-test')
        ) continue;
        categoryMap.set(cat.id, {
          ...cat,
          children: [],
        });
      }

      for (const cat of categoryMap.values()) {
        if (cat.parentId && categoryMap.has(cat.parentId)) {
          categoryMap.get(cat.parentId)!.children!.push(cat);
        } else {
          roots.push(cat);
        }
      }

      return roots;
    }

    const categories = await prisma.category.findMany({
      where: {
        isActive: true,
        NOT: [
          { name: { startsWith: 'Conc Cat' } },
          { slug: { startsWith: 'conc-cat-' } },
          { name: { startsWith: 'Integration Test' } },
          { slug: { startsWith: 'integration-test' } },
          { slug: { startsWith: 'test-cat-' } },
          { name: { startsWith: 'Inv Cat ' } },
          { name: { startsWith: 'Variants Cat ' } },
          { name: { startsWith: 'Test Category ' } },
        ],
      },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    });

    const categoryMap = new Map<string, CategoryDto>();
    const roots: CategoryDto[] = [];

    for (const cat of categories) {
      if (
        cat.name.startsWith('Conc Cat') ||
        cat.slug.startsWith('conc-cat-') ||
        cat.name.startsWith('Integration Test') ||
        cat.slug.startsWith('integration-test') ||
        cat.slug.startsWith('test-cat-') ||
        cat.name.startsWith('Inv Cat ') ||
        cat.name.startsWith('Variants Cat ') ||
        cat.name.startsWith('Test Category ')
      ) continue;
      categoryMap.set(cat.id, {
        id: cat.id,
        name: cat.name,
        slug: cat.slug,
        description: cat.description,
        imageUrl: cat.imageUrl,
        displayOrder: cat.displayOrder,
        parentId: cat.parentId,
        hsnCode: cat.hsnCode,
        isActive: cat.isActive,
        children: [],
      });
    }

    for (const cat of categoryMap.values()) {
      if (cat.parentId && categoryMap.has(cat.parentId)) {
        categoryMap.get(cat.parentId)!.children!.push(cat);
      } else {
        roots.push(cat);
      }
    }

    return roots;
  }

  /**
   * Lists all categories in flat format (for admin dropdowns and management).
   */
  static async getAllCategoriesFlat(includeInactive = false): Promise<CategoryDto[]> {
    if (!isDatabaseAvailable()) {
      checkReadAvailability();
      return memoryCategories
        .filter((c) => includeInactive || c.isActive)
        .sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0) || a.name.localeCompare(b.name))
        .map((c) => ({ ...c }));
    }

    const categories = await prisma.category.findMany({
      where: includeInactive ? undefined : { isActive: true },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: { products: true },
        },
      },
    });

    return categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      imageUrl: c.imageUrl,
      displayOrder: c.displayOrder,
      productCount: c._count.products,
      parentId: c.parentId,
      hsnCode: c.hsnCode,
      isActive: c.isActive,
      children: [],
    }));
  }

  /**
   * Creates a new product category.
   */
  static async createCategory(input: CreateCategoryInput): Promise<CategoryDto> {
    if (!input.name || input.name.trim() === '') {
      throw new ValidationError('Category name is required');
    }

    const slug = input.slug ? generateSlug(input.slug) : generateSlug(input.name);

    if (!isDatabaseAvailable()) {
      const existing = memoryCategories.find((c) => c.slug === slug);
      if (existing) {
        throw new ConflictError(`Category with slug "${slug}" already exists`);
      }

      const maxOrder = memoryCategories.reduce((m, c) => Math.max(m, c.displayOrder ?? 0), 0);
      const newCat: CategoryDto = {
        id: `cat-${Date.now()}`,
        name: input.name.trim(),
        slug,
        description: input.description?.trim() || null,
        imageUrl: input.imageUrl?.trim() || null,
        displayOrder:
          typeof input.displayOrder === 'number' && Number.isFinite(input.displayOrder)
            ? Math.max(0, Math.round(input.displayOrder))
            : maxOrder + 1,
        productCount: 0,
        parentId: input.parentId || null,
        hsnCode: input.hsnCode?.trim() || '7117',
        isActive: input.isActive ?? true,
        children: [],
      };
      memoryCategories.push(newCat);
      return newCat;
    }

    const existingSlug = await prisma.category.findUnique({ where: { slug } });
    if (existingSlug) {
      throw new ConflictError(`Category with slug "${slug}" already exists`);
    }

    let nextOrder =
      typeof input.displayOrder === 'number' && Number.isFinite(input.displayOrder)
        ? Math.max(0, Math.round(input.displayOrder))
        : undefined;
    if (nextOrder === undefined) {
      const agg = await prisma.category.aggregate({ _max: { displayOrder: true } });
      nextOrder = (agg._max.displayOrder ?? 0) + 1;
    }

    const cat = await prisma.category.create({
      data: {
        name: input.name.trim(),
        slug,
        description: input.description?.trim() || null,
        imageUrl: input.imageUrl?.trim() || null,
        displayOrder: nextOrder,
        parentId: input.parentId || null,
        hsnCode: input.hsnCode?.trim() || '7117',
        isActive: input.isActive ?? true,
      },
    });

    return {
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      description: cat.description,
      imageUrl: cat.imageUrl,
      displayOrder: cat.displayOrder,
      productCount: 0,
      parentId: cat.parentId,
      hsnCode: cat.hsnCode,
      isActive: cat.isActive,
      children: [],
    };
  }

  /**
   * Updates an existing category.
   */
  static async updateCategory(id: string, input: UpdateCategoryInput): Promise<CategoryDto> {
    if (!isDatabaseAvailable()) {
      const cat = memoryCategories.find((c) => c.id === id);
      if (!cat) {
        throw new NotFoundError(`Category with ID ${id} not found`);
      }
      if (input.name !== undefined) cat.name = input.name.trim();
      if (input.slug !== undefined) cat.slug = generateSlug(input.slug);
      if (input.description !== undefined) cat.description = input.description?.trim() || null;
      if (input.imageUrl !== undefined) cat.imageUrl = input.imageUrl?.trim() || null;
      if (input.displayOrder !== undefined && Number.isFinite(input.displayOrder)) {
        cat.displayOrder = Math.max(0, Math.round(input.displayOrder));
      }
      if (input.parentId !== undefined) cat.parentId = input.parentId;
      if (input.hsnCode !== undefined) cat.hsnCode = input.hsnCode?.trim() || null;
      if (input.isActive !== undefined) cat.isActive = Boolean(input.isActive);
      return { ...cat };
    }

    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Category with ID ${id} not found`);
    }

    if (input.parentId === id) {
      throw new ValidationError('A category cannot be placed inside itself.');
    }

    const data: Record<string, unknown> = {};
    if (input.name !== undefined) data.name = input.name.trim();
    if (input.slug !== undefined) data.slug = generateSlug(input.slug);
    if (input.description !== undefined) data.description = input.description?.trim() || null;
    if (input.imageUrl !== undefined) data.imageUrl = input.imageUrl?.trim() || null;
    if (input.displayOrder !== undefined && Number.isFinite(input.displayOrder)) {
      data.displayOrder = Math.max(0, Math.round(input.displayOrder));
    }
    if (input.parentId !== undefined) data.parentId = input.parentId;
    if (input.hsnCode !== undefined) data.hsnCode = input.hsnCode?.trim() || null;
    if (input.isActive !== undefined) data.isActive = Boolean(input.isActive);

    const updated = await prisma.category.update({
      where: { id },
      data,
      include: {
        _count: {
          select: { products: true },
        },
      },
    });

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      description: updated.description,
      imageUrl: updated.imageUrl,
      displayOrder: updated.displayOrder,
      productCount: updated._count.products,
      parentId: updated.parentId,
      hsnCode: updated.hsnCode,
      isActive: updated.isActive,
      children: [],
    };
  }

  /**
   * Merges all products and child categories from a source category into a destination category, then archives source.
   */
  static async mergeCategories(
    sourceId: string,
    targetId: string
  ): Promise<{
    mergedProductsCount: number;
    reassignedChildrenCount: number;
    sourceCategory: CategoryDto;
    targetCategory: CategoryDto;
  }> {
    if (!sourceId || !targetId) {
      throw new ValidationError('Both source and destination categories are required.');
    }
    if (sourceId === targetId) {
      throw new ValidationError('Source and destination categories must be different.');
    }
    checkDatabaseConfigured();

    return prisma.$transaction(async (tx) => {
      const [source, target] = await Promise.all([
        tx.category.findUnique({ where: { id: sourceId } }),
        tx.category.findUnique({ where: { id: targetId } }),
      ]);
      if (!source) {
        throw new NotFoundError(`Source category with ID ${sourceId} not found`);
      }
      if (!target) {
        throw new NotFoundError(`Destination category with ID ${targetId} not found`);
      }

      const [prodRes, childRes] = await Promise.all([
        tx.product.updateMany({
          where: { categoryId: sourceId },
          data: { categoryId: targetId },
        }),
        tx.category.updateMany({
          where: { parentId: sourceId, id: { not: targetId } },
          data: { parentId: targetId },
        }),
      ]);

      await tx.category.updateMany({
        where: { id: targetId, parentId: sourceId },
        data: { parentId: null },
      });

      const archivedSource = await tx.category.update({
        where: { id: sourceId },
        data: { isActive: false },
      });

      const targetWithCount = await tx.category.findUniqueOrThrow({
        where: { id: targetId },
        include: { _count: { select: { products: true } } },
      });

      return {
        mergedProductsCount: prodRes.count,
        reassignedChildrenCount: childRes.count,
        sourceCategory: {
          id: archivedSource.id,
          name: archivedSource.name,
          slug: archivedSource.slug,
          description: archivedSource.description,
          imageUrl: archivedSource.imageUrl,
          displayOrder: archivedSource.displayOrder,
          productCount: 0,
          parentId: archivedSource.parentId,
          hsnCode: archivedSource.hsnCode,
          isActive: archivedSource.isActive,
          children: [],
        },
        targetCategory: {
          id: targetWithCount.id,
          name: targetWithCount.name,
          slug: targetWithCount.slug,
          description: targetWithCount.description,
          imageUrl: targetWithCount.imageUrl,
          displayOrder: targetWithCount.displayOrder,
          productCount: targetWithCount._count.products,
          parentId: targetWithCount.parentId,
          hsnCode: targetWithCount.hsnCode,
          isActive: targetWithCount.isActive,
          children: [],
        },
      };
    });
  }

  /**
   * Lists published collections for merchandising.
   */
  static async getPublishedCollections(): Promise<CollectionDto[]> {
    return this.getAllCollections(false);
  }

  /**
   * Lists collections for merchandising, optionally including drafts.
   */
  static async getAllCollections(includeUnpublished = true): Promise<CollectionDto[]> {
    if (!isDatabaseAvailable()) {
      checkReadAvailability();
      return memoryCollections
        .filter((c) => includeUnpublished || c.status === 'PUBLISHED')
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((c) => ({ ...c }));
    }

    const now = new Date();
    const collections = await prisma.collection.findMany({
      where: includeUnpublished
        ? undefined
        : {
            status: 'PUBLISHED',
            OR: [{ publishAt: null }, { publishAt: { lte: now } }],
          },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: { products: true },
        },
        products: {
          orderBy: { displayOrder: 'asc' },
          include: {
            product: {
              select: {
                id: true,
                name: true,
                slug: true,
                pricePaise: true,
                status: true,
              },
            },
          },
        },
      },
    });

    return collections.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      coverImageUrl: c.coverImageUrl,
      status: c.status,
      displayOrder: c.displayOrder,
      publishAt: c.publishAt ? c.publishAt.toISOString() : null,
      productCount: c._count.products,
      products: c.products.map((cp) => ({
        id: cp.product.id,
        name: cp.product.name,
        slug: cp.product.slug,
        pricePaise: cp.product.pricePaise,
        status: cp.product.status,
        displayOrder: cp.displayOrder,
      })),
    }));
  }

  /**
   * Creates a new merchandising collection.
   */
  static async createCollection(input: CreateCollectionInput): Promise<CollectionDto> {
    if (!input.name || input.name.trim() === '') {
      throw new ValidationError('Collection name is required');
    }

    const parsedPublishAt = input.publishAt ? new Date(input.publishAt) : null;
    if (parsedPublishAt && Number.isNaN(parsedPublishAt.getTime())) {
      throw new ValidationError('Invalid publishAt date/time');
    }

    const slug = input.slug ? generateSlug(input.slug) : generateSlug(input.name);

    if (!isDatabaseAvailable()) {
      const existing = memoryCollections.find((c) => c.slug === slug);
      if (existing) {
        throw new ConflictError(`Collection with slug "${slug}" already exists`);
      }

      const maxOrder = memoryCollections.reduce((m, c) => Math.max(m, c.displayOrder ?? 0), 0);
      const targetOrder =
        input.displayOrder !== undefined && input.displayOrder !== null
          ? Math.round(input.displayOrder)
          : maxOrder + 1;
      if (targetOrder < 0) {
        throw new ValidationError('Display order must be zero or positive.');
      }
      if (input.status !== 'ARCHIVED') {
        const orderConflict = memoryCollections.find(
          (c) => c.status !== 'ARCHIVED' && c.displayOrder === targetOrder
        );
        if (orderConflict) {
          throw new ConflictError(
            `Display order ${targetOrder} is already assigned to "${orderConflict.name}". Please choose a different number.`
          );
        }
      }

      const newCol: CollectionDto = {
        id: `col-${Date.now()}`,
        name: input.name.trim(),
        slug,
        description: input.description?.trim() || null,
        coverImageUrl: input.coverImageUrl?.trim() || null,
        status: input.status || 'DRAFT',
        displayOrder: targetOrder,
        publishAt: parsedPublishAt ? parsedPublishAt.toISOString() : null,
        productCount: 0,
        products: [],
      };
      memoryCollections.push(newCol);
      return newCol;
    }

    const existingSlug = await prisma.collection.findUnique({ where: { slug } });
    if (existingSlug) {
      throw new ConflictError(`Collection with slug "${slug}" already exists`);
    }

    const targetStatus = input.status || 'DRAFT';
    let targetOrder: number;
    if (input.displayOrder !== undefined && input.displayOrder !== null) {
      if (!Number.isFinite(input.displayOrder) || input.displayOrder < 0) {
        throw new ValidationError('Display order must be a non-negative number.');
      }
      targetOrder = Math.round(input.displayOrder);
      if (targetStatus !== 'ARCHIVED') {
        const collision = await prisma.collection.findFirst({
          where: {
            displayOrder: targetOrder,
            status: { not: 'ARCHIVED' },
          },
          select: { id: true, name: true },
        });
        if (collision) {
          throw new ConflictError(
            `Display order ${targetOrder} is already assigned to "${collision.name}". Please choose a unique order number.`
          );
        }
      }
    } else {
      const maxAgg = await prisma.collection.aggregate({
        where: { status: { not: 'ARCHIVED' } },
        _max: { displayOrder: true },
      });
      targetOrder = (maxAgg._max.displayOrder ?? 0) + 1;
    }

    const uniqueProductIds = Array.from(new Set((input.productIds || []).filter(Boolean)));
    const created = await prisma.$transaction(async (tx) => {
      const col = await tx.collection.create({
        data: {
          name: input.name.trim(),
          slug,
          description: input.description?.trim() || null,
          coverImageUrl: input.coverImageUrl?.trim() || null,
          status: targetStatus,
          displayOrder: targetOrder,
          publishAt: parsedPublishAt,
        },
      });

      if (uniqueProductIds.length > 0) {
        const validProducts = await tx.product.findMany({
          where: { id: { in: uniqueProductIds } },
          select: { id: true },
        });
        const validSet = new Set(validProducts.map((p) => p.id));
        const orderedValidIds = uniqueProductIds.filter((pid) => validSet.has(pid));
        if (orderedValidIds.length > 0) {
          await tx.collectionProduct.createMany({
            data: orderedValidIds.map((productId, idx) => ({
              collectionId: col.id,
              productId,
              displayOrder: idx,
            })),
          });
        }
      }

      return tx.collection.findUniqueOrThrow({
        where: { id: col.id },
        include: {
          _count: { select: { products: true } },
          products: {
            orderBy: { displayOrder: 'asc' },
            include: {
              product: { select: { id: true, name: true, slug: true, pricePaise: true, status: true } },
            },
          },
        },
      });
    });

    return {
      id: created.id,
      name: created.name,
      slug: created.slug,
      description: created.description,
      coverImageUrl: created.coverImageUrl,
      status: created.status,
      displayOrder: created.displayOrder,
      publishAt: created.publishAt ? created.publishAt.toISOString() : null,
      productCount: created._count.products,
      products: created.products.map((cp) => ({
        id: cp.product.id,
        name: cp.product.name,
        slug: cp.product.slug,
        pricePaise: cp.product.pricePaise,
        status: cp.product.status,
        displayOrder: cp.displayOrder,
      })),
    };
  }

  /**
   * Updates an existing merchandising collection.
   */
  static async updateCollection(id: string, input: UpdateCollectionInput): Promise<CollectionDto> {
    if (!isDatabaseAvailable()) {
      const col = memoryCollections.find((c) => c.id === id);
      if (!col) {
        throw new NotFoundError(`Collection with ID ${id} not found`);
      }
      if (input.name !== undefined) col.name = input.name.trim();
      if (input.description !== undefined) col.description = input.description?.trim() || null;
      if (input.coverImageUrl !== undefined) col.coverImageUrl = input.coverImageUrl?.trim() || null;
      if (input.status !== undefined) col.status = input.status;
      if (input.displayOrder !== undefined) col.displayOrder = input.displayOrder;
      if (input.publishAt !== undefined) {
        col.publishAt = input.publishAt ? new Date(input.publishAt).toISOString() : null;
      }
      return { ...col };
    }

    const existing = await prisma.collection.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Collection with ID ${id} not found`);
    }

    if (input.swapWithCollectionId) {
      const peerId = input.swapWithCollectionId;
      const updated = await prisma.$transaction(async (tx) => {
        const peer = await tx.collection.findUnique({ where: { id: peerId } });
        if (!peer) {
          throw new NotFoundError(`Target collection with ID ${peerId} not found`);
        }
        await tx.collection.update({ where: { id }, data: { displayOrder: peer.displayOrder } });
        await tx.collection.update({ where: { id: peerId }, data: { displayOrder: existing.displayOrder } });
        return tx.collection.findUniqueOrThrow({
          where: { id },
          include: {
            _count: { select: { products: true } },
            products: {
              orderBy: { displayOrder: 'asc' },
              include: {
                product: { select: { id: true, name: true, slug: true, pricePaise: true, status: true } },
              },
            },
          },
        });
      });

      return {
        id: updated.id,
        name: updated.name,
        slug: updated.slug,
        description: updated.description,
        coverImageUrl: updated.coverImageUrl,
        status: updated.status,
        displayOrder: updated.displayOrder,
        publishAt: updated.publishAt ? updated.publishAt.toISOString() : null,
        productCount: updated._count.products,
        products: updated.products.map((cp) => ({
          id: cp.product.id,
          name: cp.product.name,
          slug: cp.product.slug,
          pricePaise: cp.product.pricePaise,
          status: cp.product.status,
          displayOrder: cp.displayOrder,
        })),
      };
    }

    let parsedPublishAt: Date | null | undefined = undefined;
    if (input.publishAt !== undefined) {
      parsedPublishAt = input.publishAt ? new Date(input.publishAt) : null;
      if (parsedPublishAt && Number.isNaN(parsedPublishAt.getTime())) {
        throw new ValidationError('Invalid publishAt date/time');
      }
    }

    const resultingStatus = input.status ?? existing.status;
    let targetOrder = existing.displayOrder;
    if (input.displayOrder !== undefined && input.displayOrder !== null) {
      if (!Number.isFinite(input.displayOrder) || input.displayOrder < 0) {
        throw new ValidationError('Display order must be a non-negative number.');
      }
      targetOrder = Math.round(input.displayOrder);
    }

    if (
      resultingStatus !== 'ARCHIVED' &&
      (input.displayOrder !== undefined || existing.status !== resultingStatus)
    ) {
      const collision = await prisma.collection.findFirst({
        where: {
          id: { not: id },
          displayOrder: targetOrder,
          status: { not: 'ARCHIVED' },
        },
        select: { id: true, name: true },
      });
      if (collision) {
        throw new ConflictError(
          `Display order ${targetOrder} is already assigned to "${collision.name}". Please choose a unique order number.`
        );
      }
    }

    const data: Record<string, unknown> = {};
    if (input.name !== undefined) data.name = input.name.trim();
    if (input.description !== undefined) data.description = input.description?.trim() || null;
    if (input.coverImageUrl !== undefined) data.coverImageUrl = input.coverImageUrl?.trim() || null;
    if (input.status !== undefined) data.status = input.status;
    if (input.displayOrder !== undefined) data.displayOrder = targetOrder;
    if (parsedPublishAt !== undefined) data.publishAt = parsedPublishAt;

    const updated = await prisma.$transaction(async (tx) => {
      if (Object.keys(data).length > 0) {
        await tx.collection.update({ where: { id }, data });
      }
      if (input.productIds !== undefined) {
        const uniqueProductIds = Array.from(new Set(input.productIds.filter(Boolean)));
        await tx.collectionProduct.deleteMany({ where: { collectionId: id } });
        if (uniqueProductIds.length > 0) {
          const validProducts = await tx.product.findMany({
            where: { id: { in: uniqueProductIds } },
            select: { id: true },
          });
          const validSet = new Set(validProducts.map((p) => p.id));
          const orderedValidIds = uniqueProductIds.filter((pid) => validSet.has(pid));
          if (orderedValidIds.length > 0) {
            await tx.collectionProduct.createMany({
              data: orderedValidIds.map((productId, idx) => ({
                collectionId: id,
                productId,
                displayOrder: idx,
              })),
            });
          }
        }
      }
      return tx.collection.findUniqueOrThrow({
        where: { id },
        include: {
          _count: { select: { products: true } },
          products: {
            orderBy: { displayOrder: 'asc' },
            include: {
              product: { select: { id: true, name: true, slug: true, pricePaise: true, status: true } },
            },
          },
        },
      });
    });

    return {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      description: updated.description,
      coverImageUrl: updated.coverImageUrl,
      status: updated.status,
      displayOrder: updated.displayOrder,
      publishAt: updated.publishAt ? updated.publishAt.toISOString() : null,
      productCount: updated._count.products,
      products: updated.products.map((cp) => ({
        id: cp.product.id,
        name: cp.product.name,
        slug: cp.product.slug,
        pricePaise: cp.product.pricePaise,
        status: cp.product.status,
        displayOrder: cp.displayOrder,
      })),
    };
  }

  /**
   * Retrieves products in a collection with pagination.
   */
  static async getCollectionProducts(
    slug: string,
    options: { page?: number; limit?: number } = {}
  ): Promise<{ collection: CollectionDto; products: PaginatedResult<ProductDto> } | null> {
    const cleanSlug = slug.trim();
    let collection: CollectionDto | undefined;

    if (!isDatabaseAvailable()) {
      checkReadAvailability();
      collection = SAMPLE_COLLECTIONS.find((c) => c.slug === cleanSlug);
    } else {
      const dbCol = await prisma.collection.findUnique({
        where: { slug: cleanSlug },
      });
      const now = new Date();
      if (dbCol && dbCol.status === 'PUBLISHED' && (!dbCol.publishAt || dbCol.publishAt <= now)) {
        collection = {
          id: dbCol.id,
          name: dbCol.name,
          slug: dbCol.slug,
          description: dbCol.description,
          coverImageUrl: dbCol.coverImageUrl,
          status: dbCol.status,
          displayOrder: dbCol.displayOrder,
          publishAt: dbCol.publishAt ? dbCol.publishAt.toISOString() : null,
        };
      }
    }

    if (!collection || collection.status !== 'PUBLISHED') {
      // Fallback: check if an active category matching this slug exists to present as a curated collection
      const allCategories = await this.getAllCategoriesFlat(true);
      const matchingCat = allCategories.find((c: CategoryDto) => c.slug === cleanSlug);
      if (matchingCat && matchingCat.isActive) {
        const catCollection: CollectionDto = {
          id: `col-${matchingCat.id}`,
          name: matchingCat.name,
          slug: matchingCat.slug,
          description: matchingCat.description || `Curated artisanal collection featuring handcrafted ${matchingCat.name}.`,
          coverImageUrl: '/branding/sample-chuda-1.jpg',
          status: 'PUBLISHED',
          displayOrder: 99,
        };

        const productsResult = await this.getPublishedProducts({
          categoryId: matchingCat.id,
          page: options.page,
          limit: options.limit,
        });

        return {
          collection: catCollection,
          products: productsResult,
        };
      }

      return null;
    }

    const productsResult = await this.getPublishedProducts({
      collectionId: collection.id,
      page: options.page,
      limit: options.limit,
    });

    return {
      collection,
      products: productsResult,
    };
  }

  // ---------------------------------------------------------------------------
  // Administrative Operations (Strictly Authenticated)
  // ---------------------------------------------------------------------------

  /**
   * Creates a new product with server-authoritative price validation and inventory initialization.
   */
  static async createProduct(input: CreateProductInput): Promise<ProductDto> {
    checkDatabaseConfigured();
    if (!input.name || input.name.trim() === '') {
      throw new ValidationError('Product name is required');
    }

    const pricing = PricingEngine.validatePricingPair(
      input.pricePaise,
      input.compareAtPricePaise
    );
    if (pricing.isFailure) {
      throw pricing.error;
    }

    const category = await prisma.category.findUnique({
      where: { id: input.categoryId },
    });
    if (!category) {
      throw new NotFoundError(`Category with ID ${input.categoryId} not found`);
    }

    const slug = input.slug ? generateSlug(input.slug) : generateSlug(input.name);
    const existingSlug = await prisma.product.findUnique({ where: { slug } });
    if (existingSlug) {
      throw new ConflictError(`Product with slug "${slug}" already exists`);
    }

    const targetStatus = input.status || 'DRAFT';
    if (targetStatus === 'PUBLISHED') {
      if (!input.images || input.images.length === 0) {
        throw new ValidationError('Cannot publish a product without at least one photo.');
      }
      if (pricing.value.price.paise <= 0) {
        throw new ValidationError('Selling price must be greater than zero before publishing.');
      }
    }

    if (input.variants && input.variants.length > 0) {
      const seen = new Set<string>();
      const skus = input.variants.map((v) => v.sku.trim()).filter(Boolean);
      if (skus.length !== input.variants.length) {
        throw new ValidationError('Every size variant must have a non-empty SKU.');
      }
      for (const s of skus) {
        const up = s.toUpperCase();
        if (seen.has(up)) {
          throw new ConflictError(`Duplicate SKU "${s}" within this product's variants.`);
        }
        seen.add(up);
      }
      const existingSku = await prisma.productVariant.findFirst({
        where: { sku: { in: skus } },
        select: { sku: true, product: { select: { name: true } } },
      });
      if (existingSku) {
        throw new ConflictError(`SKU "${existingSku.sku}" is already used by "${existingSku.product.name}".`);
      }
    }

    const parsedPublishAt = input.publishAt ? new Date(input.publishAt) : null;
    if (parsedPublishAt && Number.isNaN(parsedPublishAt.getTime())) {
      throw new ValidationError('Invalid publishAt timestamp.');
    }

    const created = await prisma.$transaction(async (tx) => {
      const prod = await tx.product.create({
        data: {
          name: input.name.trim(),
          slug,
          shortDescription: input.shortDescription ?? null,
          description: input.description,
          highlights: input.highlights ?? [],
          materialsFinish: input.materialsFinish ?? null,
          occasionTags: input.occasionTags ?? input.tags ?? [],
          colourTags: input.colourTags ?? [],
          careInstructions: input.careInstructions ?? null,
          boxContents: input.boxContents ?? null,
          sku: input.sku,
          pricePaise: pricing.value.price.paise,
          compareAtPricePaise: pricing.value.compareAtPrice?.paise ?? null,
          costPricePaise: input.costPricePaise ?? null,
          status: targetStatus,
          isFeatured: input.isFeatured ?? false,
          isTest: Boolean((input as { isTest?: boolean }).isTest ?? false),
          isGenuineMrp: Boolean(input.isGenuineMrp ?? false),
          isMadeToOrder: Boolean(input.isMadeToOrder ?? false),
          leadTimeDays: input.leadTimeDays ?? null,
          isCustomisable: Boolean(input.isCustomisable ?? false),
          weightGrams: input.weightGrams ?? null,
          packageSize: input.packageSize ?? null,
          giftEligible: input.giftEligible ?? true,
          bulkEligible: input.bulkEligible ?? true,
          codEligibility: input.codEligibility ?? 'INHERIT',
          seoTitle: input.seoTitle ?? null,
          seoDescription: input.seoDescription ?? null,
          publishAt: parsedPublishAt,
          hideSoldOutSizes: Boolean(input.hideSoldOutSizes ?? false),
          categoryId: input.categoryId,
        },
      });

      if (input.collectionIds && input.collectionIds.length > 0) {
        const uniqueCols = Array.from(new Set(input.collectionIds.filter(Boolean)));
        for (let idx = 0; idx < uniqueCols.length; idx++) {
          const cid = uniqueCols[idx];
          if (!cid) continue;
          await tx.collectionProduct.create({
            data: { collectionId: cid, productId: prod.id, displayOrder: idx },
          });
        }
      }

      if (input.images && input.images.length > 0) {
        for (let i = 0; i < input.images.length; i++) {
          const img = input.images[i];
          if (!img) continue;
          await tx.productImage.create({
            data: {
              productId: prod.id,
              url: img.url,
              publicId: img.publicId ?? null,
              altText: img.altText ?? null,
              width: img.width ?? null,
              height: img.height ?? null,
              displayOrder: i,
              isPrimary: img.isPrimary ?? i === 0,
            },
          });
        }
      }

      if (input.variants && input.variants.length > 0) {
        for (const v of input.variants) {
          const vPricing = PricingEngine.validatePricingPair(v.pricePaise, v.mrpPaise);
          if (vPricing.isFailure) throw vPricing.error;

          const variant = await tx.productVariant.create({
            data: {
              productId: prod.id,
              sku: v.sku.trim(),
              title: v.title.trim(),
              size: v.size,
              colour: v.colour,
              pricePaise: vPricing.value.price.paise,
              mrpPaise: vPricing.value.compareAtPrice?.paise ?? vPricing.value.price.paise,
              costPricePaise: v.costPricePaise ?? input.costPricePaise ?? null,
              lowStockThreshold: v.lowStockThreshold ?? 3,
            },
          });

          await tx.inventoryItem.create({
            data: {
              variantId: variant.id,
              availableQty: v.initialStock ?? 0,
            },
          });
        }
      } else {
        const defaultSku = input.sku || `NAV-${prod.id.substring(0, 8).toUpperCase()}`;
        const variant = await tx.productVariant.create({
          data: {
            productId: prod.id,
            sku: defaultSku,
            title: 'Standard',
            pricePaise: pricing.value.price.paise,
            mrpPaise: pricing.value.compareAtPrice?.paise ?? pricing.value.price.paise,
            lowStockThreshold: 3,
          },
        });

        await tx.inventoryItem.create({
          data: {
            variantId: variant.id,
            availableQty: input.initialStock ?? 0,
          },
        });
      }

      return prod;
    });

    const full = await prisma.product.findUnique({
      where: { id: created.id },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        images: { orderBy: [{ isPrimary: 'desc' }, { displayOrder: 'asc' }] },
        variants: { where: { isActive: true }, include: { inventoryItem: true } },
        collections: { include: { collection: { select: { id: true, name: true, slug: true } } } },
      },
    });
    if (!full) throw new NotFoundError('Created product not found');
    return {
      id: full.id,
      name: full.name,
      slug: full.slug,
      description: full.description,
      sku: full.sku,
      pricePaise: full.pricePaise,
      compareAtPricePaise: full.compareAtPricePaise,
      isGenuineMrp: full.isGenuineMrp,
      status: full.status,
      isFeatured: full.isFeatured,
      isAvailable: full.isAvailable,
      categoryId: full.categoryId,
      category: full.category,
      images: full.images,
      variants: full.variants.map((v) => ({
        id: v.id,
        sku: v.sku,
        title: v.title,
        size: v.size,
        colour: v.colour,
        pricePaise: v.pricePaise,
        mrpPaise: v.mrpPaise,
        weightGrams: v.weightGrams,
        isActive: v.isActive,
        availableStock: v.inventoryItem
          ? InventoryValidator.calculateAvailableStock(v.inventoryItem)
          : 0,
      })),
      collections: full.collections.map((cp) => cp.collection),
      createdAt: full.createdAt,
      updatedAt: full.updatedAt,
    } as unknown as ProductDto;
  }

  /**
   * Resolves a historical product slug redirect if the target product is currently published and live.
   */
  static async getSlugRedirect(oldSlug: string): Promise<string | null> {
    if (!isDatabaseAvailable() || !oldSlug?.trim()) return null;
    const redirect = await prisma.slugRedirect.findUnique({
      where: { oldSlug: oldSlug.trim() },
      include: { product: { select: { slug: true, status: true, publishAt: true } } },
    });
    if (!redirect || !redirect.product) return null;
    if (redirect.product.status !== 'PUBLISHED') return null;
    if (redirect.product.publishAt && redirect.product.publishAt > new Date()) return null;
    return redirect.product.slug;
  }

  /**
   * Updates an existing product.
   */
  static async updateProduct(id: string, input: UpdateProductInput): Promise<void> {
    checkDatabaseConfigured();
    const existing = await prisma.product.findUnique({
      where: { id },
      include: { _count: { select: { images: true } } },
    });
    if (!existing) {
      throw new NotFoundError(`Product with ID ${id} not found`);
    }

    if (input.status === 'PUBLISHED') {
      if (existing._count.images === 0) {
        throw new ValidationError('Cannot publish a product without at least one photo.');
      }
      const nextPrice = input.pricePaise !== undefined ? input.pricePaise : existing.pricePaise;
      if (nextPrice <= 0) {
        throw new ValidationError('Selling price must be greater than zero before publishing.');
      }
    }

    if (input.variants) {
      if (input.variants.length === 0) {
        throw new ValidationError('At least one size variant is required.');
      }
      const seen = new Set<string>();
      const skus = input.variants.map((v) => v.sku.trim()).filter(Boolean);
      if (skus.length !== input.variants.length) {
        throw new ValidationError('Every size variant must have a non-empty SKU.');
      }
      for (const s of skus) {
        const up = s.toUpperCase();
        if (seen.has(up)) {
          throw new ConflictError(`Duplicate SKU "${s}" within this product's variants.`);
        }
        seen.add(up);
      }
      const otherConflict = await prisma.productVariant.findFirst({
        where: { sku: { in: skus }, productId: { not: id } },
        select: { sku: true, product: { select: { name: true } } },
      });
      if (otherConflict) {
        throw new ConflictError(
          `SKU "${otherConflict.sku}" is already assigned to "${otherConflict.product.name}".`
        );
      }
    }

    const data: any = {};
    if (input.name) data.name = input.name.trim();
    if (input.shortDescription !== undefined) data.shortDescription = input.shortDescription;
    if (input.description !== undefined) data.description = input.description;
    if (input.highlights !== undefined) data.highlights = input.highlights;
    if (input.materialsFinish !== undefined) data.materialsFinish = input.materialsFinish;
    if (input.occasionTags !== undefined) data.occasionTags = input.occasionTags;
    else if (input.tags !== undefined) data.occasionTags = input.tags;
    if (input.colourTags !== undefined) data.colourTags = input.colourTags;
    if (input.careInstructions !== undefined) data.careInstructions = input.careInstructions;
    if (input.boxContents !== undefined) data.boxContents = input.boxContents;
    if (input.categoryId) data.categoryId = input.categoryId;
    if (input.costPricePaise !== undefined) data.costPricePaise = input.costPricePaise;
    if (input.isFeatured !== undefined) data.isFeatured = input.isFeatured;
    if (input.isTest !== undefined) data.isTest = Boolean(input.isTest);
    if (input.isGenuineMrp !== undefined) data.isGenuineMrp = Boolean(input.isGenuineMrp);
    if (input.isMadeToOrder !== undefined) data.isMadeToOrder = Boolean(input.isMadeToOrder);
    if (input.leadTimeDays !== undefined) data.leadTimeDays = input.leadTimeDays;
    if (input.isCustomisable !== undefined) data.isCustomisable = Boolean(input.isCustomisable);
    if (input.weightGrams !== undefined) data.weightGrams = input.weightGrams;
    if (input.packageSize !== undefined) data.packageSize = input.packageSize;
    if (input.giftEligible !== undefined) data.giftEligible = Boolean(input.giftEligible);
    if (input.bulkEligible !== undefined) data.bulkEligible = Boolean(input.bulkEligible);
    if (input.codEligibility !== undefined) data.codEligibility = input.codEligibility;
    if (input.seoTitle !== undefined) data.seoTitle = input.seoTitle;
    if (input.seoDescription !== undefined) data.seoDescription = input.seoDescription;
    if (input.hideSoldOutSizes !== undefined) data.hideSoldOutSizes = Boolean(input.hideSoldOutSizes);
    if (input.publishAt !== undefined) {
      data.publishAt = input.publishAt ? new Date(input.publishAt) : null;
    }
    if (input.status) {
      data.status = input.status;
      if (input.status !== 'ARCHIVED') data.archivedAt = null;
    }

    if (input.pricePaise !== undefined) {
      const compare = input.compareAtPricePaise !== undefined ? input.compareAtPricePaise : existing.compareAtPricePaise;
      const pricing = PricingEngine.validatePricingPair(input.pricePaise, compare);
      if (pricing.isFailure) throw pricing.error;
      data.pricePaise = pricing.value.price.paise;
      data.compareAtPricePaise = pricing.value.compareAtPrice?.paise ?? null;
    }

    let nextSlug: string | null = null;
    if (input.slug && generateSlug(input.slug) !== existing.slug) {
      nextSlug = generateSlug(input.slug);
      const conflict = await prisma.product.findUnique({ where: { slug: nextSlug } });
      if (conflict && conflict.id !== id) {
        throw new ConflictError(`Product with slug "${nextSlug}" already exists`);
      }
      data.slug = nextSlug;
    }

    await prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id }, data });

      if (input.collectionIds !== undefined) {
        await tx.collectionProduct.deleteMany({ where: { productId: id } });
        const uniqueCols = Array.from(new Set(input.collectionIds.filter(Boolean)));
        for (let idx = 0; idx < uniqueCols.length; idx++) {
          const cid = uniqueCols[idx];
          if (!cid) continue;
          await tx.collectionProduct.create({
            data: { collectionId: cid, productId: id, displayOrder: idx },
          });
        }
      }

      if (input.variants && input.variants.length > 0) {
        const currentVariants = await tx.productVariant.findMany({
          where: { productId: id },
          include: {
            _count: { select: { orderItems: true, cartItems: true } },
          },
        });
        const keptIds = new Set<string>();
        const basePricePaise = data.pricePaise ?? existing.pricePaise;
        const baseMrpPaise =
          data.compareAtPricePaise !== undefined
            ? data.compareAtPricePaise ?? basePricePaise
            : existing.compareAtPricePaise ?? basePricePaise;

        for (const v of input.variants) {
          const vPrice = Math.max(0, Math.round(v.pricePaise));
          const vMrp = v.mrpPaise != null && v.mrpPaise > vPrice ? Math.round(v.mrpPaise) : Math.max(vPrice, baseMrpPaise);
          const vPricing = PricingEngine.validatePricingPair(vPrice, vMrp);
          if (vPricing.isFailure) throw vPricing.error;

          const matched =
            (v.id && currentVariants.find((cv) => cv.id === v.id)) ||
            currentVariants.find((cv) => cv.sku === v.sku.trim());

          const qty = Math.max(0, Math.round(v.availableQty ?? v.initialStock ?? 0));

          if (matched) {
            keptIds.add(matched.id);
            await tx.productVariant.update({
              where: { id: matched.id },
              data: {
                sku: v.sku.trim(),
                title: v.title.trim(),
                size: v.size ?? null,
                colour: v.colour ?? null,
                pricePaise: vPricing.value.price.paise,
                mrpPaise: vPricing.value.compareAtPrice?.paise ?? vPricing.value.price.paise,
                lowStockThreshold: v.lowStockThreshold ?? 3,
                weightGrams: v.weightGrams ?? input.weightGrams ?? null,
                isActive: true,
              },
            });
            await tx.inventoryItem.upsert({
              where: { variantId: matched.id },
              create: { variantId: matched.id, availableQty: qty },
              update: { availableQty: qty },
            });
          } else {
            const createdVariant = await tx.productVariant.create({
              data: {
                productId: id,
                sku: v.sku.trim(),
                title: v.title.trim(),
                size: v.size ?? null,
                colour: v.colour ?? null,
                pricePaise: vPricing.value.price.paise,
                mrpPaise: vPricing.value.compareAtPrice?.paise ?? vPricing.value.price.paise,
                lowStockThreshold: v.lowStockThreshold ?? 3,
                weightGrams: v.weightGrams ?? input.weightGrams ?? null,
                isActive: true,
              },
            });
            keptIds.add(createdVariant.id);
            await tx.inventoryItem.create({
              data: { variantId: createdVariant.id, availableQty: qty },
            });
          }
        }

        for (const cv of currentVariants) {
          if (!keptIds.has(cv.id)) {
            if (cv._count.orderItems > 0 || cv._count.cartItems > 0) {
              await tx.productVariant.update({
                where: { id: cv.id },
                data: { isActive: false },
              });
            } else {
              await tx.inventoryItem.deleteMany({ where: { variantId: cv.id } });
              await tx.productVariant.delete({ where: { id: cv.id } });
            }
          }
        }
      } else if (data.pricePaise !== undefined) {
        const activeVariants = await tx.productVariant.findMany({
          where: { productId: id, isActive: true },
          select: { id: true },
        });
        if (activeVariants.length === 1 && activeVariants[0]) {
          await tx.productVariant.update({
            where: { id: activeVariants[0].id },
            data: {
              pricePaise: data.pricePaise,
              ...(data.compareAtPricePaise !== undefined ? { mrpPaise: data.compareAtPricePaise ?? data.pricePaise } : {}),
            },
          });
        }
      }

      if (nextSlug) {
        await tx.slugRedirect.upsert({
          where: { oldSlug: existing.slug },
          create: { oldSlug: existing.slug, newSlug: nextSlug, productId: id },
          update: { newSlug: nextSlug, productId: id },
        });
        await tx.slugRedirect.updateMany({
          where: { productId: id },
          data: { newSlug: nextSlug },
        });
      }
    });
  }

  /**
   * Archives a product (soft retirement) and removes its variants from open carts.
   */
  static async archiveProduct(id: string): Promise<void> {
    checkDatabaseConfigured();
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundError(`Product with ID ${id} not found`);
    }

    await prisma.$transaction(async (tx) => {
      await tx.product.update({
        where: { id },
        data: { status: 'ARCHIVED', archivedAt: new Date() },
      });
      await tx.cartItem.deleteMany({
        where: { variant: { productId: id } },
      });
    });
  }

  /**
   * Permanently deletes a product only when it has zero order or quote references.
   * Returns deleted image key prefixes for storage cleanup by the caller.
   * Throws ConflictError (HTTP 409) if referenced by any order or quote.
   */
  static async permanentDeleteProduct(id: string): Promise<string[]> {
    checkDatabaseConfigured();
    const existing = await prisma.product.findUnique({
      where: { id },
      include: { images: { select: { publicId: true } } },
    });
    if (!existing) {
      throw new NotFoundError(`Product with ID ${id} not found`);
    }

    const [orderRefCount, quoteRefCount] = await Promise.all([
      prisma.orderItem.count({ where: { variant: { productId: id } } }),
      prisma.quoteItem.count({ where: { productId: id } }),
    ]);

    if (orderRefCount > 0 || quoteRefCount > 0) {
      throw new ConflictError(
        `Cannot permanently delete "${existing.name}": referenced by ${orderRefCount} order line(s) and ${quoteRefCount} quote line(s). Archive it instead.`
      );
    }

    const keyPrefixes = existing.images
      .map((img) => img.publicId)
      .filter((k): k is string => Boolean(k));

    await prisma.$transaction(async (tx) => {
      await tx.inventoryItem.deleteMany({
        where: { variant: { productId: id } },
      });
      await tx.cartItem.deleteMany({
        where: { variant: { productId: id } },
      });
      await tx.product.delete({ where: { id } });
    });
    return keyPrefixes;
  }

  /**
   * Updates inventory stock levels with boundary validation.
   */
  static async updateInventory(
    variantId: string,
    availableQty: number,
    safetyStock?: number
  ): Promise<void> {
    checkDatabaseConfigured();
    const validation = InventoryValidator.validateStockUpdate(availableQty, safetyStock);
    if (validation.isFailure) {
      throw validation.error;
    }

    const variant = await prisma.productVariant.findUnique({ where: { id: variantId } });
    if (!variant) {
      throw new NotFoundError(`Variant with ID ${variantId} not found`);
    }

    await prisma.inventoryItem.upsert({
      where: { variantId },
      update: {
        availableQty: validation.value.availableQty,
        safetyStock: validation.value.safetyStock,
      },
      create: {
        variantId,
        availableQty: validation.value.availableQty,
        safetyStock: validation.value.safetyStock,
      },
    });
  }
}
