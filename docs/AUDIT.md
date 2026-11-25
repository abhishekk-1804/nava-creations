# NAVA Creations v2 — Phase 10 Security, Accessibility & Dependency Audit

**Branch:** `feat/nava-v2`  
**Audit Target:** Production build (`next start`) against isolated test DB `nava_gateb_test` (`nava_app` restricted role with RLS).

---

## 1. Security Headers & Cookie Hardening (`next.config.mjs` & `middleware.ts`)

Verified live HTTP response headers across storefront, sensitive transactional flows, and admin routes:

| Route | Status | `X-Frame-Options` | `X-Content-Type-Options` | `Referrer-Policy` | `X-Robots-Tag` |
| --- | --- | --- | --- | --- | --- |
| `/` | 200 | `DENY` | `nosniff` | `strict-origin-when-cross-origin` | *(indexable)* |
| `/shop` | 200 | `DENY` | `nosniff` | `strict-origin-when-cross-origin` | *(indexable)* |
| `/products/ruby-jadau-bridal-chuda` | 200 | `DENY` | `nosniff` | `strict-origin-when-cross-origin` | *(indexable)* |
| `/cart` | 200 | `DENY` | `nosniff` | `strict-origin-when-cross-origin` | *(indexable)* |
| `/checkout` | 200 | `DENY` | `nosniff` | `strict-origin-when-cross-origin` | `noindex, nofollow` |
| `/orders/NAV-8821K9M4P7X2` (valid signed token) | 200 | `DENY` | `nosniff` | `no-referrer` | `noindex, nofollow` |
| `/account` | 200 | `DENY` | `nosniff` | `strict-origin-when-cross-origin` | *(runtime)* |
| `/admin/payments` | 200 | `DENY` | `nosniff` | `strict-origin-when-cross-origin` | `noindex, nofollow` |

### Session & Authentication Hardening
- **`nava_admin_session`:** `HttpOnly`, `SameSite=Lax`, `Path=/`, signed HMAC token (`ADMIN_AUTH_SECRET`).
- **Role Segregation:** `ORDER_OPERATOR` may read admin queues (`/admin/orders`, `/admin/payments`, `/admin/inventory`, `/admin/reviews`, `/admin/audit`) but receives `403 Forbidden` on payment approval/rejection, stock updates, and review moderation. `CUSTOMER` sessions are denied admin routes and Server Components.
- **Order Privacy:** `/orders/[orderNumber]` and `/api/orders/[orderNumber]` reject sequential `NAV-YYYY-XXXX` lookups and require owner session, verified admin session, short-lived checkout/OTP cookie, or signed expiring HMAC token (`v2.<exp>.<sig>`). `/track` returns non-PII milestone progress only.
- **No Production Test Bypasses:** Verified via `node scripts/verify-no-test-bypass-in-build.js` after production build (`NODE_ENV=production`).

---

## 2. Accessibility Audit (`axe-core` across 9 Key Routes)

Audited at desktop (`1440x900`, authenticated + cart item seeded, `/login` tested logged out):

| Route | Critical | Serious | Moderate / Minor Remaining |
| --- | --- | --- | --- |
| `/` | `0` | `0` | `heading-order` (`1`, footer `<h4>`) |
| `/shop` | `0` | `0` | `heading-order` (`1`) |
| `/products/ruby-jadau-bridal-chuda` | `0` | `0` | `heading-order` (`1`) |
| `/cart` | `0` | `0` | `heading-order` (`2`) |
| `/checkout` | `0` | `0` | `heading-order` (`1`) |
| `/orders/NAV-8821K9M4P7X2` | `0` | `0` | `0` (clean) |
| `/login` | `0` | `0` | `heading-order` (`1`), `page-has-heading-one` (`1`) |
| `/account` | `0` | `0` | `heading-order` (`1`) |
| `/admin/payments` | `0` | `0` | `0` (clean) |

### Phase 10 Fixes Applied
1. **`header.tsx`:** Removed mismatching `aria-label` from the brand wordmark link so screen readers & voice control read the visible text `"NAVA CREATIONS Bengaluru • Atelier"` verbatim, and moved the cart counter badge `{totalItems}` outside the `<button>` (`aria-hidden="true"` `pointer-events-none`) so `"View shopping cart"` never conflicts with dynamic badge digits.
2. **WCAG AA Color Contrast:** Upgraded `text-stone-400` / low-contrast strikethroughs and muted labels in `product-card.tsx`, `product-detail-view.tsx`, `app/login/page.tsx`, and `admin-payment-queue-client.tsx` to `text-stone-600`, and removed `opacity-70` dimming from future steps in `order-detail-client.tsx`.
3. **Favicon & Icon Asset (`app/icon.svg`, `public/favicon.ico`):** Eliminated `/favicon.ico` `404` console error flagged by Lighthouse Best Practices.

---

## 3. Production Dependency Audit (`pnpm audit --prod`)

- **Total production advisories:** `2` High (both on `xlsx`).
  1. `GHSA-4r6h-8v6p-xvw6`: `xlsx < 0.19.3` Prototype Pollution (patched versions: None on npm registry).
  2. `GHSA-5pgg-2g8v-p4x9`: `xlsx < 0.20.2` Regular Expression Denial of Service (ReDoS) (patched versions: None on npm registry).
- **Risk Assessment:** In `apps/web/lib/export-reports.ts`, `XLSX` is used solely client-side via `XLSX.utils.json_to_sheet` and `XLSX.writeFile` for admin-initiated `.xlsx` report generation (`NAV_Executive_Analytics_*.xlsx` and `NAVA_Orders_UTR_Ledger_*.xlsx`). Untrusted `.xlsx` files are never uploaded or parsed. Admins also have an RFC 4180 CSV export option on `/admin/orders`.
