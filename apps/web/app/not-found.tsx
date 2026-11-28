import React from 'react';
import Link from 'next/link';

export default function NotFoundPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-16 sm:py-24 text-center space-y-6">
      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-brand-darkGold">
        NAVA CREATIONS Atelier
      </p>
      <h1 className="font-serif text-3xl sm:text-4xl text-brand-maroon">
        This piece could not be found
      </h1>
      <p className="text-sm sm:text-base text-stone-700 leading-relaxed">
        The bangle or bridal set you requested is unlisted, retired, or no longer available at this address.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
        <Link
          href="/shop"
          className="inline-flex items-center justify-center min-h-[44px] px-6 py-3 rounded-lg bg-brand-maroon text-white text-sm font-semibold hover:bg-brand-deepMaroon transition-colors"
        >
          Browse Jewellery Collection
        </Link>
        <Link
          href="/"
          className="inline-flex items-center justify-center min-h-[44px] px-6 py-3 rounded-lg bg-white border border-stone-300 text-stone-800 text-sm font-semibold hover:border-brand-maroon transition-colors"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
}
