'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { ArrowRightIcon, ShieldCheckIcon } from './icons';

const BangleSizeGuideModal = dynamic(
  () => import('./bangle-size-guide-modal').then((mod) => mod.BangleSizeGuideModal),
  { ssr: false }
);

const WRIST_SIZES = [
  { size: '2.2', mm: '54.0 mm', label: 'Petite' },
  { size: '2.4', mm: '57.2 mm', label: 'Small-Medium' },
  { size: '2.6', mm: '60.3 mm', label: 'Most Popular' },
  { size: '2.8', mm: '63.5 mm', label: 'Large' },
  { size: '2.10', mm: '66.7 mm', label: 'Extra Large' },
];

export function HomeBangleSizingStrip() {
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedSize, setSelectedSize] = useState('2.6');

  const openForSize = (sz: string) => {
    setSelectedSize(sz);
    setModalOpen(true);
  };

  return (
    <>
      <section
        data-testid="home-sizing-strip"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8"
      >
        <div className="bg-white rounded-2xl border border-brand-sand shadow-sm p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-xl">
            <span className="text-xs uppercase tracking-widest text-brand-darkGold font-semibold block">
              Wrist Size Matcher
            </span>
            <h2 className="font-serif text-xl sm:text-2xl font-medium text-stone-900">
              Find your wrist size in 30 seconds
            </h2>
            <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
              Tap your Indian bangle size below to view inner diameter, measure with an existing bangle, or shop pieces available in your size.
            </p>
            <div className="flex items-center gap-2 text-xs text-emerald-800 font-medium pt-1">
              <ShieldCheckIcon className="w-4 h-4 text-emerald-700 flex-shrink-0" />
              <span>Between two sizes? Pick the larger size for comfort over knuckles.</span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-wrap">
            <div className="grid grid-cols-5 gap-2">
              {WRIST_SIZES.map((item) => (
                <button
                  key={item.size}
                  type="button"
                  data-testid={`home-size-btn-${item.size}`}
                  onClick={() => openForSize(item.size)}
                  className="min-h-[52px] px-2.5 py-2 rounded-xl border border-brand-sand bg-brand-cream/60 hover:bg-brand-maroon hover:text-white hover:border-brand-maroon text-stone-900 transition-colors flex flex-col items-center justify-center text-center group"
                >
                  <span className="font-serif text-sm font-bold">{item.size}</span>
                  <span className="text-[10px] text-stone-600 group-hover:text-stone-100 leading-tight">
                    {item.mm}
                  </span>
                </button>
              ))}
            </div>

            <Link
              href={`/shop?size=${encodeURIComponent(selectedSize)}`}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-3 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-xs font-semibold transition-colors min-h-[44px] whitespace-nowrap"
            >
              <span>Shop Size {selectedSize}</span>
              <ArrowRightIcon className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>

      <BangleSizeGuideModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        initialSize={selectedSize}
      />
    </>
  );
}
