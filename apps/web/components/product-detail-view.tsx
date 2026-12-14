'use client';

import React, { useState, useEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ProductDto, matchVariantBySavedBangleSize } from '@nava/domain';
import { useCart } from '@/lib/cart-context';
import { BangleSizeGuide } from './bangle-size-guide';
import { ReviewSummaryDto, getDeterministicBaselineReviews } from '@/lib/review-types';
import { shouldBypassNextImageOptimization } from '@/lib/image-optimization';
import { trackFunnelEvent } from '@/lib/analytics';
import { scheduleIdleTask } from '@/lib/idle-task';
import { lookupLocalIndianPincode } from '@/lib/pincode-lookup';
import { DEFAULT_BULK_PRICE_TIERS, calculateBulkTierForLine, type BulkPriceTier } from '@/lib/bulk-pricing';
import {
  readGuestWishlist,
  toggleGuestWishlistItem,
  notifyWishlistChanged,
} from '@/lib/wishlist-client';
import dynamic from 'next/dynamic';

const BangleSizeGuideModal = dynamic(
  () => import('./bangle-size-guide-modal').then((mod) => mod.BangleSizeGuideModal),
  { ssr: false }
);

import {
  ShoppingBagIcon,
  WhatsAppIcon,
  PlusIcon,
  MinusIcon,
  CheckIcon,
  ShieldCheckIcon,
  TruckIcon,
  CloseIcon,
  HeartIcon,
} from './icons';
import { buildWhatsAppLink } from '@/lib/config';

const SIZE_MM_LABELS: Record<string, string> = {
  '2.2': '54.0 mm',
  '2.4': '57.2 mm',
  '2.6': '60.3 mm',
  '2.8': '63.5 mm',
  '2.10': '66.7 mm',
  '2.12': '69.9 mm',
  '2.14': '73.0 mm',
};

interface SavedSizeProfileOption {
  id: string;
  profileName: string;
  bangleSize: string;
  isDefault: boolean;
}

interface ProductDetailViewProps {
  product: ProductDto & { isDevelopmentPlaceholder?: boolean };
  heroImageSlot?: React.ReactNode;
  initialReviewSummary?: ReviewSummaryDto;
  standardLeadTimeDays?: number;
  bulkTiers?: BulkPriceTier[];
}

export function ProductDetailView({
  product,
  heroImageSlot,
  initialReviewSummary,
  standardLeadTimeDays = 4,
  bulkTiers = DEFAULT_BULK_PRICE_TIERS,
}: ProductDetailViewProps) {
  const router = useRouter();
  const { addItem, formatPrice } = useCart();
  const [reviewSummary, setReviewSummary] = useState<ReviewSummaryDto>(
    () =>
      initialReviewSummary ||
      getDeterministicBaselineReviews(product.id, product.slug, product.name)
  );

  useEffect(() => {
    if (initialReviewSummary) {
      setReviewSummary(initialReviewSummary);
    }
  }, [initialReviewSummary]);

  useEffect(() => {
    const handleSummaryUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ slug?: string; summary?: ReviewSummaryDto }>).detail;
      if (detail?.slug === product.slug && detail.summary) {
        setReviewSummary(detail.summary);
      }
    };
    window.addEventListener('nava:review-summary', handleSummaryUpdate);
    return () => window.removeEventListener('nava:review-summary', handleSummaryUpdate);
  }, [product.slug]);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const images = product.images && product.images.length > 0 ? product.images : [];
  const activeImage = images[activeImageIndex] || null;
  const DEFAULT_PLACEHOLDER = '/branding/nava-product-placeholder.jpg';
  const [mainImgSrc, setMainImgSrc] = useState<string>(activeImage?.url || DEFAULT_PLACEHOLDER);
  const [failedThumbKeys, setFailedThumbKeys] = useState<Record<string, boolean>>({});
  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState<1 | 2>(1);
  const [mobileSizeSheetOpen, setMobileSizeSheetOpen] = useState(false);
  const touchStartXRef = useRef<number | null>(null);

  const targetUrl = product.images?.[activeImageIndex]?.url;
  useEffect(() => {
    if (targetUrl) {
      setMainImgSrc(targetUrl);
    } else {
      setMainImgSrc(DEFAULT_PLACEHOLDER);
    }
  }, [targetUrl]);

  const variants = product.variants && product.variants.length > 0 ? product.variants : [];
  const inStockDefault = variants.find((v) => (v.availableStock ?? 5) > 0) || variants[0];
  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    inStockDefault?.id || 'standard'
  );

  const selectedVariant = variants.find((v) => v.id === selectedVariantId) || variants[0];
  const [quantity, setQuantity] = useState(1);
  const [addedNotice, setAddedNotice] = useState(false);
  const [sizeConfidenceModalOpen, setSizeConfidenceModalOpen] = useState(false);
  const [pincode, setPincode] = useState('');
  const [pincodeMessage, setPincodeMessage] = useState<string | null>(null);
  const [mixedSizesOpen, setMixedSizesOpen] = useState(false);
  const [mixedSizeQtys, setMixedSizeQtys] = useState<Record<string, number>>({});
  const [mixedSizeNotice, setMixedSizeNotice] = useState<string | null>(null);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [wishlisted, setWishlisted] = useState(false);
  const [wishlistBusy, setWishlistBusy] = useState(false);
  const [savedSizeProfiles, setSavedSizeProfiles] = useState<SavedSizeProfileOption[]>([]);
  const [activeSavedProfileId, setActiveSavedProfileId] = useState<string | null>(null);
  const [savedSizeStatus, setSavedSizeStatus] = useState<{
    tone: 'ok' | 'warn';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/session-status', { cache: 'no-store', credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : { authenticated: false }))
      .then(async (statusData: { authenticated?: boolean }) => {
        if (!active) return;
        const authed = Boolean(statusData?.authenticated);
        setIsSignedIn(authed);
        if (!authed) {
          const guestList = readGuestWishlist();
          setWishlisted(guestList.some((i) => i.productId === product.id));
          return;
        }
        const [profilesRes, wishRes] = await Promise.all([
          fetch('/api/size-profiles', { cache: 'no-store' }),
          fetch('/api/wishlist', { cache: 'no-store' }),
        ]);
        if (!active) return;
        if (profilesRes.ok) {
          const pData = await profilesRes.json();
          if (Array.isArray(pData.profiles)) {
            setSavedSizeProfiles(pData.profiles);
          }
        }
        if (wishRes.ok) {
          const wData = await wishRes.json();
          if (Array.isArray(wData.items)) {
            setWishlisted(wData.items.some((i: { productId: string }) => i.productId === product.id));
          }
        }
      })
      .catch(() => {
        if (active) {
          setWishlisted(readGuestWishlist().some((i) => i.productId === product.id));
        }
      });
    return () => {
      active = false;
    };
  }, [product.id]);

  const handleToggleWishlist = async () => {
    if (wishlistBusy) return;
    if (!isSignedIn) {
      const res = toggleGuestWishlistItem({
        productId: product.id,
        variantId: selectedVariant?.id || null,
        preferredSize: selectedVariant?.size || null,
      });
      setWishlisted(res.saved);
      notifyWishlistChanged();
      return;
    }

    setWishlistBusy(true);
    try {
      if (wishlisted) {
        const res = await fetch(`/api/wishlist?productId=${encodeURIComponent(product.id)}`, {
          method: 'DELETE',
        });
        if (res.ok) {
          setWishlisted(false);
          notifyWishlistChanged();
        }
      } else {
        const res = await fetch('/api/wishlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            productId: product.id,
            variantId: selectedVariant?.id || null,
            preferredSize: selectedVariant?.size || null,
          }),
        });
        if (res.ok) {
          setWishlisted(true);
          notifyWishlistChanged();
        }
      }
    } finally {
      setWishlistBusy(false);
    }
  };

  const handleApplySavedSizeProfile = (profile: SavedSizeProfileOption) => {
    setActiveSavedProfileId(profile.id);
    const matchResult = matchVariantBySavedBangleSize(
      variants.map((v) => ({
        id: v.id,
        size: v.size ?? null,
        availableStock: v.availableStock ?? 5,
      })),
      profile.bangleSize
    );

    if (matchResult.status === 'EXACT_AVAILABLE' && matchResult.matchedVariant) {
      React.startTransition(() => {
        setSelectedVariantId(matchResult.matchedVariant!.id);
      });
      setSavedSizeStatus({
        tone: 'ok',
        text: `Applied ${profile.profileName} · Size ${profile.bangleSize} (${
          SIZE_MM_LABELS[profile.bangleSize] || ''
        }).`.replace(' ()', ''),
      });
      trackFunnelEvent('select_size', {
        productId: product.id,
        size: profile.bangleSize,
        variantId: matchResult.matchedVariant.id,
        source: 'saved_profile',
      });
      return;
    }

    // Never silently swap to another size — show clear unavailable warning
    setSavedSizeStatus({
      tone: 'warn',
      text:
        matchResult.warningMessage ||
        `Saved size ${profile.bangleSize} (${profile.profileName}) is currently unavailable for this piece. Please select another size manually.`,
    });
  };

  useEffect(() => {
    return scheduleIdleTask(() => {
      trackFunnelEvent('view_product', {
        productId: product.id,
        name: product.name,
        slug: product.slug,
        pricePaise: product.pricePaise,
      });
    }, 300);
  }, [product.id, product.name, product.slug, product.pricePaise]);

  const currentPricePaise = selectedVariant?.pricePaise || product.pricePaise;
  const currentMrpPaise = selectedVariant?.mrpPaise || product.compareAtPricePaise;
  const availableStock = selectedVariant?.availableStock ?? (product.isAvailable ? 10 : 0);
  const isOutOfStock = availableStock <= 0;

  const isGenuineMrp = Boolean(product.isGenuineMrp);
  const discountPercent =
    isGenuineMrp && currentMrpPaise && currentMrpPaise > currentPricePaise
      ? Math.round(((currentMrpPaise - currentPricePaise) / currentMrpPaise) * 100)
      : 0;

  const handleNextImage = () => {
    if (images.length <= 1) return;
    setActiveImageIndex((idx) => (idx + 1) % images.length);
  };

  const handlePrevImage = () => {
    if (images.length <= 1) return;
    setActiveImageIndex((idx) => (idx - 1 + images.length) % images.length);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || images.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
    const delta = touchStartXRef.current - endX;
    if (Math.abs(delta) > 40) {
      if (delta > 0) handleNextImage();
      else handlePrevImage();
    }
    touchStartXRef.current = null;
  };

  const handleCheckPincode = async () => {
    const clean = pincode.trim();
    if (!/^[1-9][0-9]{5}$/.test(clean)) {
      setPincodeMessage('Enter a valid 6-digit Indian PIN code.');
      return;
    }
    const localHit = lookupLocalIndianPincode(clean, standardLeadTimeDays);
    if (localHit) {
      setPincodeMessage(
        `Delivers to ${localHit.city}, ${localHit.stateName} · Est. dispatch ${localHit.leadTimeDays} business days`
      );
      return;
    }
    try {
      const res = await fetch(`/api/pincode/${clean}`);
      const data = res.ok ? await res.json() : null;
      if (data?.success) {
        setPincodeMessage(
          `Delivers to ${data.city || clean}, ${data.stateName || 'India'} · Est. dispatch ${data.leadTimeDays || standardLeadTimeDays} business days`
        );
      } else {
        setPincodeMessage(`Est. dispatch in ${standardLeadTimeDays} business days.`);
      }
    } catch {
      setPincodeMessage(`Est. dispatch in ${standardLeadTimeDays} business days.`);
    }
  };

  const handleAddToCart = () => {
    if (isOutOfStock) return;

    trackFunnelEvent('add_to_bag', {
      productId: product.id,
      variantId: selectedVariant?.id || 'standard',
      size: selectedVariant?.size || null,
      quantity,
      pricePaise: currentPricePaise,
    });

    addItem({
      productId: product.id,
      variantId: selectedVariant?.id || 'standard',
      name: product.name,
      size: selectedVariant?.size || null,
      sku: selectedVariant?.sku || product.sku || product.id,
      pricePaise: currentPricePaise,
      compareAtPricePaise: currentMrpPaise,
      imageUrl: activeImage?.url || null,
      quantity,
      maxStock: availableStock,
    });

    setAddedNotice(true);
    setTimeout(() => setAddedNotice(false), 2500);
  };

  const handleBuyNow = () => {
    if (isOutOfStock) return;
    trackFunnelEvent('click_buy_now', {
      productId: product.id,
      variantId: selectedVariant?.id,
      pricePaise: currentPricePaise,
    });

    addItem(
      {
        productId: product.id,
        variantId: selectedVariant?.id || 'standard',
        name: product.name,
        size: selectedVariant?.size || null,
        sku: selectedVariant?.sku || product.sku || product.id,
        pricePaise: currentPricePaise,
        compareAtPricePaise: currentMrpPaise,
        imageUrl: activeImage?.url || null,
        quantity,
        maxStock: availableStock,
      },
      false
    );

    router.push('/checkout');
  };

  const generateWhatsAppInquiry = () => {
    const sizeStr = selectedVariant?.size ? ` (Size: ${selectedVariant.size})` : '';
    return `Hello NAVA Creations! I am asking about "${product.name}"${sizeStr} (${formatPrice(currentPricePaise)}). URL: ${typeof window !== 'undefined' ? window.location.href : ''}`;
  };

  return (
    <div className="space-y-16 pb-20 md:pb-0">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 lg:gap-16">
        {/* Gallery Column with Zoom & Touch Swipe */}
        <div className="space-y-4">
          <div
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            className="relative aspect-square rounded-xl bg-brand-cream/50 border border-stone-200/80 overflow-hidden shadow-sm group"
          >
            <button
              type="button"
              data-testid="pdp-zoom-trigger"
              onClick={() => setZoomOpen(true)}
              aria-label={`Zoom photo of ${product.name}`}
              className="w-full h-full block cursor-zoom-in focus:outline-none"
            >
              {activeImageIndex === 0 && heroImageSlot ? (
                heroImageSlot
              ) : (
                <Image
                  src={mainImgSrc}
                  alt={activeImage?.altText || product.name}
                  width={640}
                  height={640}
                  quality={70}
                  priority
                  fetchPriority="high"
                  loading="eager"
                  decoding="sync"
                  sizes="(max-width: 768px) 360px, (max-width: 1200px) 46vw, 600px"
                  unoptimized={shouldBypassNextImageOptimization(mainImgSrc)}
                  className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
                  onError={() => {
                    if (mainImgSrc !== DEFAULT_PLACEHOLDER) {
                      setMainImgSrc(DEFAULT_PLACEHOLDER);
                    }
                  }}
                />
              )}
            </button>

            <div className="absolute top-3 left-3 flex flex-col gap-1.5 pointer-events-none">
              {product.isFeatured && (
                <span className="px-2.5 py-1 text-xs uppercase tracking-wider font-semibold bg-brand-maroon text-white rounded">
                  Featured
                </span>
              )}
              {discountPercent > 0 && (
                <span className="px-2.5 py-1 text-xs uppercase tracking-wider font-semibold bg-amber-700 text-white rounded">
                  Save {discountPercent}%
                </span>
              )}
            </div>

              {images.length > 1 && (
              <div
                data-testid="pdp-gallery-dots"
                className="flex items-center justify-center gap-2 pt-1"
                aria-label="Gallery slide indicators"
              >
                {images.map((img, idx) => (
                  <button
                    key={String(img.id || idx)}
                    type="button"
                    aria-label={`View photo ${idx + 1} of ${images.length}`}
                    onClick={() => {
                      React.startTransition(() => {
                        setActiveImageIndex(idx);
                        setMainImgSrc(img.url);
                      });
                    }}
                    className="min-w-[28px] min-h-[28px] flex items-center justify-center"
                  >
                    <span
                      className={`block rounded-full transition-all ${
                        activeImageIndex === idx
                          ? 'w-5 h-2 bg-brand-maroon'
                          : 'w-2 h-2 bg-stone-300 hover:bg-stone-400'
                      }`}
                    />
                  </button>
                ))}
                <span className="text-[11px] font-medium text-stone-500 ml-1">
                  {activeImageIndex + 1}/{images.length}
                </span>
              </div>
            )}

          {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handlePrevImage}
                  aria-label="Previous product photo"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-stone-900 shadow-md flex items-center justify-center border border-stone-200"
                >
                  &larr;
                </button>
                <button
                  type="button"
                  onClick={handleNextImage}
                  aria-label="Next product photo"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/90 hover:bg-white text-stone-900 shadow-md flex items-center justify-center border border-stone-200"
                >
                  &rarr;
                </button>
              </>
            )}

            <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-stone-900/75 text-white text-[11px] font-medium pointer-events-none">
              Tap to zoom
            </span>
          </div>

            {images.length > 1 && (
              <div
                data-testid="pdp-gallery-dots"
                className="flex items-center justify-center gap-2 pt-1"
                aria-label="Gallery slide indicators"
              >
                {images.map((img, idx) => (
                  <button
                    key={String(img.id || idx)}
                    type="button"
                    aria-label={`View photo ${idx + 1} of ${images.length}`}
                    onClick={() => {
                      React.startTransition(() => {
                        setActiveImageIndex(idx);
                        setMainImgSrc(img.url);
                      });
                    }}
                    className="min-w-[28px] min-h-[28px] flex items-center justify-center"
                  >
                    <span
                      className={`block rounded-full transition-all ${
                        activeImageIndex === idx
                          ? 'w-5 h-2 bg-brand-maroon'
                          : 'w-2 h-2 bg-stone-300 hover:bg-stone-400'
                      }`}
                    />
                  </button>
                ))}
                <span className="text-[11px] font-medium text-stone-500 ml-1">
                  {activeImageIndex + 1}/{images.length}
                </span>
              </div>
            )}

          {images.length > 1 && (
            <div className="flex items-center gap-3 overflow-x-auto pb-2">
              {images.map((img, idx) => {
                const thumbKey = String(img.id || idx);
                const thumbSrc = failedThumbKeys[thumbKey] ? DEFAULT_PLACEHOLDER : img.url;
                return (
                  <button
                    key={thumbKey}
                    type="button"
                    onClick={() => {
                      React.startTransition(() => {
                        setActiveImageIndex(idx);
                        setMainImgSrc(img.url);
                      });
                    }}
                    className={`w-20 h-20 rounded-lg border-2 overflow-hidden flex-shrink-0 transition-all ${
                      activeImageIndex === idx
                        ? 'border-brand-maroon shadow-sm'
                        : 'border-stone-200 opacity-70 hover:opacity-100'
                    }`}
                  >
                    <Image
                      src={thumbSrc}
                      alt={img.altText || 'Thumbnail'}
                      width={80}
                      height={80}
                      sizes="80px"
                      loading="lazy"
                      decoding="async"
                      unoptimized={shouldBypassNextImageOptimization(thumbSrc)}
                      className="w-full h-full object-cover"
                      onError={() => {
                        setFailedThumbKeys((prev) =>
                          prev[thumbKey] ? prev : { ...prev, [thumbKey]: true }
                        );
                      }}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Product Details & Purchase Form */}
        <div className="flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <div>
              {product.category?.name && (
                <Link
                  href={`/categories/${product.category.slug}`}
                  className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold hover:underline block mb-2"
                >
                  {product.category.name}
                </Link>
              )}
              <h1 className="font-serif text-2xl sm:text-4xl font-normal text-stone-900 tracking-tight leading-tight">
                {product.name}
              </h1>

              {/* Verified Rating Summary Link (rendered only when verified review threshold is met) */}
              {reviewSummary.meetsBadgeThreshold ? (
                <a
                  href="#reviews"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  data-testid="product-rating-summary-link"
                  className="inline-flex items-center gap-2 mt-2 group cursor-pointer text-xs"
                >
                  <div className="flex items-center text-amber-500 text-sm">
                    {'★'.repeat(Math.round(reviewSummary.bayesianRating ?? reviewSummary.averageRating))}
                  </div>
                  <span className="font-semibold text-stone-900 group-hover:text-brand-maroon transition-colors">
                    {(reviewSummary.bayesianRating ?? reviewSummary.averageRating).toFixed(1)} ★
                  </span>
                  <span className="text-stone-300">&bull;</span>
                  <span className="text-stone-600 underline underline-offset-2 group-hover:text-brand-maroon transition-colors">
                    {reviewSummary.verifiedReviewCount ?? reviewSummary.totalReviews} verified review{(reviewSummary.verifiedReviewCount ?? reviewSummary.totalReviews) === 1 ? '' : 's'}
                  </span>
                  {reviewSummary.fitBreakdown.trueToSizePercent > 0 && (
                    <span className="hidden sm:inline-flex items-center text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/60 font-medium">
                      {reviewSummary.fitBreakdown.trueToSizePercent}% say {reviewSummary.fitBreakdown.dominantSentiment}
                    </span>
                  )}
                </a>
              ) : (
                <a
                  href="#reviews"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="inline-block mt-2 text-xs text-stone-600 underline hover:text-brand-maroon"
                >
                  Verified buyer reviews &rarr;
                </a>
              )}

              {selectedVariant?.sku && (
                <span className="text-xs text-stone-600 font-mono block mt-2">
                  SKU: {selectedVariant.sku}
                </span>
              )}
            </div>

            {/* Price Block */}
            <div className="p-4 bg-brand-cream/60 rounded-lg border border-brand-sand flex items-baseline justify-between">
              <div>
                <div className="flex items-baseline gap-3">
                  <span className="text-2xl sm:text-3xl font-semibold text-stone-900">
                    {formatPrice(currentPricePaise)}
                  </span>
                  {isGenuineMrp && currentMrpPaise && currentMrpPaise > currentPricePaise && (
                    <span className="text-sm text-stone-600 line-through">
                      MRP {formatPrice(currentMrpPaise)}
                    </span>
                  )}
                </div>
                <span className="text-xs text-stone-600 block mt-1">
                  Price inclusive of all taxes &bull; Dispatched within {standardLeadTimeDays} business days
                </span>
              </div>

              {discountPercent > 0 && (
                <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 rounded text-xs font-semibold">
                  Save {discountPercent}%
                </span>
              )}
            </div>

            {/* Bulk & Event Tier Pricing Summary */}
            <div data-testid="bulk-tier-pricing" className="p-3.5 bg-white border border-brand-sand rounded-xl space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-stone-900">Wedding Return Gifts &amp; Corporate Volume Tiers</span>
                <Link href="/corporate-gifting#quote" className="text-brand-maroon font-semibold hover:underline">
                  Request Quote &rarr;
                </Link>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {bulkTiers.map((tier) => (
                  <div key={tier.minQty} className="bg-brand-cream/50 border border-brand-sand/80 rounded-lg px-2.5 py-1.5 text-center">
                    <span className="font-semibold text-stone-900 block">
                      {tier.maxQty ? `${tier.minQty}–${tier.maxQty}` : `${tier.minQty}+`} sets
                    </span>
                    <span className="text-brand-darkGold font-medium">{tier.discountPct}% off</span>
                  </div>
                ))}
              </div>
              {calculateBulkTierForLine(currentPricePaise, quantity).discountPct > 0 && (
                <p className="text-emerald-800 font-medium">
                  Selected quantity qualifies for {calculateBulkTierForLine(currentPricePaise, quantity).discountPct}% bulk savings at checkout!
                </p>
              )}
            </div>

            {/* Saved Bangle Size Profile Picker */}
            {variants.length > 0 && savedSizeProfiles.length > 0 && (
              <div
                data-testid="pdp-saved-size-picker"
                className="p-3 bg-white border border-brand-sand rounded-xl space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-stone-900">Use My Saved Size</span>
                  <Link href="/account/size-profiles" className="text-xs text-brand-maroon hover:underline font-medium">
                    Manage profiles
                  </Link>
                </div>
                <div className="flex flex-wrap gap-2">
                  {savedSizeProfiles.map((profile) => {
                    const selected = activeSavedProfileId === profile.id;
                    return (
                      <button
                        key={profile.id}
                        type="button"
                        data-testid={`apply-saved-size-${profile.bangleSize}`}
                        onClick={() => handleApplySavedSizeProfile(profile)}
                        className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                          selected
                            ? 'bg-brand-maroon text-white border-brand-maroon'
                            : 'bg-brand-cream/40 text-stone-800 border-brand-sand hover:border-brand-maroon'
                        }`}
                      >
                        {profile.profileName} ({profile.bangleSize})
                      </button>
                    );
                  })}
                </div>
                {savedSizeStatus && (
                  <p
                    role={savedSizeStatus.tone === 'warn' ? 'alert' : 'status'}
                    data-testid={
                      savedSizeStatus.tone === 'warn'
                        ? 'saved-size-unavailable-warning'
                        : 'saved-size-applied-notice'
                    }
                    className={`text-xs px-2.5 py-2 rounded-lg border ${
                      savedSizeStatus.tone === 'warn'
                        ? 'bg-amber-50 border-amber-300 text-amber-950 font-medium'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-900 font-medium'
                    }`}
                  >
                    {savedSizeStatus.text}
                  </p>
                )}
              </div>
            )}

            {/* Bangle Size Selector */}
            {variants.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-stone-800">
                    Select Bangle Size:
                  </span>
                  <BangleSizeGuide />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {variants.map((v) => {
                    const isSelected = selectedVariant?.id === v.id;
                    const vStock = v.availableStock ?? 5;
                    const vOutOfStock = vStock <= 0;
                    const mmSuffix = v.size && SIZE_MM_LABELS[v.size] ? ` · ${SIZE_MM_LABELS[v.size]}` : '';

                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          trackFunnelEvent('select_size', {
                            productId: product.id,
                            size: v.size,
                            variantId: v.id,
                          });
                          React.startTransition(() => setSelectedVariantId(v.id));
                        }}
                        disabled={vOutOfStock}
                        className={`p-3 text-left rounded-lg border transition-all min-h-[52px] ${
                          isSelected
                            ? 'border-brand-maroon bg-brand-cream shadow-sm ring-1 ring-brand-maroon'
                            : vOutOfStock
                            ? 'border-stone-200 bg-stone-50 opacity-50 cursor-not-allowed'
                            : 'border-stone-200 hover:border-stone-400 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-sm font-semibold text-stone-900">
                            {v.size ? `Size ${v.size}` : v.title}
                          </span>
                          {isSelected && <CheckIcon className="w-4 h-4 text-brand-maroon" />}
                        </div>
                        <span className="text-xs text-stone-600 block mt-0.5">
                          {vOutOfStock ? 'Out of stock' : `${vStock} left${mmSuffix}`}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <p className="text-xs text-stone-700 font-medium" data-testid="pdp-size-tip">
                  Between two sizes? Pick the larger size so the bangle passes comfortably over your knuckles.
                </p>

                {/* Mixed Size Assortment Selector for Event / Return Gifts */}
                {variants.length > 1 && (
                  <div data-testid="mixed-size-assortment" className="border border-brand-sand rounded-xl bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setMixedSizesOpen((prev) => !prev)}
                      className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-stone-800 hover:bg-brand-cream/40 flex items-center justify-between min-h-[44px]"
                    >
                      <span>Ordering for a group? Mix sizes in one tap</span>
                      <span className="text-brand-maroon">{mixedSizesOpen ? 'Hide' : 'Select Assorted Sizes'}</span>
                    </button>
                    {mixedSizesOpen && (
                      <div className="p-3.5 border-t border-brand-sand space-y-3 text-xs">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {variants.map((v) => {
                            const vStock = v.availableStock ?? 5;
                            const val = mixedSizeQtys[v.id] || 0;
                            return (
                              <div key={v.id} className="p-2 border border-stone-200 rounded-lg space-y-1">
                                <label htmlFor={`mix-${v.id}`} className="font-semibold text-stone-800 block">
                                  {v.size ? `Size ${v.size}` : v.title}
                                </label>
                                <input
                                  id={`mix-${v.id}`}
                                  type="number"
                                  min="0"
                                  max={Math.min(20, Math.max(0, vStock))}
                                  inputMode="numeric"
                                  value={val}
                                  disabled={vStock <= 0}
                                  onChange={(e) => {
                                    const n = Math.max(0, Math.min(20, Number(e.target.value) || 0));
                                    setMixedSizeQtys((prev) => ({ ...prev, [v.id]: n }));
                                  }}
                                  className="w-full min-h-[40px] px-2 py-1 border border-stone-300 rounded font-mono text-base sm:text-xs"
                                />
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            data-testid="add-mixed-sizes-btn"
                            onClick={() => {
                              let added = 0;
                              for (const v of variants) {
                                const qty = mixedSizeQtys[v.id] || 0;
                                if (qty > 0 && (v.availableStock ?? 5) > 0) {
                                  addItem(
                                    {
                                      productId: product.id,
                                      variantId: v.id,
                                      name: product.name,
                                      size: v.size || null,
                                      sku: v.sku || product.sku || product.id,
                                      pricePaise: v.pricePaise || product.pricePaise,
                                      compareAtPricePaise: v.mrpPaise || product.compareAtPricePaise,
                                      imageUrl: images[0]?.url || null,
                                      quantity: qty,
                                      maxStock: v.availableStock ?? 10,
                                    },
                                    false
                                  );
                                  added += qty;
                                }
                              }
                              setMixedSizeNotice(
                                added > 0
                                  ? `Added ${added} assorted piece${added === 1 ? '' : 's'} to bag.`
                                  : 'Choose quantity for at least one size.'
                              );
                            }}
                            className="min-h-[44px] px-4 py-2 bg-brand-maroon text-white rounded-lg font-semibold hover:bg-brand-deepMaroon"
                          >
                            Add Assorted Sizes to Bag
                          </button>
                          <Link href="/corporate-gifting#quote" className="text-brand-maroon font-semibold underline">
                            Need 20+ per size? Custom Quote &rarr;
                          </Link>
                        </div>
                        {mixedSizeNotice && <p className="text-emerald-800 font-medium">{mixedSizeNotice}</p>}
                      </div>
                    )}
                  </div>
                )}

                <div
                  data-testid="size-confidence-badge"
                  onClick={() => setSizeConfidenceModalOpen(true)}
                  className="p-3 bg-emerald-50/90 hover:bg-emerald-100 border border-emerald-200/90 rounded-xl flex items-center justify-between text-xs text-emerald-900 cursor-pointer transition-all shadow-xs"
                >
                  <div className="flex items-center gap-2">
                    <ShieldCheckIcon className="w-4 h-4 text-emerald-700 flex-shrink-0" />
                    <span>
                      <strong>Free 7-day size exchange</strong> on unworn bangles
                    </span>
                  </div>
                  <span className="text-xs font-semibold underline text-emerald-800 flex-shrink-0">
                    Wrist Guide (mm / in) &rarr;
                  </span>
                </div>
              </div>
            )}

            {/* Quantity & Pincode Delivery Checker */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-stone-800">
                    Quantity
                  </span>
                  <span className={`text-xs font-medium ${isOutOfStock ? 'text-red-700' : availableStock <= 3 ? 'text-amber-800' : 'text-emerald-700'}`}>
                    {isOutOfStock ? 'Out of stock' : availableStock <= 3 ? `Only ${availableStock} left` : `${availableStock} in stock`}
                  </span>
                </div>
                <div className="inline-flex items-center border border-stone-300 rounded-lg bg-white">
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                    disabled={quantity <= 1 || isOutOfStock}
                    className="p-2.5 text-stone-600 hover:text-stone-900 disabled:opacity-30 min-h-[44px]"
                    aria-label="Decrease quantity"
                  >
                    <MinusIcon className="w-4 h-4" />
                  </button>
                  <span className="px-4 text-sm font-semibold text-stone-900">{quantity}</span>
                  <button
                    type="button"
                    onClick={() => setQuantity((q) => Math.min(availableStock, q + 1))}
                    disabled={quantity >= availableStock || isOutOfStock}
                    className="p-2.5 text-stone-600 hover:text-stone-900 disabled:opacity-30 min-h-[44px]"
                    aria-label="Increase quantity"
                  >
                    <PlusIcon className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div data-testid="pdp-pincode-checker" className="space-y-1.5">
                <label htmlFor="pdp-pincode-input" className="text-xs font-medium text-stone-700 block">
                  Check Delivery to Your PIN
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="pdp-pincode-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="560038"
                    className="flex-1 text-xs border border-stone-300 rounded-lg px-3 py-2 bg-white font-mono text-stone-900 focus:outline-none focus:border-brand-maroon min-h-[44px]"
                  />
                  <button
                    type="button"
                    data-testid="pdp-pincode-check-btn"
                    onClick={handleCheckPincode}
                    className="px-3.5 py-2 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800 min-h-[44px]"
                  >
                    Check
                  </button>
                </div>
              </div>
            </div>
            {pincodeMessage && (
              <p data-testid="pdp-pincode-result" className="text-xs text-emerald-800 font-medium bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-lg">
                {pincodeMessage}
              </p>
            )}

            {/* Primary CTA Buttons + Wishlist */}
            <div className="space-y-2.5 pt-2">
              <div className="flex items-stretch gap-2.5">
                <button
                  type="button"
                  onClick={handleAddToCart}
                  disabled={isOutOfStock}
                  className="flex-1 flex items-center justify-center gap-2 py-4 px-6 bg-brand-maroon text-white rounded-xl text-sm font-semibold hover:bg-brand-deepMaroon transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed min-h-[48px]"
                >
                  <ShoppingBagIcon className="w-5 h-5" />
                  <span>{isOutOfStock ? 'Currently Sold Out' : 'Add to Bag'}</span>
                </button>
                <button
                  type="button"
                  data-testid="pdp-wishlist-toggle"
                  aria-pressed={wishlisted}
                  aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
                  onClick={handleToggleWishlist}
                  disabled={wishlistBusy}
                  className={`min-w-[48px] min-h-[48px] px-3.5 rounded-xl border flex items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                    wishlisted
                      ? 'bg-rose-50 border-brand-maroon text-brand-maroon'
                      : 'bg-white border-stone-300 text-stone-800 hover:border-brand-maroon hover:text-brand-maroon'
                  }`}
                >
                  <HeartIcon className="w-5 h-5" filled={wishlisted} />
                  <span className="hidden sm:inline">{wishlisted ? 'Saved' : 'Save'}</span>
                </button>
              </div>

              <button
                type="button"
                data-testid="buy-now-btn"
                onClick={handleBuyNow}
                disabled={isOutOfStock}
                className="w-full flex items-center justify-center gap-2 py-3.5 px-6 bg-stone-900 text-white rounded-xl text-sm font-semibold hover:bg-stone-800 transition-all shadow-sm disabled:opacity-40 disabled:cursor-not-allowed min-h-[48px]"
              >
                <span>{isOutOfStock ? 'Currently Sold Out' : 'Buy Now with UPI or COD'}</span>
              </button>

              {addedNotice && (
                <div className="p-2.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-center text-xs font-medium">
                  Piece added to your shopping bag!
                </div>
              )}

              <a
                href={buildWhatsAppLink(generateWhatsAppInquiry())}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="pdp-whatsapp-ask-btn"
                className="w-full flex items-center justify-center gap-2 py-3 px-6 bg-emerald-700 text-white rounded-xl text-xs font-semibold hover:bg-emerald-800 transition-colors min-h-[44px]"
              >
                <WhatsAppIcon className="w-4 h-4" />
                <span>Ask about this piece on WhatsApp</span>
              </a>

              {/* Honest Trust Micro-Copy */}
              <div className="p-3.5 bg-stone-50 rounded-xl border border-stone-200 divide-y divide-stone-200/80 text-xs text-stone-700 space-y-2 mt-3">
                <div className="flex items-center gap-2.5 pt-1 first:pt-0">
                  <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
                  <div>
                    <span className="font-semibold text-stone-900">Zero-Fee Instant UPI:</span>{' '}
                    <span>Google Pay, PhonePe, Paytm, BHIM, or Cash on Delivery.</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 pt-2">
                  <TruckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
                  <div>
                    <span className="font-semibold text-stone-900">Insured Keepsake Packaging:</span>{' '}
                    <span>Packed flat in sturdy cushioned jewellery boxes across India.</span>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 pt-2">
                  <CheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
                  <div>
                    <span className="font-semibold text-stone-900">Hand-Inspected in Bengaluru:</span>{' '}
                    <span>Checked for stone setting, polish, and smooth inner edges.</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Description, Box Contents, Care & Returns */}
            <div className="pt-4 border-t border-stone-200 space-y-4">
              <div>
                <h2 className="text-xs font-semibold uppercase tracking-wider text-stone-900 mb-1.5">
                  Craftsmanship &amp; Details
                </h2>
                <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                  {product.description ||
                    'Hand-finished in our Bengaluru studio with careful attention to stone alignment and wrist comfort.'}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg bg-brand-cream/50 border border-brand-sand space-y-1">
                  <span className="font-semibold text-stone-900 block">What&apos;s in the box</span>
                  <span className="text-stone-600">Selected bangle set, velvet keepsake box, care card.</span>
                </div>
                <div className="p-3 rounded-lg bg-brand-cream/50 border border-brand-sand space-y-1">
                  <span className="font-semibold text-stone-900 block">Care &amp; Polish</span>
                  <span className="text-stone-600">Store flat dry away from perfume, hairspray &amp; water.</span>
                </div>
                <div className="p-3 rounded-lg bg-brand-cream/50 border border-brand-sand space-y-1">
                  <span className="font-semibold text-stone-900 block">7-Day Size Exchange</span>
                  <span className="text-stone-600">Exchange unworn pieces in original box within 7 days.</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Image Zoom Lightbox Modal with Pinch/Double-Tap Zoom & Touch Swipe */}
      {zoomOpen && (
        <div
          data-testid="pdp-zoom-modal"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="fixed inset-0 z-50 bg-stone-950/90 flex flex-col items-center justify-center p-4"
          onClick={() => {
            setZoomScale(1);
            setZoomOpen(false);
          }}
        >
          <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
            <button
              type="button"
              data-testid="pdp-zoom-toggle-btn"
              aria-label={zoomScale === 1 ? 'Zoom in 2x' : 'Reset zoom'}
              onClick={(e) => {
                e.stopPropagation();
                setZoomScale((s) => (s === 1 ? 2 : 1));
              }}
              className="min-h-[44px] px-3.5 rounded-full bg-white text-stone-900 text-xs font-semibold shadow-lg"
            >
              {zoomScale === 1 ? '2x Zoom' : '1x Fit'}
            </button>
            <button
              type="button"
              aria-label="Close zoom modal"
              onClick={() => {
                setZoomScale(1);
                setZoomOpen(false);
              }}
              className="w-11 h-11 rounded-full bg-white text-stone-900 flex items-center justify-center shadow-lg"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          </div>
          <div
            className="overflow-auto max-w-full max-h-[82vh] flex items-center justify-center touch-pan-x touch-pan-y"
            onClick={(e) => e.stopPropagation()}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={mainImgSrc}
              alt={product.name}
              onDoubleClick={() => setZoomScale((s) => (s === 1 ? 2 : 1))}
              style={{ transform: `scale(${zoomScale})`, transformOrigin: 'center center' }}
              className="max-w-full max-h-[80vh] rounded-xl object-contain transition-transform duration-200"
            />
          </div>
        </div>
      )}

      {/* Mobile Bottom Sheet Bangle Size Selector */}
      {mobileSizeSheetOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-stone-950/60 flex items-end"
          data-testid="pdp-mobile-size-sheet"
          onClick={() => setMobileSizeSheetOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl p-5 safe-area-pb space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-brand-sand pb-3">
              <div>
                <h3 className="font-serif text-lg font-medium text-stone-900">Select Bangle Size</h3>
                <p className="text-xs text-stone-600">Free 7-day size exchange on unworn bangles</p>
              </div>
              <button
                type="button"
                aria-label="Close size selector"
                onClick={() => setMobileSizeSheetOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-stone-600"
              >
                <CloseIcon className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {variants.map((v) => {
                const vStock = v.availableStock ?? 5;
                const isSelected = selectedVariant?.id === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    disabled={vStock <= 0}
                    onClick={() => {
                      setSelectedVariantId(v.id);
                      setMobileSizeSheetOpen(false);
                    }}
                    className={`min-h-[48px] p-3 text-left rounded-xl border text-xs ${
                      isSelected
                        ? 'border-brand-maroon bg-brand-cream ring-1 ring-brand-maroon font-semibold'
                        : 'border-stone-200 bg-white'
                    }`}
                  >
                    <span className="block text-stone-900">{v.size ? `Size ${v.size}` : v.title}</span>
                    <span className="text-stone-600">
                      {v.size && SIZE_MM_LABELS[v.size] ? SIZE_MM_LABELS[v.size] : `${vStock} left`}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Sticky Add to Bag Bar */}
      <div
        data-testid="pdp-mobile-sticky-bar"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-stone-200 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-lg flex items-center justify-between gap-2.5"
      >
        <div>
          <span className="font-serif text-lg font-bold text-brand-maroon block leading-tight">
            {formatPrice(currentPricePaise)}
          </span>
          {variants.length > 0 ? (
            <button
              type="button"
              data-testid="pdp-mobile-size-sheet-btn"
              onClick={() => setMobileSizeSheetOpen(true)}
              className="text-xs font-semibold text-brand-maroon underline py-0.5"
            >
              {selectedVariant?.size ? `Size ${selectedVariant.size}` : 'Select size'} ▾
            </button>
          ) : (
            <span className="text-xs text-stone-600">Standard fit</span>
          )}
        </div>
        <button
          type="button"
          aria-pressed={wishlisted}
          aria-label={wishlisted ? 'Remove from wishlist' : 'Save to wishlist'}
          onClick={handleToggleWishlist}
          className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center ${
            wishlisted ? 'border-brand-maroon bg-rose-50 text-brand-maroon' : 'border-stone-300 bg-white text-stone-700'
          }`}
        >
          <HeartIcon className="w-5 h-5" filled={wishlisted} />
        </button>
        <button
          type="button"
          onClick={handleAddToCart}
          disabled={isOutOfStock}
          data-testid="pdp-mobile-add-btn"
          className="flex-1 min-h-[44px] py-2.5 px-4 bg-brand-maroon text-white rounded-xl text-xs font-semibold hover:bg-brand-deepMaroon disabled:opacity-50"
        >
          {isOutOfStock ? 'Out of stock' : '+ Add to Bag'}
        </button>
      </div>

      <BangleSizeGuideModal
        isOpen={sizeConfidenceModalOpen}
        onClose={() => setSizeConfidenceModalOpen(false)}
        initialSize={selectedVariant?.size || '2.6'}
      />
    </div>
  );
}
