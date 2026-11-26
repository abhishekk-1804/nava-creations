/**
 * Client-side storefront conversion funnel, GA4, and Meta Pixel dispatcher.
 * Uses navigator.sendBeacon or fetch with keepalive for zero main-thread blocking.
 * Respects `analyticsConsentRequired` studio setting before emitting analytics.
 */

export type FunnelEventName =
  | 'view_item_list'
  | 'view_product'
  | 'view_item'
  | 'select_size'
  | 'add_to_bag'
  | 'add_to_cart'
  | 'start_checkout'
  | 'begin_checkout'
  | 'add_payment_info'
  | 'upi_intent_open'
  | 'upi_intent_clicked'
  | 'payment_return_verified'
  | 'order_paid'
  | 'purchase'
  | 'payment_failed'
  | 'whatsapp_click'
  | 'size_guide_open'
  | 'referral_share'
  | 'sort_applied'
  | 'search_zero_results'
  | 'gift_options_added'
  | 'quote_requested'
  | 'saree_photo_uploaded'
  | 'lookbook_downloaded';

export const ANALYTICS_CONSENT_STORAGE_KEY = 'nava_analytics_consent';

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
    __NAVA_ANALYTICS_CONSENT_REQUIRED__?: boolean;
    __NAVA_ANALYTICS_QUEUE__?: Array<{ event: string; metadata: Record<string, unknown> }>;
  }
}

export function setConsentRequirementFlag(required: boolean): void {
  if (typeof window === 'undefined') return;
  window.__NAVA_ANALYTICS_CONSENT_REQUIRED__ = Boolean(required);

  const saved = getAnalyticsConsentStatus();
  const pending = window.__NAVA_ANALYTICS_QUEUE__ || [];
  if (saved === 'denied') {
    window.__NAVA_ANALYTICS_QUEUE__ = [];
    return;
  }
  if (hasAnalyticsConsent()) {
    window.__NAVA_ANALYTICS_QUEUE__ = [];
    for (const item of pending) {
      dispatchFunnelEvent(item.event, item.metadata);
    }
  }
}

export function getAnalyticsConsentStatus(): 'granted' | 'denied' | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(ANALYTICS_CONSENT_STORAGE_KEY);
    if (val === 'granted' || val === 'denied') return val;
  } catch {
    // Ignore storage read failures
  }
  return null;
}

export function setAnalyticsConsentStatus(status: 'granted' | 'denied'): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ANALYTICS_CONSENT_STORAGE_KEY, status);
    document.cookie = `${ANALYTICS_CONSENT_STORAGE_KEY}=${status}; path=/; max-age=15552000; SameSite=Lax`;
    window.dispatchEvent(new CustomEvent('nava:consent-updated', { detail: { status } }));
    if (status === 'granted') {
      const pending = window.__NAVA_ANALYTICS_QUEUE__ || [];
      window.__NAVA_ANALYTICS_QUEUE__ = [];
      for (const item of pending) {
        dispatchFunnelEvent(item.event, item.metadata);
      }
    } else {
      window.__NAVA_ANALYTICS_QUEUE__ = [];
    }
  } catch {
    // Ignore storage write failures
  }
}

export function hasAnalyticsConsent(): boolean {
  if (typeof window === 'undefined') return false;
  const saved = getAnalyticsConsentStatus();
  if (saved === 'denied') return false;
  if (window.__NAVA_ANALYTICS_CONSENT_REQUIRED__ === undefined) {
    return saved === 'granted';
  }
  if (window.__NAVA_ANALYTICS_CONSENT_REQUIRED__ === true) {
    return saved === 'granted';
  }
  return true;
}

function mapGa4EventName(event: string): string {
  switch (event) {
    case 'view_product':
      return 'view_item';
    case 'add_to_bag':
      return 'add_to_cart';
    case 'start_checkout':
      return 'begin_checkout';
    case 'order_paid':
      return 'purchase';
    default:
      return event;
  }
}

function mapMetaEvent(event: string): { method: 'track' | 'trackCustom'; name: string } {
  switch (event) {
    case 'view_product':
    case 'view_item':
      return { method: 'track', name: 'ViewContent' };
    case 'add_to_bag':
    case 'add_to_cart':
      return { method: 'track', name: 'AddToCart' };
    case 'start_checkout':
    case 'begin_checkout':
      return { method: 'track', name: 'InitiateCheckout' };
    case 'add_payment_info':
      return { method: 'track', name: 'AddPaymentInfo' };
    case 'order_paid':
    case 'purchase':
      return { method: 'track', name: 'Purchase' };
    default:
      return { method: 'trackCustom', name: event };
  }
}

function dispatchFunnelEvent(
  event: FunnelEventName | string,
  metadata: Record<string, unknown> = {}
): void {
  if (typeof window === 'undefined') return;
  try {
    const ga4Event = mapGa4EventName(event);
    const enrichedMetadata = {
      ...metadata,
      ga4Event,
      path: window.location.pathname,
      timestamp: new Date().toISOString(),
    };

    const payload = JSON.stringify({
      event,
      entityId:
        (metadata.productId as string) ||
        (metadata.orderNumber as string) ||
        (metadata.slug as string) ||
        `session_${Date.now()}`,
      metadata: enrichedMetadata,
    });

    if (typeof window.gtag === 'function') {
      window.gtag('event', ga4Event, metadata);
    }

    if (typeof window.fbq === 'function') {
      const meta = mapMetaEvent(event);
      window.fbq(meta.method, meta.name, metadata);
    }

    fetch('/api/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {
      // Silently ignore network or offline drops
    });
  } catch {
    // Silently ignore any tracking failure
  }
}

export function trackFunnelEvent(
  event: FunnelEventName | string,
  metadata: Record<string, unknown> = {}
): void {
  if (typeof window === 'undefined') return;
  const saved = getAnalyticsConsentStatus();
  if (saved === 'denied') return;

  // Queue initial page events while waiting on settings or user consent decision
  if (
    saved !== 'granted' &&
    (window.__NAVA_ANALYTICS_CONSENT_REQUIRED__ === undefined ||
      window.__NAVA_ANALYTICS_CONSENT_REQUIRED__ === true)
  ) {
    window.__NAVA_ANALYTICS_QUEUE__ = (window.__NAVA_ANALYTICS_QUEUE__ || []).slice(-19);
    window.__NAVA_ANALYTICS_QUEUE__.push({ event, metadata });
    return;
  }

  if (!hasAnalyticsConsent()) return;
  dispatchFunnelEvent(event, metadata);
}
