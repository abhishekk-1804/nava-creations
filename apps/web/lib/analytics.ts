/**
 * Client-side lightweight storefront conversion funnel & referral tracking.
 * Uses navigator.sendBeacon or fetch with keepalive to ensure zero main-thread blocking.
 * Never throws or disrupts user interaction or Playwright test suites.
 */

export type FunnelEventName =
  | 'view_product'
  | 'select_size'
  | 'add_to_bag'
  | 'start_checkout'
  | 'upi_intent_open'
  | 'order_paid'
  | 'referral_share';

export function trackFunnelEvent(
  event: FunnelEventName | string,
  metadata: Record<string, unknown> = {}
): void {
  if (typeof window === 'undefined') return;

  try {
    const payload = JSON.stringify({
      event,
      entityId:
        (metadata.productId as string) ||
        (metadata.orderNumber as string) ||
        (metadata.slug as string) ||
        `session_${Date.now()}`,
      metadata: {
        ...metadata,
        path: window.location.pathname,
        timestamp: new Date().toISOString(),
      },
    });

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      navigator.sendBeacon('/api/analytics/track', blob);
    } else {
      fetch('/api/analytics/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
        keepalive: true,
      }).catch(() => {
        // Silently ignore network or offline drops
      });
    }
  } catch {
    // Silently ignore any tracking failure
  }
}
