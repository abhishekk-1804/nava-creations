'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ProductDto } from '@nava/domain';
import { WhatsAppIcon } from './icons';
import { buildWhatsAppLink } from '@/lib/config';
import { useCart } from '@/lib/cart-context';
import { shouldBypassNextImageOptimization } from '@/lib/image-optimization';

interface ProductCardProps {
  product: ProductDto & { isDevelopmentPlaceholder?: boolean };
  priority?: boolean;
}

const DEFAULT_PLACEHOLDER = '/branding/nava-product-placeholder.jpg';

export function ProductCard({ product, priority = false }: ProductCardProps) {
  const { addItem } = useCart();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAdded, setIsAdded] = useState(false);

  const primaryImage =
    product.images && product.images.length > 0
      ? product.images.find((img) => img.isPrimary) || product.images[0]
      : null;

  const [imgSrc, setImgSrc] = useState<string>(primaryImage?.url || DEFAULT_PLACEHOLDER);

  const formatPrice = (paise: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(paise / 100);
  };

  const isGenuineMrp = Boolean((product as any).isGenuineMrp);
  const discountPercent =
    isGenuineMrp &&
    product.compareAtPricePaise &&
    product.compareAtPricePaise > product.pricePaise
      ? Math.round(
          ((product.compareAtPricePaise - product.pricePaise) / product.compareAtPricePaise) * 100
        )
      : 0;

  const savingsPaise =
    isGenuineMrp &&
    product.compareAtPricePaise &&
    product.compareAtPricePaise > product.pricePaise
      ? product.compareAtPricePaise - product.pricePaise
      : 0;

  // Extract unique sizes from variants if available
  const availableSizes: string[] = product.variants
    ? Array.from(
        new Set(
          product.variants
            .map((v) => {
              if (v.size && v.size.trim()) return v.size.trim();
              if (v.title && v.title.startsWith('Size ')) return v.title.replace('Size ', '').trim();
              return null;
            })
            .filter((s): s is string => Boolean(s))
        )
      )
    : [];

  const whatsappInquiryUrl = buildWhatsAppLink(
    `Hello NAVA Creations Bengaluru, I am inquiring about "${product.name}" (${formatPrice(product.pricePaise)}). Could you assist with size availability and bridal delivery timelines?`
  );

  const defaultVariant = product.variants?.find((v) => v.isActive) || product.variants?.[0];
  const defaultSize = defaultVariant?.size || (availableSizes.length > 0 ? availableSizes[0] : null);

  const averageRating = Number((product as any).averageRating || 0);
  const ratingCount = Number((product as any).ratingCount || 0);
  const hasRealReviews = averageRating > 0 && ratingCount > 0;

  const handleQuickAdd = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!product.isAvailable || isSubmitting) return;

    setIsSubmitting(true);
    try {
      addItem({
        productId: product.id,
        variantId: defaultVariant?.id || 'standard',
        name: product.name,
        size: defaultSize || null,
        sku: defaultVariant?.sku || product.sku || product.id,
        pricePaise: defaultVariant?.pricePaise || product.pricePaise,
        compareAtPricePaise: defaultVariant?.mrpPaise || product.compareAtPricePaise,
        imageUrl: primaryImage?.url || null,
        quantity: 1,
        maxStock: defaultVariant?.availableStock ?? 10,
      });
      setIsAdded(true);
      setTimeout(() => setIsAdded(false), 1500);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <article className="group relative flex flex-col bg-white rounded-xl border border-stone-200/90 hover:border-brand-gold/60 overflow-hidden shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300">
      {/* Image Container */}
      <Link
        href={`/products/${product.slug}`}
        className="relative block aspect-square overflow-hidden bg-brand-cream/50"
      >
        <Image
          src={imgSrc}
          alt={primaryImage?.altText || product.name}
          width={480}
          height={480}
          sizes="(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 280px"
          priority={priority}
          loading={priority ? 'eager' : 'lazy'}
          decoding={priority ? 'sync' : 'async'}
          unoptimized={shouldBypassNextImageOptimization(imgSrc)}
          className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-500"
          onError={() => {
            if (imgSrc !== DEFAULT_PLACEHOLDER) {
              setImgSrc(DEFAULT_PLACEHOLDER);
            }
          }}
        />

        {/* Status Badges */}
        <div className="absolute top-2.5 left-2.5 flex flex-col gap-1.5 z-10 pointer-events-none">
          {product.isFeatured && (
            <span className="bg-white/95 text-brand-maroon border border-brand-maroon/20 text-[10px] font-bold tracking-wide uppercase px-2 py-1 rounded shadow-sm">
              Featured
            </span>
          )}
          {discountPercent > 0 && (
            <span className="bg-white/95 text-amber-800 border border-amber-300/40 text-[10px] font-bold tracking-wide uppercase px-2 py-1 rounded shadow-sm">
              {discountPercent}% Off &bull; Save {formatPrice(savingsPaise)}
            </span>
          )}
        </div>

        {!product.isAvailable && (
          <div className="absolute inset-0 bg-white/80 flex items-center justify-center z-10">
            <span className="px-3.5 py-1.5 bg-stone-900 text-white text-xs uppercase tracking-wider font-semibold rounded shadow-md">
              Sold Out
            </span>
          </div>
        )}
      </Link>

      {/* Content */}
      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
        <div>
          {product.category?.name && (
            <span className="text-[11px] uppercase tracking-wider text-brand-darkGold font-semibold block mb-1">
              {product.category.name}
            </span>
          )}

          <h3 className="font-serif text-base font-medium text-stone-900 line-clamp-2 group-hover:text-brand-maroon transition-colors leading-snug">
            <Link href={`/products/${product.slug}`}>{product.name}</Link>
          </h3>

          {/* Verified Star Rating Row (rendered only when real reviews exist) */}
          {hasRealReviews && (
            <div className="flex items-center gap-1.5 mt-1.5" data-testid="product-card-rating">
              <span className="inline-flex items-center gap-0.5 text-amber-600 font-semibold text-xs leading-none">
                <span>{averageRating.toFixed(1)}</span>
                <span className="text-amber-500 text-xs">★</span>
              </span>
              <span className="text-xs text-stone-600 font-medium">({ratingCount})</span>
            </div>
          )}

          {/* Size Pills Row */}
          {availableSizes.length > 0 ? (
            <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
              <span className="text-xs text-stone-600 uppercase tracking-wider font-medium">Sizes:</span>
              {availableSizes.slice(0, 4).map((size) => (
                <span
                  key={size}
                  className="px-1.5 py-0.5 text-xs font-medium bg-brand-cream text-brand-maroon rounded border border-brand-sand/60"
                >
                  {size}
                </span>
              ))}
              {availableSizes.length > 4 && (
                <span className="text-xs text-stone-600 font-medium">
                  +{availableSizes.length - 4} more
                </span>
              )}
            </div>
          ) : (
            <div className="text-xs text-stone-600 mt-2">
              Bespoke wrist sizing available
            </div>
          )}
        </div>

        {/* Pricing & Actions Block */}
        <div className="mt-4 pt-3.5 border-t border-stone-100 flex items-center justify-between gap-2">
          <div>
            <div className="text-base font-bold text-stone-900">
              {formatPrice(product.pricePaise)}
            </div>
            {isGenuineMrp &&
              product.compareAtPricePaise &&
              product.compareAtPricePaise > product.pricePaise && (
              <div className="text-xs text-stone-600 line-through">
                {formatPrice(product.compareAtPricePaise)}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <a
              href={whatsappInquiryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-w-[40px] min-h-[40px] sm:min-w-[44px] sm:min-h-[44px] p-2 rounded-xl border border-emerald-600/30 text-emerald-700 hover:bg-emerald-50 hover:border-emerald-600 transition-colors flex items-center justify-center shrink-0"
              aria-label={`Ask about ${product.name} on WhatsApp`}
              title="Ask on WhatsApp"
            >
              <WhatsAppIcon className="w-4 h-4 sm:w-5 sm:h-5" />
            </a>

            <button
              type="button"
              onClick={handleQuickAdd}
              disabled={!product.isAvailable || isSubmitting}
              aria-label={`Add ${product.name} to bag`}
              data-testid="quick-add-to-bag"
              className="min-h-[40px] sm:min-h-[44px] px-3 sm:px-3.5 py-2 bg-brand-cream/90 hover:bg-brand-cream text-brand-maroon hover:text-brand-deepMaroon border border-brand-maroon/20 hover:border-brand-maroon/40 text-xs font-semibold rounded-xl transition-all shadow-sm flex items-center justify-center gap-1 shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <svg className="animate-spin w-3.5 h-3.5 text-brand-maroon" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
              ) : isAdded ? (
                <span className="text-emerald-700 font-bold">✓ Added</span>
              ) : (
                <>
                  <span className="font-bold text-sm leading-none">+</span>
                  <span>Bag</span>
                </>
              )}
            </button>

            <Link
              href={`/products/${product.slug}`}
              className="min-h-[40px] sm:min-h-[44px] px-3 sm:px-4 py-2 bg-brand-maroon hover:bg-brand-deepMaroon text-white text-xs font-semibold rounded-xl transition-colors shadow-sm flex items-center justify-center whitespace-nowrap"
            >
              View Piece
            </Link>
          </div>
        </div>
      </div>
    </article>
  );
}

