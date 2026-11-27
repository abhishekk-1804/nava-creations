/**
 * Serializes JSON-LD safely for embedding inside HTML <script type="application/ld+json"> tags.
 * Escapes '<' (preventing '</script>' breakout) and JS line-terminators U+2028 / U+2029.
 */
export function safeJsonLd(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
