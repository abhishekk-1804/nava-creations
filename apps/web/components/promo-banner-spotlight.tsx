import React from 'react';
import Link from 'next/link';
import { SafeImage } from '@/components/safe-image';
import { ArrowRightIcon } from '@/components/icons';
import { isSafeRelativeContentPath } from '@/lib/content-defaults';

export interface PromoBannerProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  desktopImageUrl?: string;
  mobileImageUrl?: string;
  ctaLabel?: string;
  ctaPath?: string;
  compactPreview?: boolean;
}

export function PromoBannerSpotlight({
  eyebrow,
  title,
  subtitle,
  desktopImageUrl,
  mobileImageUrl,
  ctaLabel,
  ctaPath,
  compactPreview = false,
}: PromoBannerProps) {
  const safeHref = ctaPath && isSafeRelativeContentPath(ctaPath) ? ctaPath : '/shop';
  const hasDesktopImg = Boolean(desktopImageUrl && desktopImageUrl.trim() !== '');
  const hasMobileImg = Boolean(mobileImageUrl && mobileImageUrl.trim() !== '');

  return (
    <section
      data-testid="storefront-promo-banner"
      className={compactPreview ? 'px-4 py-4' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8'}
    >
      <div className="relative rounded-2xl overflow-hidden bg-gradient-to-r from-[#2D0D14] via-[#4A1722] to-[#3B1019] text-white border border-brand-gold/30 shadow-md">
        <div className="grid grid-cols-1 md:grid-cols-12 items-center">
          <div
            className={`${
              hasDesktopImg || hasMobileImg ? 'md:col-span-7' : 'md:col-span-12'
            } p-6 sm:p-8 lg:p-10 space-y-3`}
          >
            {eyebrow && (
              <span className="inline-block text-[11px] uppercase tracking-[0.2em] font-semibold text-amber-200">
                {eyebrow}
              </span>
            )}
            <h2 className="font-serif text-xl sm:text-2xl lg:text-3xl font-medium text-white leading-snug">
              {title}
            </h2>
            {subtitle && (
              <p className="text-sm text-amber-50/90 max-w-2xl leading-relaxed">{subtitle}</p>
            )}
            {ctaLabel && (
              <div className="pt-2">
                <Link
                  href={safeHref}
                  className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-brand-gold hover:bg-amber-400 text-stone-950 font-semibold text-xs uppercase tracking-wider transition-colors shadow-sm"
                >
                  <span>{ctaLabel}</span>
                  <ArrowRightIcon className="w-4 h-4" />
                </Link>
              </div>
            )}
          </div>

          {(hasDesktopImg || hasMobileImg) && (
            <div className="md:col-span-5 relative h-52 sm:h-64 md:h-full min-h-[220px] bg-black/20">
              {hasDesktopImg && (
                <SafeImage
                  src={desktopImageUrl!}
                  alt={title}
                  width={900}
                  height={540}
                  className={`${hasMobileImg ? 'hidden sm:block' : 'block'} w-full h-full object-cover`}
                />
              )}
              {hasMobileImg && (
                <SafeImage
                  src={mobileImageUrl!}
                  alt={title}
                  width={720}
                  height={480}
                  className={`${hasDesktopImg ? 'block sm:hidden' : 'block'} w-full h-full object-cover`}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
