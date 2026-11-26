# NAVA Creations v2 — Owner Manual Test Plan

This guide walks through a complete end-to-end manual QA pass on a staging/local instance before opening the store to customers.

---

## Pre-Requisites
1. Start the application built for your staging/test environment (`NODE_ENV=production` or local server) and open DevTools (`Ctrl+Shift+I`) on Console + Network to verify zero uncaught JS errors or HTTP 500s.
2. Have a mobile viewport (~`390x844`) and desktop viewport (`1440x900`) open in Chrome DevTools.
3. For targeted automated Playwright test execution (single spec + line number, with isolated `.env.test` DB env loaded automatically):
   ```powershell
   node scripts/run-e2e-suite.js "e2e/v2-security-and-payment-state.spec.ts:415 --workers=1"
   ```

---

## 1. Public Storefront, Discovery & Accessibility (Desktop + 390px Mobile)
1. Visit `/` (`390px` and `1440px`):
   - Verify desktop top nav stays on a single clean row with zero text clipping or wrap overflow.
   - Verify no synthetic test categories (`Conc Cat*`, `Integration Test*`, `Test Category*`) appear.
   - Click a bangle size pill in **"Find your wrist size in 30 seconds"** -> check the Wrist Size Guide modal opens and displays mm inner-diameter measurements.
   - Keyboard tab (`Tab` key) across header nav links, search icon, account icon, and cart trigger -> verify crisp focus outlines and >= 44px touch targets.
2. Visit `/shop`:
   - Apply multiple filters together (e.g., Size `2.4`, Price band, Occasion, Sort by Price Low-to-High) -> verify URL parameters update (`?size=2.4&...`), result count reflects filtered products, and `Clear All` resets cleanly.
3. Visit a Product Detail Page (`/products/ruby-jadau-bridal-chuda`):
   - Click main photo to open the zoom lightbox modal and navigate Next/Previous arrows.
   - Verify product without reviews displays an honest `0` reviews state with a `Write a Review` trigger (no fabricated star counts or fake testimonials).
   - Enter pincode `560001` in the delivery estimator -> verify Bengaluru delivery ETA renders cleanly.
   - On `390px` mobile, scroll down and confirm the sticky bottom `Add to Bag` bar appears cleanly without overlapping WhatsApp/footer links.

## 2. Cart & Single-Page Checkout (`/cart` -> `/checkout`)
1. Add at least 2 products to the bag -> open Cart Drawer and visit `/cart`:
   - Click `Save for later` on one item -> verify it moves to the Saved shelf and `Move to Bag` restores it.
   - Enter pincode in `/cart` delivery estimator -> check shipping threshold bar matches settings.
2. Click `Proceed to Checkout` -> land on `/checkout`:
   - **Mobile (`390px`):** Enter pincode `560001` -> verify city (`Bengaluru`) and state (`Karnataka`) autofill and `"Delivers to 560001"` badge renders; verify payment shows UPI app options cleanly (no QR clutter, no unimplemented Cards/NetBanking radio).
   - **Desktop (`1440px`):** Select UPI payment -> verify QR preview block displays cleanly without mobile intent app deep-link tiles.
   - Leave invalid phone (`123`) and blur -> verify inline validation focuses cleanly; fix to valid 10-digit Indian mobile number -> verify `"Looks valid"` indicator.
   - Select Cash on Delivery on an order `>= Rs. 2,500` -> verify COD verification step / threshold message prompts as configured.

## 3. Pending UPI Payment, 12-Digit UTR Submission & Order Privacy
1. Place a UPI order on `/checkout` -> land on `/orders/NAV-...?token=v2...`:
   - Confirm the 15-minute stock hold countdown ticks down and **does NOT reset to 15:00** after hitting browser `Refresh (F5)`.
   - Confirm Timeline Stage 1 stays amber (`Pending Payment`) — not prematurely marked confirmed.
   - Confirm `Payment details` accordion is collapsed by default and can be expanded.
   - Open the order URL **without** `?token=...` in an Incognito window (not logged in) -> confirm `403` / OTP access gate blocks customer PII (address, phone, items, UTR). Confirm tampering with `?token=...` or using a token from another order also keeps the gate locked.
   - Enter `test123` into the UTR submission field -> verify 12-digit numeric validation rejects it (`422`); submit a valid unused 12-digit UTR (e.g., `419823456789`).
   - Confirm the page transitions to **`under_review`** (`"Payment Submitted — Studio Verification in Progress"`), displays only masked `••••6789` (never full UTR), hides the `Order Receipt` until payment approval, and pauses stock reservation expiry (24-hour studio verification cap).
   - Submit the same 12-digit UTR (`419823456789`) on a second order -> confirm `409 Conflict` duplicate-UTR rejection.
2. Cancel / Refund & Deferred Cashback Expectations:
   - Cancel a paid UPI order -> confirm `paymentState` becomes `refund_pending` and `/orders/[orderNumber]` shows **"Refund Initiated"** (never `"Refund Processed"`).
   - Record settlement reference on `/admin/orders` -> confirm `paymentState` becomes `refunded`, masked `Settlement Ref: ••••XXXX` displays as **"Refund Completed"**, and any earned cashback is reversed in `wallet_ledger`.
   - Confirm cashback & referral bonuses credit **only after** `DELIVERED` + configured `returnWindowDays` (and reverse automatically on return request).

## 4. `/track` Lookup & Account Portal (`/account`)
1. Open `/track` in Incognito:
   - Enter the order number + matching phone -> verify non-PII milestone progress renders without leaking full street address, customer email, or UTR.
2. Sign in at `/login`:
   - Visit `/account`: check Orders tab, Wallet Ledger tab (backed by PostgreSQL `wallet_ledger`), and Profile tab.
   - Verify Referral share links point to configured canonical domain (`NEXT_PUBLIC_SITE_URL`, never `localhost`) and self-referrals sharing phone/email are blocked.
   - Toggle **WhatsApp Order & Care Updates** opt-out off -> save -> reload `/account` -> confirm toggle preference persists.

## 5. Admin Portal Operations (`/admin`)
1. Log in at `/admin/login` with a `SUPER_ADMIN` or `STORE_MANAGER` account:
   - Check `/admin` Executive overview & cron health banner (`AdminCronHealthBanner`).
2. Visit `/admin/payments`:
   - Locate the `under_review` order using search or filter pills (`Late (>15m)`, `>24h Overdue`, `Amount Mismatch`).
   - Click `Approve & Mark Paid`: confirm bank UTR input starts empty and rejects blank submission; enter bank reference -> approve -> verify order status moves to `paid` / `PROCESSING` and receipt (`ORDER RECEIPT`) unlocks on `/orders/[orderNumber]`.
   - Test an `ORDER_OPERATOR` user -> confirm `/admin/payments` and `/admin/inventory` deny approval / stock edits with `403`.
3. Visit `/admin/orders`:
   - Filter by `paymentState`, date range, and search query; click CSV export -> verify clean RFC 4180 CSV downloads.
4. Visit `/admin/inventory`:
   - Adjust variant stock on a SKU -> save -> reload `/admin/inventory` -> confirm database stock persists.
5. Visit `/admin/reviews`:
   - Submit a customer wrist-photo review on a `DELIVERED` order's PDP (`verified purchase`) -> moderate `PUBLISHED` / `HIDDEN` in `/admin/reviews` -> verify PDP rating count and gallery strip update accordingly.
6. Visit `/admin/settings` and `/admin/audit`:
   - Change `Standard Dispatch Lead Time (Days)` and `Analytics Consent Banner`, save, reload to verify persistence, restore original values, then filter `/admin/audit` by `ORDER_PAYMENT` to verify every action was logged cleanly.

---

## 6. V3 B2C Polish (`Shop Ranking`, `Payment Calm Timer`, `Success Ordering`, `Lookbook PDF`)
1. **Honest Ranking & Genuine MRP (`/shop`, `/admin/products/[id]`):**
   - Confirm seeded pieces with `isGenuineMrp = false` show **no** strike-through MRP or `"% Off"` badges.
   - Search `"tamboolam"`, `"chooda"`, and `"resham"` -> verify synonym matches render cleanly.
   - Search a non-existent keyword -> confirm empty state surfaces helpful category pills, WhatsApp inquiry link, and corporate gifting quote CTA.
2. **Payment Screen Declutter & Calm Timer (`/orders/[orderNumber]`):**
   - On an unpaid UPI order: confirm timer starts at 10 minutes, `Copy UPI ID` copies your real `MERCHANT_UPI_VPA`, payment details accordion starts collapsed, `"Already paid?"` stays hidden for the configured 120 seconds, and timeline/referral/WhatsApp notifications/care tips stay hidden until payment verification succeeds.
3. **Success Screen Ordering (`/checkout/success`):**
   - Confirm verified order header + total + `Track Your Order` / `Continue Shopping` appear **above** the Share card, celebration runs once per order, and referral amounts match `/admin/settings`.
4. **Lookbook PDF (`/`, `/collections/bridal-edit-2026`, `/lookbook/bridal-edit-2026`):**
   - Click `"Download 2026 Lookbook (PDF)"` -> confirm `/nava-bridal-edit-2026.pdf` downloads a multi-page PDF without error.

## 7. V3 B2B, Event Gifting & Private Saree Swatch Uploads
1. Visit `/corporate-gifting`:
   - Upload a valid JPEG/PNG/WebP saree reference image (<= 5 MB) -> confirm upload succeeds; attempt uploading a non-image renamed `.jpg` -> confirm `422` rejection.
   - Submit an event/corporate quote request (e.g., `25` sets, optional GSTIN) -> confirm `ENQ-*` reference renders cleanly alongside prefilled WhatsApp concierge link.
2. In `/admin/enquiries`:
   - Open the saree reference preview (`/api/admin/uploads/saree/[id]`) -> confirm image renders only for logged-in admin (unauthenticated access returns `401`).
   - Build and send a formal quote (`>= ₹25,000`) -> copy generated `/quote/<token>` link.
3. Open `/quote/<token>` as customer:
   - Confirm NEFT/RTGS bank transfer option appears above `bankTransferThresholdPaise`, enable `Gift Wrap` + custom note + `Hide Price on Packing Slip`, and accept the quote.
   - Open `/admin/orders/[orderNumber]/packing-slip` -> verify `"Gift Shipment"` formatting hides unit/total prices cleanly.

## 8. V3 Mobile-First, Sharing SEO & Privacy Retention
1. **Mobile (`360x640`, `390x844`, `393x851`):**
   - Confirm zero horizontal scroll (`scrollWidth <= clientWidth`), bottom nav appears on `/` & `/shop` without overlapping WhatsApp CTA, bottom nav hides cleanly on `/products/*`, `/checkout`, `/orders/*`, and `/corporate-gifting`, PDP sticky bottom bar opens the bottom-sheet size picker, and zoom lightbox toggles `2x` cleanly.
2. **Analytics Test Orders & Privacy (`/admin`, `/admin/orders`, `/admin/settings`, `/policies/privacy`):**
   - Mark any smoke order as `Test Order` in `/admin/orders` -> confirm `/admin` excludes it by default (`Test Orders Excluded`) unless `?includeTestOrders=1` is toggled.
   - Update retention days in `/admin/settings` (`retainedOrderDays`, `retainedSessionDays`), test anonymizing a disposable customer account (`POST /api/admin/customers/[id]/anonymize`), and confirm `audit_logs` records `CUSTOMER_DATA_ANONYMIZED` with zero raw PII.

## 9. V4 Studio Admin Access, Content Control, Owner Dashboard & Mobile Admin
1. **Studio Admin Link on Storefront (`/`, `/account`, `/checkout`):**
   - Visit `/` in Incognito (not signed in as admin) -> view page source (`Ctrl+U`) and confirm `"Studio Admin"` does **not** appear in raw HTML or header.
   - Sign in at `/admin/login` (any of the 4 admin roles) -> visit `/` -> confirm `"Studio Admin"` link appears in desktop header, mobile menu drawer (never as a 6th tab on the 5-tab mobile bottom nav), and `/account`; confirm it stays hidden on `/checkout`, `/checkout/success`, `/orders/*`, and `/quote/*`.
   - Click `"Studio Admin"` -> confirm `/admin` opens; click `"Back to store"` to return to `/` and `"End Session"` to sign out cleanly.
2. **Content & Appearance (`/admin/content`):**
   - Edit Announcement Bar text using `{freeShippingThreshold}` or `{leadTimeDays}` and Homepage Hero heading -> verify live Desktop & `360px` Mobile preview updates immediately -> save -> reload `/` and confirm live storefront reflects the change without server restart.
   - Test schedule dates (past/future) and disabling Announcement Bar -> confirm it hides cleanly on `/` with zero layout shift.
   - Test `Reset to default` and one-click `Restore` from `Recent Content Changes`; test an `ORDER_OPERATOR` login -> confirm `/admin/content` is read-only and API `PATCH` returns `403`.
3. **Gifting & Bulk Controls (`/admin/settings`):**
   - In the `"Gifting and Bulk Orders"` card, adjust bulk tier minimums/discounts, gifting minimum order value, or quote validity days -> save -> verify `/corporate-gifting` and PDPs reflect the updated tiers immediately.
4. **Owner Dashboard & Mobile Admin (`/admin`, `/admin/payments` at `390px`):**
   - On `/admin`, verify `Needs Attention Now` counts match live queues, `Quick Actions` route cleanly, `Today's Snapshot (IST)` excludes test orders unless toggled, and `ORDER_OPERATOR` / `CATALOG_EDITOR` see only role-permitted cards.
   - On a `390px` phone viewport, open `/admin` -> verify compact mobile header, slide-out drawer menu, and quick `Payments` button -> open `/admin/payments` -> copy UTR, tap `Approve` -> verify bottom sheet requires bank statement reference before confirming.
