# NAVA CREATIONS — Analytics & Event Tracking Plan (`v2`)

## 1. Architecture & Privacy-First Consent Gating

- **Dispatcher (`apps/web/lib/analytics.ts`):** All funnel events dispatch non-blocking via `navigator.sendBeacon` (fallback `fetch(..., { keepalive: true })`) to `/api/analytics/track`, storing structured records in PostgreSQL `AuditLog` (`entity: 'FUNNEL_EVENT' | 'REFERRAL_SHARE'`).
- **Environment-Driven Providers (`apps/web/components/analytics-tracker.tsx`):**
  - **Google Analytics 4:** Loaded via `next/script` (`afterInteractive`) ONLY when `NEXT_PUBLIC_GA4_ID` is configured.
  - **Meta Pixel:** Loaded via `next/script` (`afterInteractive`) ONLY when `NEXT_PUBLIC_META_PIXEL_ID` is configured.
  - **Zero Hard-Coded IDs:** When these environment variables are absent, zero third-party requests are made.
- **Consent Gate (`analyticsConsentRequired`):** Controlled in `/admin/settings` and returned via `/api/settings`. When enabled, `AnalyticsTracker` displays a non-blocking cookie banner (`analytics-consent-banner`) and holds all third-party scripts and analytics beacons until the shopper clicks **Accept Analytics** (`nava_analytics_consent=granted`). Clicking **Essential Only** stores `denied` and suppresses analytics tracking cleanly.

---

## 2. Standard Funnel Event Map

| Storefront Action | Internal Event Key | GA4 Event Name | Meta Pixel Event | Key Properties Logged |
| :--- | :--- | :--- | :--- | :--- |
| Catalogue Browse (`/shop`) | `view_item_list` | `view_item_list` | `ViewItemList` (Custom) | `totalCount`, `shownCount`, `category`, `size`, `sort` |
| Product Detail View (`/products/[slug]`) | `view_product` | `view_item` | `ViewContent` | `productId`, `slug`, `pricePaise` |
| Bangle Size Selection | `select_size` | `select_size` | `select_size` (Custom) | `productId`, `size`, `diameterMm` |
| Sizing Guide Opened | `size_guide_open` | `size_guide_open` | `SizeGuideOpen` (Custom) | `initialSize` |
| Add to Bag CTA | `add_to_bag` | `add_to_cart` | `AddToCart` | `productId`, `variantId`, `quantity`, `pricePaise` |
| Begin Checkout (`/cart` & `/checkout`) | `start_checkout` | `begin_checkout` | `InitiateCheckout` | `subtotalPaise`, `totalItems` |
| Payment Method Submitted (`/checkout`) | `add_payment_info` | `add_payment_info` | `AddPaymentInfo` | `paymentMethod`, `selectedUpiApp`, `totalPayablePaise` |
| Verified Purchase (`/checkout/success`) | `order_paid` | `purchase` | `Purchase` | `orderNumber`, `valueRupees`, `paymentMethod` (deduplicated once per order via `sessionStorage`) |
| Payment Failed or Hold Expired (`/orders/[id]`) | `payment_failed` | `payment_failed` | `PaymentFailed` (Custom) | `orderNumber`, `paymentState` (deduplicated once per order via `sessionStorage`) |
| WhatsApp Assistance Click | `whatsapp_click` | `whatsapp_click` | `WhatsAppClick` (Custom) | `source`, `orderNumber` |
| Referral Link Shared / Copied | `referral_share` | `referral_share` | `referral_share` (Custom) | `orderNumber`, `referralCode`, `action` |

---

## 3. Purchase Attribution Accuracy Rule

- `order_paid` / `purchase` NEVER fires on form submit, UPI deep-link click, or client-entered UTR submission.
- It fires strictly on `/checkout/success` **only after** server confirmation (`paymentState === 'paid'` or verified COD order) and records `nava_order_paid_tracked_<orderNumber>` in `sessionStorage` so page reloads do not double-count revenue.
