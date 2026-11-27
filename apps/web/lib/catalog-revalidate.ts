import { revalidatePath } from 'next/cache';

/**
 * Triggers on-demand ISR revalidation for affected product detail pages,
 * storefront shop listing, and sitemap whenever catalog, media, or stock mutates.
 */
export function revalidateCatalogPaths(slugs: (string | null | undefined)[] = []): void {
  try {
    revalidatePath('/shop');
    revalidatePath('/');
    revalidatePath('/sitemap.xml');
    for (const slug of slugs) {
      if (slug && slug.trim()) {
        revalidatePath(`/products/${slug.trim()}`);
      }
    }
  } catch {
    // No-op outside Next.js request/route lifecycle (e.g. unit test contexts)
  }
}
