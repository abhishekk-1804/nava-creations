'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { SearchIcon, CloseIcon, ChevronDownIcon } from './icons';
import { trackFunnelEvent } from '@/lib/analytics';

interface ShopFiltersClientProps {
  categories: Array<{ id: string; name: string; slug: string }>;
  collections: Array<{ id: string; name: string; slug: string }>;
  activeFilters: {
    search?: string;
    category?: string;
    collection?: string;
    size?: string;
    price?: string;
    occasion?: string;
    material?: string;
    colour?: string;
    sort?: string;
  };
  totalCount: number;
  shownCount: number;
}

const SIZE_OPTIONS = ['2.2', '2.4', '2.6', '2.8', '2.10', '2.12', '2.14'];
const PRICE_OPTIONS = [
  { label: 'All Prices', value: '' },
  { label: 'Under ₹1,500', value: 'under-1500' },
  { label: '₹1,500 – ₹3,000', value: '1500-3000' },
  { label: 'Above ₹3,000', value: 'above-3000' },
];
const OCCASION_OPTIONS = [
  { label: 'All Occasions', value: '' },
  { label: 'Bridal', value: 'Bridal' },
  { label: 'Festive', value: 'Festive' },
  { label: 'Handmade', value: 'Handmade' },
  { label: 'Return Gifts', value: 'Gift' },
];
const MATERIAL_OPTIONS = [
  { label: 'All Craft Styles', value: '' },
  { label: 'Kundan & Jadau', value: 'Kundan' },
  { label: 'Meenakari', value: 'Meenakari' },
  { label: 'Temple Nakshi', value: 'Temple' },
  { label: 'Velvet & Silk', value: 'Velvet' },
  { label: 'Pearl', value: 'Pearl' },
];
const COLOUR_OPTIONS = [
  { label: 'All Colours', value: '' },
  { label: 'Maroon & Ruby', value: 'Maroon' },
  { label: 'Gold & Antique', value: 'Gold' },
  { label: 'Pink & Rose', value: 'Pink' },
  { label: 'Ivory & Pearl', value: 'Ivory' },
  { label: 'Emerald & Mint', value: 'Emerald' },
];
const SORT_OPTIONS = [
  { label: 'Recommended', value: 'recommended' },
  { label: 'Best deals', value: 'best-deals' },
  { label: 'Top rated', value: 'top-rated' },
  { label: 'Price: Low to High', value: 'price-asc' },
  { label: 'Price: High to Low', value: 'price-desc' },
  { label: 'Newest', value: 'newest' },
];

export function ShopFiltersClient({
  categories,
  collections,
  activeFilters,
  totalCount,
  shownCount,
}: ShopFiltersClientProps) {
  const router = useRouter();
  const [hydrated, setHydrated] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [searchValue, setSearchValue] = useState(activeFilters.search || '');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const isTypingRef = useRef(false);
  const isInitialMount = useRef(true);

  useEffect(() => {
    setHydrated(true);
    trackFunnelEvent('view_item_list', {
      totalCount,
      shownCount,
      category: activeFilters.category || null,
      size: activeFilters.size || null,
      sort: activeFilters.sort || 'recommended',
    });
    if (activeFilters.search && totalCount === 0) {
      trackFunnelEvent('search_zero_results', {
        queryLength: activeFilters.search.trim().length,
        hasDigits: /\d{4,}/.test(activeFilters.search),
      });
    }
  }, [totalCount, shownCount, activeFilters.category, activeFilters.size, activeFilters.sort, activeFilters.search]);

  // Keep input synchronized if activeFilters.search changes externally (chips, popstate)
  useEffect(() => {
    if (!isTypingRef.current) {
      setSearchValue(activeFilters.search || '');
    }
  }, [activeFilters.search]);

  const buildUrl = useCallback(
    (updates: Record<string, string | undefined>) => {
      const currentParams = new URLSearchParams(
        typeof window !== 'undefined' ? window.location.search : ''
      );
      const merged: Record<string, string | undefined> = {
        search: currentParams.get('search') ?? activeFilters.search,
        category: currentParams.get('category') ?? activeFilters.category,
        collection: currentParams.get('collection') ?? activeFilters.collection,
        size: currentParams.get('size') ?? activeFilters.size,
        price: currentParams.get('price') ?? activeFilters.price,
        occasion: currentParams.get('occasion') ?? activeFilters.occasion,
        material: currentParams.get('material') ?? activeFilters.material,
        colour: currentParams.get('colour') ?? activeFilters.colour,
        sort: currentParams.get('sort') ?? activeFilters.sort,
        ...updates,
      };

      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(merged)) {
        if (v && v.trim() !== '') {
          params.set(k, v.trim());
        }
      }
      const qs = params.toString();
      return qs ? `/shop?${qs}` : '/shop';
    },
    [activeFilters]
  );

  const applyUpdate = useCallback(
    (updates: Record<string, string | undefined>) => {
      const nextUrl = buildUrl(updates);
      router.replace(nextUrl, { scroll: false });
    },
    [buildUrl, router]
  );

  // 250ms debounced instant search
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    const trimmed = searchValue.trim();
    const currentActive = (activeFilters.search || '').trim();
    if (trimmed === currentActive) {
      return;
    }

    const timer = setTimeout(() => {
      isTypingRef.current = false;
      applyUpdate({
        search: trimmed || undefined,
        // Reset page back to 1 on new search query
        page: undefined,
      });
    }, 250);

    return () => clearTimeout(timer);
  }, [searchValue, activeFilters.search, applyUpdate]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    isTypingRef.current = false;
    applyUpdate({ search: searchValue.trim() || undefined, page: undefined });
  };

  const activeChips: Array<{ key: string; label: string }> = [];
  if (activeFilters.search) activeChips.push({ key: 'search', label: `Search: "${activeFilters.search}"` });
  if (activeFilters.category) {
    const catName = categories.find((c) => c.slug === activeFilters.category || c.id === activeFilters.category)?.name || activeFilters.category;
    activeChips.push({ key: 'category', label: `Category: ${catName}` });
  }
  if (activeFilters.collection) {
    const colName = collections.find((c) => c.slug === activeFilters.collection || c.id === activeFilters.collection)?.name || activeFilters.collection;
    activeChips.push({ key: 'collection', label: `Collection: ${colName}` });
  }
  if (activeFilters.size) activeChips.push({ key: 'size', label: `Size: ${activeFilters.size}` });
  if (activeFilters.price) {
    const priceLabel = PRICE_OPTIONS.find((p) => p.value === activeFilters.price)?.label || activeFilters.price;
    activeChips.push({ key: 'price', label: `Price: ${priceLabel}` });
  }
  if (activeFilters.occasion) activeChips.push({ key: 'occasion', label: `Occasion: ${activeFilters.occasion}` });
  if (activeFilters.material) activeChips.push({ key: 'material', label: `Craft: ${activeFilters.material}` });
  if (activeFilters.colour) activeChips.push({ key: 'colour', label: `Colour: ${activeFilters.colour}` });

  if (!hydrated) {
    return (
      <div className="h-24 rounded-xl bg-white/60 border border-stone-200 animate-pulse" aria-hidden="true" />
    );
  }

  return (
    <div className="space-y-4">
      {/* Live Result Count Announcement for Screen Readers */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
        data-testid="shop-search-aria-live"
      >
        {totalCount === 0
          ? `No pieces matching “${activeFilters.search || searchValue}” found`
          : `Showing ${shownCount} of ${totalCount} piece${totalCount === 1 ? '' : 's'}`}
      </div>

      {/* Top Search + Mobile Drawer Button + Sort */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 flex-1 max-w-xl" role="search">
          <div className="relative flex-1">
            <input
              ref={searchInputRef}
              type="search"
              enterKeyHint="search"
              name="search"
              value={searchValue}
              onChange={(e) => {
                isTypingRef.current = true;
                setSearchValue(e.target.value);
              }}
              placeholder="Search bangles, bridal chuda, Kundan..."
              aria-label="Search accessories by name or keyword"
              data-testid="shop-search-input"
              className="w-full pl-9 pr-10 py-2.5 text-base sm:text-xs border border-stone-300 rounded-lg bg-white text-stone-900 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon min-h-[44px]"
            />
            <SearchIcon className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            {searchValue.length > 0 && (
              <button
                type="button"
                data-testid="shop-search-clear"
                aria-label="Clear search query"
                onClick={() => {
                  setSearchValue('');
                  isTypingRef.current = false;
                  applyUpdate({ search: undefined, page: undefined });
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-stone-400 hover:text-stone-700 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full transition-colors"
              >
                <CloseIcon className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="submit"
            aria-label="Filter"
            className="px-4 py-2.5 bg-brand-maroon text-white text-xs font-semibold rounded-lg hover:bg-brand-deepMaroon transition-colors min-h-[44px]"
          >
            Filter
          </button>
        </form>

        <div className="flex items-center justify-between lg:justify-end gap-2">
          <button
            type="button"
            data-testid="mobile-filters-toggle"
            onClick={() => setMobileFiltersOpen(!mobileFiltersOpen)}
            className="lg:hidden px-3.5 py-2.5 bg-white border border-stone-300 text-stone-800 rounded-lg text-xs font-semibold min-h-[44px]"
          >
            {mobileFiltersOpen ? 'Hide Filters' : `Filters${activeChips.length ? ` (${activeChips.length})` : ''}`}
          </button>

          <div className="flex items-center gap-2">
            <label htmlFor="shop-sort-select" className="text-xs text-stone-600 font-medium whitespace-nowrap">
              Sort:
            </label>
            <div className="relative">
              <select
                id="shop-sort-select"
                data-testid="shop-sort-select"
                value={activeFilters.sort || 'recommended'}
                onChange={(e) => {
                  const nextSort = e.target.value;
                  trackFunnelEvent('sort_applied', { sort: nextSort });
                  applyUpdate({ sort: nextSort === 'recommended' ? undefined : nextSort });
                }}
                aria-label="Sort products"
                className="appearance-none pl-3 pr-8 py-2.5 text-xs font-medium border border-stone-300 rounded-lg bg-white text-stone-800 focus:outline-none focus:border-brand-maroon focus:ring-1 focus:ring-brand-maroon min-h-[44px] min-w-[155px] cursor-pointer"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <div className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-500">
                <ChevronDownIcon className="w-4 h-4" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Backdrop for Mobile Filter Bottom Sheet */}
      {mobileFiltersOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileFiltersOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Multi-Facet Filter Bar (Desktop grid + Slide-up Mobile Bottom Sheet) */}
      <div
        data-testid="shop-filter-bar"
        className={`${
          mobileFiltersOpen
            ? 'fixed inset-x-0 bottom-0 z-50 bg-white rounded-t-3xl p-5 shadow-2xl border-t border-brand-sand max-h-[85vh] overflow-y-auto grid grid-cols-1 gap-3 lg:static lg:z-auto lg:rounded-xl lg:p-3.5 lg:shadow-xs lg:border lg:border-stone-200 lg:grid-cols-6'
            : 'hidden lg:grid lg:grid-cols-6 gap-2.5 p-3.5 bg-white rounded-xl border border-stone-200 shadow-xs'
        }`}
      >
        {/* Mobile Sheet Header */}
        <div className="flex items-center justify-between border-b border-stone-200 pb-3 lg:hidden">
          <div>
            <h3 className="font-serif text-base font-semibold text-stone-900">Filter Collection</h3>
            <p className="text-xs text-stone-500">Narrow by category, bangle size, craft, or budget</p>
          </div>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(false)}
            aria-label="Close filter sheet"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-stone-500 hover:bg-stone-100"
          >
            <CloseIcon className="w-5 h-5" />
          </button>
        </div>
        <select
          aria-label="Filter by product category"
          data-testid="filter-category-select"
          value={activeFilters.category || ''}
          onChange={(e) => applyUpdate({ category: e.target.value || undefined })}
          className="text-base sm:text-xs border border-stone-200 rounded-lg px-2.5 py-2.5 bg-stone-50 text-stone-800 focus:outline-none focus:border-brand-maroon min-h-[44px]"
        >
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by bangle size"
          data-testid="filter-size-select"
          value={activeFilters.size || ''}
          onChange={(e) => applyUpdate({ size: e.target.value || undefined })}
          className="text-base sm:text-xs border border-stone-200 rounded-lg px-2.5 py-2.5 bg-stone-50 text-stone-800 focus:outline-none focus:border-brand-maroon min-h-[44px]"
        >
          <option value="">All Bangle Sizes</option>
          {SIZE_OPTIONS.map((sz) => (
            <option key={sz} value={sz}>
              Size {sz}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by price range"
          data-testid="filter-price-select"
          value={activeFilters.price || ''}
          onChange={(e) => applyUpdate({ price: e.target.value || undefined })}
          className="text-base sm:text-xs border border-stone-200 rounded-lg px-2.5 py-2.5 bg-stone-50 text-stone-800 focus:outline-none focus:border-brand-maroon min-h-[44px]"
        >
          {PRICE_OPTIONS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by occasion"
          data-testid="filter-occasion-select"
          value={activeFilters.occasion || ''}
          onChange={(e) => applyUpdate({ occasion: e.target.value || undefined })}
          className="text-base sm:text-xs border border-stone-200 rounded-lg px-2.5 py-2.5 bg-stone-50 text-stone-800 focus:outline-none focus:border-brand-maroon min-h-[44px]"
        >
          {OCCASION_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by craft material"
          data-testid="filter-material-select"
          value={activeFilters.material || ''}
          onChange={(e) => applyUpdate({ material: e.target.value || undefined })}
          className="text-base sm:text-xs border border-stone-200 rounded-lg px-2.5 py-2.5 bg-stone-50 text-stone-800 focus:outline-none focus:border-brand-maroon min-h-[44px]"
        >
          {MATERIAL_OPTIONS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by colour"
          data-testid="filter-colour-select"
          value={activeFilters.colour || ''}
          onChange={(e) => applyUpdate({ colour: e.target.value || undefined })}
          className="text-base sm:text-xs border border-stone-200 rounded-lg px-2.5 py-2.5 bg-stone-50 text-stone-800 focus:outline-none focus:border-brand-maroon min-h-[44px]"
        >
          {COLOUR_OPTIONS.map((col) => (
            <option key={col.value} value={col.value}>
              {col.label}
            </option>
          ))}
        </select>

        {/* Mobile Sheet Footer Actions */}
        <div className="flex items-center gap-2 pt-2 border-t border-stone-200 lg:hidden">
          <button
            type="button"
            onClick={() => {
              router.replace('/shop', { scroll: false });
              setMobileFiltersOpen(false);
            }}
            className="flex-1 min-h-[44px] rounded-xl border border-stone-300 text-xs font-medium text-stone-700"
          >
            Reset Filters
          </button>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(false)}
            data-testid="mobile-filters-apply-btn"
            className="flex-1 min-h-[44px] rounded-xl bg-brand-maroon text-white text-xs font-semibold"
          >
            Show {totalCount} Pieces
          </button>
        </div>
      </div>

      {/* Active Filter Chips & Live Result Count */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5" data-testid="active-filter-chips">
          <span className="text-stone-600 font-medium mr-1" data-testid="shop-results-count">
            Showing {shownCount} of {totalCount} piece{totalCount === 1 ? '' : 's'}
          </span>

          {activeChips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => applyUpdate({ [chip.key]: undefined })}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-brand-cream border border-brand-sand text-brand-maroon font-medium hover:bg-brand-sand transition-colors min-h-[32px]"
            >
              <span>{chip.label}</span>
              <CloseIcon className="w-3 h-3" />
            </button>
          ))}

          {activeChips.length > 0 && (
            <button
              type="button"
              onClick={() => {
                router.replace('/shop', { scroll: false });
              }}
              data-testid="clear-all-filters-btn"
              className="text-stone-600 hover:text-brand-maroon underline ml-1 font-medium py-2 min-h-[44px] flex items-center"
            >
              Clear all
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
