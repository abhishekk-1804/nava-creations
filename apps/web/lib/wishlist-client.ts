export interface GuestWishlistEntry {
  productId: string;
  variantId?: string | null;
  preferredSize?: string | null;
  addedAt?: string;
}

const GUEST_WISHLIST_KEY = 'nava_guest_wishlist_v1';
export const WISHLIST_UPDATED_EVENT = 'nava:wishlist-updated';

export function readGuestWishlist(): GuestWishlistEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_WISHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x) => x && typeof x.productId === 'string');
  } catch {
    return [];
  }
}

export function writeGuestWishlist(entries: GuestWishlistEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GUEST_WISHLIST_KEY, JSON.stringify(entries));
    window.dispatchEvent(new CustomEvent(WISHLIST_UPDATED_EVENT));
  } catch {
    // Ignore storage quota errors
  }
}

export function toggleGuestWishlistItem(entry: GuestWishlistEntry): {
  saved: boolean;
  entries: GuestWishlistEntry[];
} {
  const existing = readGuestWishlist();
  const idx = existing.findIndex((i) => i.productId === entry.productId);
  let next: GuestWishlistEntry[];
  let saved = false;
  if (idx >= 0) {
    next = existing.filter((i) => i.productId !== entry.productId);
    saved = false;
  } else {
    next = [{ ...entry, addedAt: new Date().toISOString() }, ...existing.slice(0, 29)];
    saved = true;
  }
  writeGuestWishlist(next);
  return { saved, entries: next };
}

export function clearGuestWishlist(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(GUEST_WISHLIST_KEY);
    window.dispatchEvent(new CustomEvent(WISHLIST_UPDATED_EVENT));
  } catch {
    // Ignore storage errors
  }
}

export function notifyWishlistChanged(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(WISHLIST_UPDATED_EVENT));
}
