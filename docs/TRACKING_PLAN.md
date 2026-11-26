# NAVA Creations v3 — Analytics Tracking & Privacy Plan

All storefront conversion events run through `trackFunnelEvent()` in `apps/web/lib/analytics.ts` and persist via `/api/analytics/track` (`AuditLog` `FUNNEL_EVENT` / `REFERRAL_SHARE`).

## Consent Gate & PII Rules
- Events respect the studio `analyticsConsentRequired` toggle (`setConsentRequirementFlag`) and local storage/cookie key `nava_analytics_consent` (`granted` / `denied`). Denied events drop immediately without dispatching.
- Both `analytics.ts` and `/api/analytics/track` strip sensitive PII keys (`phone`, `email`, `utr`, `claimedUtr`, `address`, `shippingAddress`, `billingAddress`, `password`, `token`, `secret`, `customerName`) and redact raw 10+ digit numbers or email patterns before writing to `audit_logs`.

## Core & V3 Funnel Events

| Event Name | GA4 / Meta Mapping | Trigger Location | Safe Metadata Fields |
| --- | --- | --- | --- |
| `view_item_list` | `view_item_list` | `/shop` filter bar render | `totalCount`, `shownCount`, `category`, `size`, `sort` |
| `sort_applied` | Custom | `#shop-sort-select` change | `sort` |
| `search_zero_results` | Custom | `/shop` search with `totalCount === 0` | `queryLength`, `hasDigits` (no raw PII query stored) |
| `view_product` | `view_item` / `ViewContent` | PDP initial load | `productId`, `slug`, `pricePaise` |
| `select_size` | Custom | PDP size chip / bottom sheet | `productId`, `size`, `variantId` |
| `add_to_bag` | `add_to_cart` / `AddToCart` | PDP / quick add | `productId`, `variantId`, `quantity`, `pricePaise` |
| `start_checkout` | `begin_checkout` / `InitiateCheckout` | `/checkout` mount | `itemCount`, `subtotalPaise` |
| `gift_options_added` | Custom | `/checkout` submit when gift options set | `giftWrap`, `hidePriceOnPackingSlip`, `hasGiftMessage` |
| `add_payment_info` | `AddPaymentInfo` | `/checkout` order submit | `paymentMethod`, `selectedUpiApp`, `totalPayablePaise`, `itemCount` |
| `upi_intent_clicked` | Custom | Pending order UPI app deep links | `app`, `orderNumber` |
| `payment_return_verified` | Custom | Visibility/focus return poll sees paid | `orderNumber`, `method` |
| `order_paid` | `purchase` / `Purchase` | `/checkout/success` once confirmed (`paymentState === 'paid'` or verified COD; guarded by `nava_order_paid_tracked_<orderNumber>`) | `orderNumber`, `totalPaise`, `paymentMethod` |
| `quote_requested` | Custom | `/corporate-gifting` quote submission | `category`, `quantityEstimate`, `hasSareePhoto` |
| `saree_photo_uploaded` | Custom | `/corporate-gifting` saree swatch upload | `mimeType`, `sizeBytes` |
| `lookbook_downloaded` | Custom | Bridal Edit banner PDF download | `source` |
| `referral_share` | Custom (`REFERRAL_SHARE`) | Order success copy/WhatsApp share | `orderNumber`, `referralCode`, `action` |

## Executive Analytics Test Order Isolation
- `orders.is_test_order` (`Order.isTestOrder`, default `false`) lets studio staff mark smoke/test orders directly in `/admin/orders` (`PATCH /api/admin/orders/[id]`).
- `AnalyticsService.getExecutiveAnalytics({ includeTestOrders })` excludes `isTestOrder = true` from revenue, order totals, payment split, and stockout analytics by default unless `/admin?includeTestOrders=1` is toggled.
