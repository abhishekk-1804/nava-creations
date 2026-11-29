/**
 * Returns true for image URLs that should bypass Next/Image optimizer (/api/*, data:, blob:,
 * or external hosts not declared in next.config.mjs remotePatterns) to avoid runtime errors
 * while still enabling full AVIF/WebP optimization and preload hints on static & CDN assets.
 */
export function shouldBypassNextImageOptimization(src: string): boolean {
  if (!src) return true;
  if (src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('/api/')) return true;
  if (src.startsWith('/') && !src.startsWith('//')) return false;
  try {
    const parsed = new URL(src);
    if (parsed.protocol !== 'https:') return true;
    const host = parsed.hostname.toLowerCase();
    const configuredMediaHost = process.env.NEXT_PUBLIC_MEDIA_HOSTNAME?.toLowerCase();
    if (configuredMediaHost && host === configuredMediaHost) return false;
    return host !== 'images.unsplash.com' && host !== 'res.cloudinary.com';
  } catch {
    return true;
  }
}
