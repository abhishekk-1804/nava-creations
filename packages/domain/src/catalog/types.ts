export type ProductStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
export type CollectionStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface ProductImageDto {
  id: string;
  url: string;
  altText: string | null;
  publicId?: string | null;
  width?: number | null;
  height?: number | null;
  displayOrder: number;
  isPrimary: boolean;
}

export interface ProductVariantDto {
  id: string;
  sku: string;
  title: string;
  size: string | null;
  colour: string | null;
  pricePaise: number;
  mrpPaise: number;
  weightGrams: number | null;
  isActive: boolean;
  availableStock?: number;
}

export interface CategorySummaryDto {
  id: string;
  name: string;
  slug: string;
}

export interface CollectionSummaryDto {
  id: string;
  name: string;
  slug: string;
}

export interface ProductDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sku: string | null;
  pricePaise: number;
  compareAtPricePaise: number | null;
  isGenuineMrp?: boolean;
  status: ProductStatus;
  isFeatured: boolean;
  isAvailable: boolean;
  categoryId: string;
  category?: CategorySummaryDto;
  images?: ProductImageDto[];
  variants?: ProductVariantDto[];
  collections?: CollectionSummaryDto[];
  averageRating?: number;
  ratingCount?: number;
  verifiedReviewCount?: number;
  bayesianRating?: number;
  genuineDiscountPercent?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  imageUrl?: string | null;
  displayOrder?: number;
  productCount?: number;
  parentId: string | null;
  hsnCode?: string | null;
  isActive: boolean;
  children?: CategoryDto[];
}

export interface CollectionProductItemDto {
  id: string;
  name: string;
  slug: string;
  pricePaise: number;
  status: ProductStatus;
  displayOrder: number;
}

export interface CollectionDto {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  coverImageUrl: string | null;
  status: CollectionStatus;
  displayOrder: number;
  publishAt?: string | null;
  productCount?: number;
  products?: CollectionProductItemDto[];
}

export interface ProductQueryOptions {
  page?: number;
  limit?: number;
  categoryId?: string;
  collectionId?: string;
  isFeatured?: boolean;
  status?: ProductStatus;
  search?: string;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}
