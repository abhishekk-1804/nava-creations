'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useCart, CartItem } from '@/lib/cart-context';
import {
  ShoppingBagIcon,
  TrashIcon,
  PlusIcon,
  MinusIcon,
  WhatsAppIcon,
  ArrowRightIcon,
  ShieldCheckIcon,
  TruckIcon,
  ChevronRightIcon,
  AlertCircleIcon,
} from '@/components/icons';
import { buildWhatsAppLink } from '@/lib/config';
import { trackFunnelEvent } from '@/lib/analytics';
import { lookupLocalIndianPincode } from '@/lib/pincode-lookup';
import { calculateBulkTierForLine } from '@/lib/bulk-pricing';

const SAVED_ITEMS_KEY = 'nava_saved_for_later_v1';

export default function CartPage() {
  const {
    items,
    addItem,
    removeItem,
    updateQuantity,
    clearCart,
    subtotalPaise,
    formatPrice,
    totalItems,
    validateCartWithServer,
    isValidating,
  } = useCart();

  const [warnings, setWarnings] = useState<string[]>([]);
  const [freeShippingThresholdPaise, setFreeShippingThresholdPaise] = useState<number>(199900);
  const [standardLeadTimeDays, setStandardLeadTimeDays] = useState<number>(4);
  const [savedItems, setSavedItems] = useState<CartItem[]>([]);
  const [pincode, setPincode] = useState('');
  const [pincodeResult, setPincodeResult] = useState<string | null>(null);
  const validatedOnMountRef = useRef(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SAVED_ITEMS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSavedItems(parsed);
      }
    } catch {}

    fetch('/api/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.settings?.freeShippingThresholdPaise) {
          setFreeShippingThresholdPaise(data.settings.freeShippingThresholdPaise);
        }
        if (data?.settings?.standardLeadTimeDays) {
          setStandardLeadTimeDays(data.settings.standardLeadTimeDays);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_ITEMS_KEY, JSON.stringify(savedItems));
    } catch {}
  }, [savedItems]);

  useEffect(() => {
    if (!validatedOnMountRef.current && items.length > 0) {
      validatedOnMountRef.current = true;
      validateCartWithServer().then((warns) => {
        if (warns && warns.length > 0) {
          setWarnings(warns);
        }
      });
    }
  }, [items.length, validateCartWithServer]);

  const handleSaveForLater = (item: CartItem) => {
    setSavedItems((prev) => {
      if (prev.some((s) => s.id === item.id)) return prev;
      return [item, ...prev];
    });
    removeItem(item.id);
  };

  const handleMoveToBag = (saved: CartItem) => {
    addItem({
      productId: saved.productId,
      variantId: saved.variantId,
      name: saved.name,
      size: saved.size,
      sku: saved.sku,
      pricePaise: saved.pricePaise,
      compareAtPricePaise: saved.compareAtPricePaise,
      imageUrl: saved.imageUrl,
      quantity: saved.quantity || 1,
      maxStock: saved.maxStock || 10,
    });
    setSavedItems((prev) => prev.filter((s) => s.id !== saved.id));
  };

  const handleRemoveSaved = (id: string) => {
    setSavedItems((prev) => prev.filter((s) => s.id !== id));
  };

  const handleCheckPincode = async () => {
    const clean = pincode.trim();
    if (!/^[1-9][0-9]{5}$/.test(clean)) {
      setPincodeResult('Enter a valid 6-digit Indian PIN code.');
      return;
    }
    const localHit = lookupLocalIndianPincode(clean, standardLeadTimeDays);
    if (localHit) {
      setPincodeResult(
        `Delivers to ${localHit.city}, ${localHit.stateName} · Est. dispatch ${localHit.leadTimeDays} business days`
      );
      return;
    }
    try {
      const res = await fetch(`/api/pincode/${clean}`);
      const data = res.ok ? await res.json() : null;
      if (data?.success) {
        setPincodeResult(
          `Delivers to ${data.city || clean}, ${data.stateName || 'India'} · Est. dispatch ${data.leadTimeDays || standardLeadTimeDays} business days`
        );
      } else {
        setPincodeResult(`Standard dispatch in ${standardLeadTimeDays} business days.`);
      }
    } catch {
      setPincodeResult(`Standard dispatch in ${standardLeadTimeDays} business days.`);
    }
  };

  const isTrialCart = items.some(
    (it) => it.sku === 'NAV-DEMO-UPI-1RS' || it.name.includes('₹1') || it.pricePaise === 100
  );
  const MILESTONE_1_PAISE = freeShippingThresholdPaise;
  const MILESTONE_2_PAISE = 349900;
  const isFreeShippingUnlocked = isTrialCart || subtotalPaise >= MILESTONE_1_PAISE;
  const isCashbackUnlocked = isTrialCart || subtotalPaise >= MILESTONE_2_PAISE;
  const remainingForM1 = Math.max(0, MILESTONE_1_PAISE - subtotalPaise);
  const remainingForM2 = Math.max(0, MILESTONE_2_PAISE - subtotalPaise);
  const percentComplete = isCashbackUnlocked
    ? 100
    : Math.min(100, Math.round((subtotalPaise / MILESTONE_2_PAISE) * 100));

  const generateWhatsAppOrder = () => {
    let msg = 'Hello NAVA Creations! I would like to place an order from your website:\n\n';
    items.forEach((item, idx) => {
      msg += `*${idx + 1}. ${item.name}*\n`;
      msg += `   Size: ${item.size || 'Standard'}\n`;
      msg += `   Qty: ${item.quantity}\n`;
      msg += `   Price: ${formatPrice(item.pricePaise * item.quantity)}\n\n`;
    });
    msg += `*Subtotal:* ${formatPrice(subtotalPaise)}\n`;
    msg += 'Kindly share delivery estimate and payment link. Thank you!';
    return msg;
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 space-y-8">
      <nav aria-label="Breadcrumb" className="flex items-center text-xs text-stone-500 gap-1.5">
        <Link href="/" prefetch={true} className="hover:text-brand-maroon">
          Home
        </Link>
        <ChevronRightIcon className="w-3.5 h-3.5" />
        <span className="text-stone-900 font-medium">Shopping Bag</span>
      </nav>

      <div className="border-b border-brand-sand pb-4">
        <h1 className="font-serif text-3xl sm:text-4xl font-normal text-stone-900">
          Your Shopping Bag
        </h1>
        <p className="text-xs sm:text-sm text-stone-600 mt-1">
          {totalItems > 0
            ? `Review your ${totalItems} selected piece${totalItems > 1 ? 's' : ''}.`
            : 'Your bag is currently empty.'}
        </p>
      </div>

      {/* Single Combined Shipping + Wallet Reward Progress Bar */}
      {items.length > 0 && (
        <div
          data-testid="shipping-progress-bar"
          className="p-4 sm:p-5 bg-white rounded-xl border border-brand-sand/80 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <TruckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
              {isCashbackUnlocked ? (
                <span className="font-semibold text-emerald-800">
                  Unlocked: Complimentary Insured Shipping &amp; Free Insured Courier + ₹250 Wallet Reward (unlocks post-delivery)
                </span>
              ) : isFreeShippingUnlocked ? (
                <span className="text-stone-700">
                  <strong className="text-emerald-700">Complimentary Insured Shipping &amp; Free Insured Courier Unlocked.</strong>{' '}
                  Add <strong className="text-brand-maroon">{formatPrice(remainingForM2)}</strong> more to unlock{' '}
                  <strong className="text-amber-800">+₹250 Wallet Reward</strong> after delivery.
                </span>
              ) : (
                <span className="text-stone-700">
                  Add <strong className="text-brand-maroon">{formatPrice(remainingForM1)}</strong> more for{' '}
                  <strong>Complimentary Insured Shipping</strong> (Free Insured Courier over {formatPrice(MILESTONE_1_PAISE)}).
                </span>
              )}
            </div>
            <span className="font-mono text-xs font-semibold text-stone-600 bg-stone-100 px-2 py-0.5 rounded">
              {percentComplete}%
            </span>
          </div>

          <div className="relative w-full bg-stone-100 rounded-full h-2.5 overflow-hidden">
            <div
              className={`h-2.5 rounded-full transition-all duration-500 ${
                isCashbackUnlocked
                  ? 'bg-gradient-to-r from-emerald-500 to-amber-500'
                  : isFreeShippingUnlocked
                  ? 'bg-emerald-600'
                  : 'bg-brand-maroon'
              }`}
              style={{ width: `${percentComplete}%` }}
            />
          </div>
        </div>
      )}

      {warnings.length > 0 && (
        <div className="p-4 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg text-xs space-y-1">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircleIcon className="w-4 h-4 text-amber-700 flex-shrink-0" />
            <span>Bag Inventory &amp; Price Updated</span>
          </div>
          {warnings.map((w, idx) => (
            <p key={idx} className="text-amber-800 text-xs pl-6">
              &bull; {w}
            </p>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <div className="py-16 text-center bg-white rounded-xl border border-stone-200 p-8 max-w-lg mx-auto">
          <div className="w-16 h-16 rounded-full bg-brand-cream flex items-center justify-center text-brand-maroon mx-auto mb-4">
            <ShoppingBagIcon className="w-8 h-8" />
          </div>
          <h2 className="font-serif text-2xl text-stone-900 mb-2">No items in your bag</h2>
          <p className="text-xs text-stone-600 mb-6 leading-relaxed">
            Explore our handcrafted bangles, Kundan sets, and bridal chudas from Bengaluru.
          </p>
          <Link
            href="/shop"
            prefetch={true}
            className="inline-flex items-center gap-2 px-8 py-3 bg-brand-maroon text-white rounded-xl text-sm font-semibold hover:bg-brand-deepMaroon transition-colors min-h-[44px]"
          >
            <span>Explore Bangles &amp; Jewellery</span>
            <ArrowRightIcon className="w-4 h-4" />
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
          {/* Items List */}
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-xl border border-stone-200 divide-y divide-stone-100 overflow-hidden shadow-sm">
              {items.map((item) => (
                <div key={item.id} className="p-4 sm:p-6 flex flex-col sm:flex-row gap-4 sm:gap-6">
                  <div className="w-24 h-24 rounded-lg bg-stone-100 border border-stone-200 overflow-hidden flex-shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.imageUrl || '/branding/nava-product-placeholder.jpg'}
                      alt={item.name}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = '/branding/nava-product-placeholder.jpg';
                      }}
                    />
                  </div>

                  <div className="flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex justify-between items-start gap-2">
                        <h3 className="font-serif text-base font-medium text-stone-900">
                          <Link href={`/shop?search=${encodeURIComponent(item.name)}`} className="hover:text-brand-maroon">
                            {item.name}
                          </Link>
                        </h3>
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          className="p-1.5 text-stone-400 hover:text-red-700 transition-colors"
                          aria-label="Remove item"
                        >
                          <TrashIcon className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        {item.size && (
                          <span
                            data-testid="cart-item-size-badge"
                            className="px-2 py-0.5 text-xs bg-brand-cream text-stone-800 rounded font-medium"
                          >
                            Size: {item.size}
                          </span>
                        )}
                        <span className="text-xs text-stone-500 font-mono">SKU: {item.sku}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 mt-4 pt-3 border-t border-stone-100">
                      <div className="flex items-center gap-3">
                        <div className="flex items-center border border-stone-300 rounded bg-stone-50">
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, item.quantity - 1)}
                            className="p-2 text-stone-600 hover:text-stone-900"
                            aria-label="Decrease quantity"
                          >
                            <MinusIcon className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-3 text-xs font-semibold text-stone-900">{item.quantity}</span>
                          <button
                            type="button"
                            onClick={() => updateQuantity(item.id, item.quantity + 1)}
                            disabled={item.quantity >= item.maxStock}
                            className="p-2 text-stone-600 hover:text-stone-900 disabled:opacity-30"
                            aria-label="Increase quantity"
                          >
                            <PlusIcon className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          data-testid={`save-for-later-${item.variantId}`}
                          onClick={() => handleSaveForLater(item)}
                          className="text-xs font-medium text-stone-600 hover:text-brand-maroon underline"
                        >
                          Save for later
                        </button>
                      </div>

                      <div className="text-right">
                        <span className="text-base font-semibold text-stone-900">
                          {formatPrice(item.pricePaise * item.quantity)}
                        </span>
                        {item.quantity > 1 && (
                          <span className="block text-xs text-stone-500">
                            {formatPrice(item.pricePaise)} each
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-between items-center text-xs text-stone-600 pt-2">
              <Link
                href="/shop"
                prefetch={true}
                data-testid="cart-continue-shopping-btn"
                className="hover:text-brand-maroon underline font-medium"
              >
                &larr; Continue Shopping
              </Link>
              <button type="button" onClick={clearCart} className="hover:text-red-700 underline">
                Clear Bag
              </button>
            </div>
          </div>

          {/* Sidebar: Order Summary + Pincode Estimate + Trust */}
          <div className="space-y-6">
            <div className="bg-white rounded-xl border border-stone-200 p-6 shadow-sm space-y-4">
              <h2 className="font-serif text-lg font-medium text-stone-900 border-b border-stone-100 pb-3">
                Order Summary
              </h2>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between text-stone-600">
                  <span>Bag Subtotal ({totalItems} piece{totalItems === 1 ? '' : 's'})</span>
                  <span className="font-semibold text-stone-900">{formatPrice(subtotalPaise)}</span>
                </div>
                {(() => {
                  const bulkSavings = items.reduce(
                    (sum, it) => sum + calculateBulkTierForLine(it.pricePaise, it.quantity).savingsPaise,
                    0
                  );
                  if (bulkSavings <= 0) return null;
                  return (
                    <div data-testid="cart-bulk-savings" className="flex justify-between text-emerald-800 font-semibold">
                      <span>Volume Gifting Privilege (10%+ qty tier)</span>
                      <span>&minus; {formatPrice(bulkSavings)}</span>
                    </div>
                  );
                })()}
                <div className="flex justify-between text-stone-600">
                  <span>Estimated Delivery</span>
                  <span className="text-emerald-700 font-medium">
                    {isFreeShippingUnlocked ? 'Free Shipping' : 'Calculated at checkout'}
                  </span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>Estimated Dispatch</span>
                  <span className="text-stone-700">{standardLeadTimeDays} business days</span>
                </div>
              </div>

              {/* Pincode Delivery Check */}
              <div data-testid="cart-pincode-checker" className="pt-2 border-t border-stone-100 space-y-2">
                <label htmlFor="cart-pincode-input" className="text-xs font-medium text-stone-700 block">
                  Check Delivery Estimate by PIN
                </label>
                <div className="flex gap-2">
                  <input
                    id="cart-pincode-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="e.g. 560038"
                    className="flex-1 text-xs border border-stone-300 rounded-lg px-3 py-2 bg-stone-50 font-mono text-stone-900 focus:outline-none focus:border-brand-maroon"
                  />
                  <button
                    type="button"
                    data-testid="cart-pincode-check-btn"
                    onClick={handleCheckPincode}
                    className="px-3.5 py-2 bg-stone-900 text-white rounded-lg text-xs font-semibold hover:bg-stone-800"
                  >
                    Check
                  </button>
                </div>
                {pincodeResult && (
                  <p className="text-xs text-emerald-800 font-medium" data-testid="cart-pincode-result">
                    {pincodeResult}
                  </p>
                )}
              </div>

              <div className="border-t border-stone-100 pt-4 flex justify-between items-baseline">
                <span className="text-sm font-semibold text-stone-900">Total Payable</span>
                <span className="font-serif text-2xl font-bold text-brand-maroon">
                  {formatPrice(
                    Math.max(
                      0,
                      subtotalPaise -
                        items.reduce(
                          (sum, it) => sum + calculateBulkTierForLine(it.pricePaise, it.quantity).savingsPaise,
                          0
                        )
                    )
                  )}
                </span>
              </div>
              <p className="text-[11px] text-stone-600 text-right">
                Ordering 20+ of one size or saree-matching?{' '}
                <Link href="/corporate-gifting#quote" className="text-brand-maroon font-semibold underline">
                  Request Corporate / Event Quote
                </Link>
              </p>

              <div className="space-y-2.5 pt-2">
                <Link
                  href={isValidating ? '#' : '/checkout'}
                  prefetch={true}
                  onClick={() => trackFunnelEvent('start_checkout', { subtotalPaise, totalItems })}
                  className={`w-full flex items-center justify-center gap-2 py-3.5 px-4 bg-brand-maroon text-white rounded-xl text-sm font-semibold hover:bg-brand-deepMaroon transition-all shadow-sm min-h-[48px] ${
                    isValidating ? 'opacity-70 cursor-not-allowed pointer-events-none' : ''
                  }`}
                  aria-disabled={isValidating}
                >
                  <span>{isValidating ? 'Verifying Bag Inventory...' : 'Proceed to Secure Checkout'}</span>
                  <ArrowRightIcon className="w-4 h-4" />
                </Link>

                <a
                  href={buildWhatsAppLink(generateWhatsAppOrder())}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-emerald-700 text-white rounded-xl text-xs font-semibold hover:bg-emerald-800 transition-colors min-h-[44px]"
                >
                  <WhatsAppIcon className="w-4 h-4" />
                  <span>Order on WhatsApp</span>
                </a>
              </div>
            </div>

            <div
              data-testid="cart-trust-strip"
              className="bg-brand-cream/60 rounded-xl border border-brand-sand p-4 space-y-2.5 text-xs text-stone-700"
            >
              <div className="flex items-center gap-2.5">
                <ShieldCheckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
                <span>Made in Bengaluru · 7-day size exchange on unworn pieces.</span>
              </div>
              <div className="flex items-center gap-2.5">
                <TruckIcon className="w-4 h-4 text-brand-maroon flex-shrink-0" />
                <span>Pay with UPI or Cash on Delivery · Keepsake box packing.</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Saved for Later Shelf */}
      {savedItems.length > 0 && (
        <section
          data-testid="saved-for-later-section"
          className="pt-8 border-t border-brand-sand space-y-4"
        >
          <h2 className="font-serif text-xl font-medium text-stone-900">
            Saved for Later ({savedItems.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {savedItems.map((saved) => (
              <div
                key={saved.id}
                className="bg-white rounded-xl border border-stone-200 p-4 flex items-center gap-3 shadow-xs"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={saved.imageUrl || '/branding/nava-product-placeholder.jpg'}
                  alt={saved.name}
                  className="w-16 h-16 rounded-lg object-cover border border-stone-200 flex-shrink-0"
                />
                <div className="flex-1 min-w-0 space-y-1">
                  <p className="font-serif text-sm font-medium text-stone-900 truncate">{saved.name}</p>
                  <p className="text-xs text-stone-600">
                    {saved.size ? `Size ${saved.size} · ` : ''}
                    <strong>{formatPrice(saved.pricePaise)}</strong>
                  </p>
                  <div className="flex items-center gap-3 pt-1">
                    <button
                      type="button"
                      data-testid={`move-to-bag-${saved.variantId}`}
                      onClick={() => handleMoveToBag(saved)}
                      className="text-xs font-semibold text-brand-maroon hover:underline"
                    >
                      Move to Bag
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveSaved(saved.id)}
                      className="text-xs text-stone-500 hover:text-red-700"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
