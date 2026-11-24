'use client';

import React from 'react';
import Link from 'next/link';
import { useCart } from '@/lib/cart-context';
import { CheckIcon, ShoppingBagIcon, CloseIcon, ArrowRightIcon } from './icons';

export function CartNotificationBar() {
  const {
    lastAddedItem,
    totalItems,
    subtotalPaise,
    isNotificationOpen,
    dismissNotification,
    formatPrice,
  } = useCart();

  if (!isNotificationOpen || !lastAddedItem) {
    return null;
  }

  return (
    <aside
      aria-label="Shopping bag notification"
      data-testid="cart-notification-bar"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-40 bg-stone-900 text-white rounded-2xl shadow-2xl border border-amber-500/30 p-4 transition-all duration-300 animate-slideUp"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 flex-1 min-w-0">
          <div className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 mt-0.5">
            <CheckIcon className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                Added to Bag &bull; {totalItems} {totalItems === 1 ? 'item' : 'items'} in Bag
              </span>
            </div>
            <p className="text-sm font-medium text-stone-100 truncate mt-0.5">
              {lastAddedItem.name}
            </p>
            <div className="flex items-center gap-2 text-xs text-stone-400 mt-0.5">
              {lastAddedItem.size && (
                <span className="px-1.5 py-0.2 bg-stone-800 text-stone-300 rounded text-[11px]">
                  Size {lastAddedItem.size}
                </span>
              )}
              <span>&bull;</span>
              <span className="text-stone-300 font-medium">
                Shopping Bag ({totalItems})
              </span>
              <span>&bull;</span>
              <span className="text-brand-gold font-semibold">
                {formatPrice(subtotalPaise)}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={dismissNotification}
          className="p-1 text-stone-400 hover:text-white rounded-lg hover:bg-stone-800 transition-colors"
          aria-label="Dismiss notification"
        >
          <CloseIcon className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-2 mt-3 pt-3 border-t border-stone-800">
        <button
          type="button"
          data-testid="notification-continue-shopping-btn"
          onClick={dismissNotification}
          className="flex-1 py-2 px-3 text-xs font-medium text-stone-300 hover:text-white bg-stone-800 hover:bg-stone-700 rounded-lg transition-colors text-center"
        >
          Continue Shopping
        </button>
        <Link
          href="/cart"
          data-testid="notification-view-cart-btn"
          onClick={dismissNotification}
          className="flex-1 py-2 px-3 text-xs font-semibold text-stone-900 bg-brand-gold hover:bg-amber-400 rounded-lg transition-colors flex items-center justify-center gap-1.5"
        >
          <ShoppingBagIcon className="w-3.5 h-3.5" />
          <span>View Bag &amp; Full Details</span>
          <ArrowRightIcon className="w-3.5 h-3.5" />
        </Link>
      </div>
    </aside>
  );
}
