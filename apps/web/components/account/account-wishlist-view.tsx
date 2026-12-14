'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { SafeImage } from '@/components/safe-image';
import { useCart } from '@/lib/cart-context';
import {
  readGuestWishlist,
  writeGuestWishlist,
  clearGuestWishlist,
  notifyWishlistChanged,
} from '@/lib/wishlist-client';

interface WishlistVariant {
  id: string;
  size: string | null;
  title: string;
  sku: string;
  pricePaise: number;
  availableStock: number;
}

interface WishlistEntry {
  id: string;
  productId: string;
  variantId?: string | null;
  preferredSize?: string | null;
  product: {
    id: string;
    name: string;
    slug: string;
    pricePaise: number;
    compareAtPricePaise?: number | null;
    isMadeToOrder?: boolean;
    imageUrl?: string | null;
    variants: WishlistVariant[];
  };
}

export function AccountWishlistView({ isAuthenticated = true }: { isAuthenticated?: boolean }) {
  const { addItem, openDrawer, formatPrice } = useCart();
  const [items, setItems] = useState<WishlistEntry[]>([]);
  const [guestItems, setGuestItems] = useState<Array<{ productId: string; variantId?: string | null; preferredSize?: string | null }>>([]);
  const [selectedVariantMap, setSelectedVariantMap] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAuthenticatedWishlist = async () => {
    setLoading(true);
    try {
      const localGuest = readGuestWishlist();
      if (localGuest.length > 0) {
        const mergeRes = await fetch('/api/wishlist', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: localGuest }),
        });
        if (mergeRes.ok) {
          clearGuestWishlist();
        }
      }
      const res = await fetch('/api/wishlist', { cache: 'no-store' });
      const data = await res.json();
      const loaded: WishlistEntry[] = Array.isArray(data.items) ? data.items : [];
      setItems(loaded);
      const nextMap: Record<string, string> = {};
      for (const item of loaded) {
        const defaultVar =
          item.product.variants.find((v) => v.id === item.variantId) ||
          item.product.variants.find((v) => v.size && v.size === item.preferredSize) ||
          item.product.variants.find((v) => v.availableStock > 0) ||
          item.product.variants[0];
        if (defaultVar) nextMap[item.productId] = defaultVar.id;
      }
      setSelectedVariantMap(nextMap);
      notifyWishlistChanged();
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isAuthenticated) {
      loadAuthenticatedWishlist();
    } else {
      setGuestItems(readGuestWishlist());
      setLoading(false);
    }
  }, [isAuthenticated]);

  const handleMoveToBag = async (entry: WishlistEntry) => {
    const pickedId = selectedVariantMap[entry.productId] || entry.variantId;
    const variant =
      entry.product.variants.find((v) => v.id === pickedId) ||
      entry.product.variants.find((v) => v.availableStock > 0);
    if (!variant || variant.availableStock <= 0) {
      setNotice('Please select an in-stock bangle size before moving this piece to your bag.');
      return;
    }

    addItem(
      {
        productId: entry.product.id,
        variantId: variant.id,
        name: entry.product.name,
        size: variant.size || null,
        sku: variant.sku,
        pricePaise: variant.pricePaise || entry.product.pricePaise,
        compareAtPricePaise: entry.product.compareAtPricePaise,
        imageUrl: entry.product.imageUrl || null,
        quantity: 1,
        maxStock: variant.availableStock,
      },
      false
    );

    await fetch(`/api/wishlist?productId=${encodeURIComponent(entry.productId)}`, {
      method: 'DELETE',
    });
    setItems((prev) => prev.filter((x) => x.productId !== entry.productId));
    notifyWishlistChanged();
    openDrawer();
  };

  const handleRemove = async (productId: string) => {
    if (!isAuthenticated) {
      const next = guestItems.filter((i) => i.productId !== productId);
      setGuestItems(next);
      writeGuestWishlist(next);
      return;
    }
    const res = await fetch(`/api/wishlist?productId=${encodeURIComponent(productId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setItems((prev) => prev.filter((x) => x.productId !== productId));
      notifyWishlistChanged();
    }
  };

  return (
    <div className="space-y-6" data-testid="account-wishlist-page">
      <div className="bg-white rounded-2xl border border-brand-sand p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-medium text-stone-900">Saved Wishlist</h1>
          <p className="text-[13px] text-stone-600 mt-0.5">
            Synced to your NAVA account with live bangle size stock and 1-tap Move to Bag.
          </p>
        </div>
        <Link
          href="/shop"
          className="min-h-[44px] inline-flex items-center px-5 py-2.5 border border-stone-300 rounded-xl text-[13px] font-medium text-stone-800 hover:bg-stone-50"
        >
          Explore Jewellery
        </Link>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-[13px] text-amber-900">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center text-[13px] text-stone-500">
          Loading saved wishlist...
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-brand-sand p-8 text-center space-y-3">
          <p className="text-[13px] text-stone-600">
            Your wishlist is currently empty. Tap the heart icon on any handcrafted bangle to save it here.
          </p>
          <Link
            href="/shop"
            className="inline-flex min-h-[44px] items-center px-5 py-2.5 bg-brand-maroon text-white rounded-xl text-[13px] font-medium"
          >
            Browse Bangles &amp; Bridal Sets
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((entry) => {
            const chosenId = selectedVariantMap[entry.productId] || '';
            const chosenVariant =
              entry.product.variants.find((v) => v.id === chosenId) || entry.product.variants[0];
            const inStock = (chosenVariant?.availableStock ?? 0) > 0;

            return (
              <div
                key={entry.id}
                data-testid={`wishlist-card-${entry.product.slug}`}
                className="bg-white rounded-2xl border border-brand-sand p-4 flex flex-col gap-3"
              >
                <div className="flex gap-3.5">
                  <div className="w-20 h-20 rounded-xl bg-stone-100 border border-stone-200 overflow-hidden flex-shrink-0">
                    <SafeImage
                      src={entry.product.imageUrl || '/branding/nava-product-placeholder.jpg'}
                      alt={entry.product.name}
                      width={80}
                      height={80}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <Link
                      href={`/products/${entry.product.slug}`}
                      className="font-serif text-base font-medium text-stone-900 hover:text-brand-maroon line-clamp-2"
                    >
                      {entry.product.name}
                    </Link>
                    <div className="font-semibold text-sm text-brand-maroon mt-1">
                      {formatPrice(chosenVariant?.pricePaise || entry.product.pricePaise)}
                    </div>
                    <span
                      className={`inline-block mt-1 px-2 py-0.5 rounded text-[11px] font-semibold ${
                        inStock ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {inStock
                        ? `${chosenVariant?.availableStock} available`
                        : 'Selected size out of stock'}
                    </span>
                  </div>
                </div>

                {entry.product.variants.length > 0 && (
                  <div>
                    <label
                      htmlFor={`wl-size-${entry.productId}`}
                      className="block text-xs font-semibold text-stone-700 mb-1"
                    >
                      Select Bangle Size
                    </label>
                    <select
                      id={`wl-size-${entry.productId}`}
                      value={chosenId}
                      onChange={(e) =>
                        setSelectedVariantMap((prev) => ({ ...prev, [entry.productId]: e.target.value }))
                      }
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-[13px] border border-stone-300 rounded-xl bg-white"
                    >
                      {entry.product.variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.size ? `Size ${v.size}` : v.title}{' '}
                          {v.availableStock > 0 ? `(${v.availableStock} left)` : '(Out of stock)'}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex gap-2 mt-auto">
                  <button
                    type="button"
                    disabled={!inStock}
                    onClick={() => handleMoveToBag(entry)}
                    data-testid={`wishlist-move-bag-${entry.product.slug}`}
                    className="flex-1 min-h-[44px] px-4 py-2 bg-brand-maroon text-white rounded-xl text-[13px] font-semibold hover:bg-brand-deepMaroon disabled:opacity-40"
                  >
                    Move to Bag
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemove(entry.productId)}
                    data-testid={`wishlist-remove-${entry.product.slug}`}
                    className="min-h-[44px] px-4 py-2 border border-stone-300 text-stone-700 rounded-xl text-[13px] font-medium hover:bg-stone-50"
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
