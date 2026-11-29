import { revalidatePath } from 'next/cache';
import { invalidateCatalogGuardCache } from './catalog-guard-cache';

/**
 * Triggers on-demand ISR revalidation and clears the middleware catalog guard cache
 * for affected product detail pages, storefront shop listing, home showcase, sitemap,
 * and optional category/collection pages whenever catalog, pricing, media, or stock mutates.
 */
export function revalidateCatalogPaths(
  slugs: (string | null | undefined)[] = [],
  options?: {
    categorySlugs?: (string | null | undefined)[];
    collectionSlugs?: (string | null | undefined)[];
  }
): void {
  invalidateCatalogGuardCache({
    productSlugs: slugs,
    collectionSlugs: options?.collectionSlugs,
  });

  try {
    revalidatePath('/shop');
    revalidatePath('/');
    revalidatePath('/sitemap.xml');
    for (const slug of slugs) {
      if (slug && slug.trim()) {
        revalidatePath(`/products/${slug.trim()}`);
      }
    }
    for (const cSlug of options?.categorySlugs || []) {
      if (cSlug && cSlug.trim()) {
        revalidatePath(`/categories/${cSlug.trim()}`);
      }
    }
    for (const colSlug of options?.collectionSlugs || []) {
      if (colSlug && colSlug.trim()) {
        revalidatePath(`/collections/${colSlug.trim()}`);
      }
    }
  } catch {
    // No-op outside Next.js request/route lifecycle (e.g. unit test contexts)
  }
}
