# NAVA CREATIONS V5 — Master Execution Plan

Generated: 2026-12-01 (Stage 0 Codebase Audit, prior to any edits)  
Repository: `D:\NAVA`  
Branch: `feat/nava-v2` (HEAD `f84a006` at Stage 0 start)  
Target DB: `nava_gateb_test` on `127.0.0.1` (`postgresql://nava_app@...` / `DIRECT_URL=postgresql://nava_migrator@...`)  
Backups Directory: `D:\nava-db-backup` (verified present)

---

## 1. Environment & Toolchain Inventory

| Component | Observed Version / State | Source |
|---|---|---|
| Node.js | `v26.13.0` | `node -v` |
| pnpm | `12.18.0` | `pnpm -v` |
| Next.js | `15.5.29` (spec `^15.1.0`) | `apps/web/package.json`, `npx next --version` |
| TypeScript | `5.9.3` (spec `^5.7.2`) | `npx tsc -v` |
| Playwright | `1.65.0` (spec `^1.49.1`) | `npx playwright --version` |
| Prisma / DB | PostgreSQL 16 (`@prisma/engines@6.19.3`, 21 existing migrations in `packages/db/prisma/migrations`) | `schema.prisma`, `scripts/build-with-test-db.js` |
| Monorepo packages | `apps/web`, `packages/db`, `packages/domain`, `packages/shared`, `packages/config` | `pnpm-workspace.yaml` |
| Local Marketing Skills | 53 skills in `.agents/skills/` + full `marketingskills` repo in `.agent/skills/marketingskills/` | Stage 0 directory listing |

---

## 2. Existing Architecture & Route Inventory

### Admin Routes (`apps/web/app/admin/`)
Existing routes (using actual route names in repo):
- `/admin` (Studio Overview Command Center + Executive Analytics)
- `/admin/login` (Password + TOTP 2FA login)
- `/admin/orders`, `/admin/orders/[id]`, `/admin/orders/[id]/packing-slip`, `/admin/orders/bulk-labels`, `/admin/orders/bulk-packing-slips`
- `/admin/payments` (Manual UTR / Payment Review Queue + Bank Statement CSV Matcher)
- `/admin/enquiries` (Bridal & Corporate Enquiries CRM + Quotes)
- `/admin/customers` (Customer directory, anonymized status, test toggle)
- `/admin/products`, `/admin/products/new`, `/admin/products/[id]`
- `/admin/categories`, `/admin/collections`, `/admin/inventory`
- `/admin/promotions`, `/admin/reviews`, `/admin/content`
- `/admin/settings`, `/admin/staff`, `/admin/security`, `/admin/audit`, `/admin/system`, `/admin/readiness` (existing Go-Live Readiness route), `/admin/danger-zone`

### Storefront Routes (`apps/web/app/`)
- `/`, `/shop`, `/products/[slug]`, `/products/preview/[slug]`, `/collections/[slug]`, `/categories/[slug]`
- `/cart`, `/checkout`, `/checkout/success`, `/orders/[orderNumber]`, `/track`, `/quote/[token]`
- `/lookbook/bridal-edit-2026`, `/corporate-gifting`, `/about`, `/contact`
- `/login`, `/register`, `/account`, `/auth/callback`
- `/policies/{privacy,returns,shipping,terms}`

### Discovered Environment Variable Names (from source code)
- **Database**: `DATABASE_URL`, `DIRECT_URL`, `NAVA_GATE_B_TEST_DB`, `EXPECTED_TEST_DB_HOST`, `EXPECTED_TEST_DB_NAME`
- **Auth / Crypto**: `ADMIN_AUTH_SECRET`, `SESSION_SIGNING_SECRET`, `CUSTOMER_AUTH_SECRET`, `ADMIN_BOOTSTRAP_TOKEN`, `ADMIN_TOTP_ENCRYPTION_KEY`, `CRON_SECRET`, `UPI_WEBHOOK_SECRET`, `SESSION_COOKIE_NAME`, `CUSTOMER_COOKIE_NAME`, `APP_ENV`
- **Media / R2 / S3**: `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `MEDIA_PUBLIC_BASE_URL`, `S3_REGION` (default `auto`), `ALLOW_TEST_MOCK_STORAGE`, `NAVA_PRIVATE_UPLOAD_DIR`
- **Payments / Bank / Shipping**: `MERCHANT_UPI_VPA`, `MERCHANT_DISPLAY_NAME`, `MERCHANT_QR_IMAGE_URL`, `MERCHANT_ONBOARDING_APPROVED`, `COD_ENABLED`, `COD_MAX_PAISE`, `COD_POLICY_APPROVED`, `COD_COURIER_CHARGE_PAISE`, `STUDIO_BANK_ACCOUNT_NUMBER`, `STUDIO_BANK_IFSC`, `STUDIO_BANK_NAME`, `CHECKOUT_RESERVATION_TTL_MINUTES`, `PAYMENT_VERIFICATION_WINDOW_HOURS`
- **Comms / Infra**: `RESEND_API_KEY`, `EMAIL_FROM`, `SMTP_HOST/PORT/SECURE/USER/PASS/FROM`, `WHATSAPP_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_CLOUD_TOKEN`, `FAST2SMS_API_KEY`, `FAST2SMS_ROUTE`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `TRUST_PROXY`, `PROXY_PROVIDER`

---

## 3. Codebase Audit Findings (Verified Working vs Actual Defects / Gaps)

### Already Working & Verified Foundations
1. **Auth, RBAC, 2FA & Session Security**:
   - `apps/web/lib/auth.ts`, `apps/web/lib/totp-service.ts`, `apps/web/app/api/admin/2fa/route.ts`, `apps/web/app/api/admin/staff/route.ts`, `apps/web/app/admin/security/page.tsx`, `apps/web/app/admin/danger-zone/page.tsx`
   - 6 roles defined in Prisma (`SUPER_ADMIN`, `STORE_MANAGER`, `ORDER_OPERATOR`, `CATALOG_EDITOR`, `SUPPORT_AGENT`, `CUSTOMER`).
   - AES-256-GCM encrypted TOTP (`otpauth` + `qrcode`), hashed recovery codes, 5-min password reauth, session revocation, new-device alerts.
   - `/api/admin/session-status` and `/api/auth/verify-registration` hardened with isolated 3-part test gate (`isIsolatedTestGate()`).
2. **Catalog Guard Middleware & ISR (`items 1–10`)**:
   - `apps/web/middleware.ts` + `apps/web/lib/catalog-guard-cache.ts` provides bounded TTL cache (45s positive / 15s negative), `0` DB queries on warm hit, `503 + Retry-After + no-store` on DB failure, safe malformed `%` handling -> `404`, `308` redirect preserving Host via `buildRequestRedirectUrl`, per-IP miss rate limit, expiring HMAC `?testToken` preview.
3. **Sovereign UPI & Manual Reconciliation Core**:
   - Integer paise calculations (`@nava/domain`), manual UTR claims (`claimedUtr` vs `verifiedTransactionId`), duplicate claim detection, bank statement CSV matcher, COD eligibility engine (`cod-eligibility.ts`), atomic reservation expiry sweep.

### Actual Defects & Missing Requirements Identified in Stage 0 Audit

1. **Stage 1 (Core Stability, Caching & Security)**:
   - Verify preview URL behavior in middleware/page routes: confirm published product accessed via `/products/preview/[slug]` or invalid token cannot bypass visibility rules, add rate limiting on preview resolution if missing, and benchmark latency/p95 across 200 requests + 3x Lighthouse mobile runs.
   - Check `/api/admin/session-status` against prompt rule: confirm strict alignment with isolated test gate and zero secret/PII leakage.

2. **Stage 2 (Part 3 — Photo Upload, Local Dev Storage & Bridal Lookbook PDF — CRITICAL BLOCKER)**:
   - **Root cause of upload / system health symptoms**:
     - `apps/web/lib/image-storage.ts` only has `S3ImageStorageAdapter` and `TestMockImageStorageAdapter` (an in-memory `Map` returning fake `https://media.test-gate.navacreations.local/...` URLs that do not actually resolve over HTTP in a real browser, and is DISABLED whenever `NODE_ENV === 'development'` or `ALLOW_TEST_MOCK_STORAGE !== 'true'`).
     - `scripts/start-test-server.js` does NOT configure local storage or `APP_ENV=test`, and local dev (`pnpm dev`) fails with `StorageNotConfiguredError` (503) or network errors on larger payloads if unconfigured.
     - Additionally, `S3ImageStorageAdapter` uses default AWS SDK error messages rather than mapped user-friendly categories (`Credentials rejected`, `Bucket not found`, `Storage network failure`, `Upload timeout`, etc.), and client components (`product-form.tsx`, `admin-collections-client.tsx`, `admin-categories-client.tsx`) catch network errors generically (`"Upload failed. Please try again."` / `"Failed to fetch"`).
     - Missing **gitignored `.local-media/` filesystem storage adapter** for non-production (`NODE_ENV !== 'production'` or isolated test gate without R2) with dedicated validated route `/api/media/[...key]` (strict path-traversal prevention, safe mime/cache headers, works under `next start` without touching `public/`).
     - Missing `next.config.mjs` upload body handling check / large JPEG tests (3 MB, 7 MB, 4 MB real browser JPEG).
     - Missing **`SUPER_ADMIN`-only audited "Test Storage Connection"** action (write temp object -> read back -> verify -> delete -> verify deleted -> UI status).
     - **Bridal Lookbook PDF** (`/admin/content`): `admin-content-client.tsx` currently only displays a **read-only** card saying lookbook is served from `public/nava-bridal-edit-2026.pdf`; `isLookbookPdfAvailable()` only checks `public/`. Cannot upload, replace, preview metadata, view upload history, or restore previous versions, nor does it validate `%PDF-` signature up to 15 MB or store via storage layer!

3. **Stage 3 (Part 4 — Business Logic & Production Safety Fixes)**:
   - **Conversion funnel `-0%` bug**: `apps/web/components/admin/executive-analytics.tsx:1105` renders `-{step.dropOffPercent}% drop-off`, producing `-0% drop-off` when `dropOffPercent === 0`! Need shared percentage formatting helper (`apps/web/lib/format-utils.ts` or `@nava/domain`), proper handling of negative zero, empty datasets (`Not enough data`), zero denominators, and invalid inputs.
   - **Coupon date handling**: `admin-promotions-client.tsx:51-57` uses browser local time (`getHours()`) and passes `new Date(validFrom).toISOString()` instead of explicit `Asia/Kolkata` conversion; also validate `validFrom`/`validUntil` rules (blank start = immediate, blank end = No expiry, never invent 24h expiry, scheduled/expired display in `Asia/Kolkata`).
   - **Test products & orders (`isTest` flag)**: `Product` model in `schema.prisma` does NOT yet have `isTest Boolean @default(false)` (only `User`, `Order.isTestOrder`, `Enquiry`, `Coupon`, `AdminNotification` have `isTest`!). `CatalogService` still relies on slug/prefix or partial filtering; `/admin/products` needs default-OFF `"Show test data"` toggle, `"More actions"` -> Mark as test / Unmark (role + reason + typed confirm + audit), and server-authoritative flagging on test-product order routes.
   - **Bank transfer readiness**: `SettingsService.BASELINE_SETTINGS` defaults `bankTransferEnabled: true` even when `bankTransferBankName`, `bankTransferAccountNumber`, `bankTransferIfsc` are empty strings! Must require valid complete bank details before server-side enablement, show warnings in `/admin/settings` and `/admin/readiness`, and hide/disable unavailable payment methods at checkout.
   - **Placeholder contact values**: `SettingsService.updateSettings` only checks placeholder VPA; `ownerAlertEmail`, `whatsappDisplay`, `ownerAlertWhatsapp`, support email lack production rejection for `example.com`, `example.org`, `localhost`, and obvious test values (while carefully NOT blocking genuine words containing `"test"` like `latest@` or `contest@`).
   - **Audit logging (Collection reorder sessions & sensitive actions)**: `admin-collections-client.tsx` currently calls `PATCH /api/admin/catalog/collections/[id]` per swap (`COLLECTION_UPDATED`), with no `reorderSessionId` or consolidated previous/final order audit event! Also verify COGS, coupons, campaigns, bank settings, role changes, media restoration audit coverage.
   - **Go-Live readiness (`/admin/readiness`)**: Add real checks for bank configuration, owner contact values, backup readiness, production environment config, and ensure no artificial 100% readiness score.

4. **Stage 4 (Part 5 — Owner Daily UX, Inventory, COGS, CRM & Search)**:
   - **WhatsApp Concierge on `/admin/orders` and `/admin/enquiries`**: Missing one-click WhatsApp action button beside permitted customer phone numbers on orders/enquiries, role gating for phone visibility, editable message templates in `/admin/settings` (using only first name, ref, safe text — zero amounts/addresses/payment info), `target="_blank" rel="noopener noreferrer"`.
   - **Cost Price Management**: Make `Cost missing` warnings clickable links to `/admin/products?missingCost=true` in `ExecutiveAnalytics`, implement `missingCost=true` filter in `/admin/products`, and build a dedicated **Cost Prices quick-entry experience** (product + variant/size, unit cost INR, current stored cost, validation, Save All, audit history).
   - **Product Create/Edit UX (`product-form.tsx`)**: Sticky bottom action bar currently has Cancel + single Submit button — upgrade to distinct **Save Draft**, **Update**, and **Publish** (when permitted) without overlapping form inputs/keyboard; add **Copy Link** beside slug + **Copy Preview Link** (using expiring signed `?testToken` for drafts with private-link warning and copy confirmation).
   - **Inline Inventory Management (`/admin/inventory`)**: Needs responsive adjustment popover (`-1`, `+1`, exact target quantity, mandatory reason), optimistic `version` column on `InventoryItem`, Prisma transaction with row-level lock (`SELECT ... FOR UPDATE`), `409 Conflict` returning current stock on concurrent update, strict check preventing `availableQty` reduction below `reservedQty`, and audit before/after/reason.
   - **Global Search (`admin-shell.tsx`)**: Currently a plain `<form><input>` that redirects on submit only. Upgrade to ARIA combobox with `/` (ignored inside inputs/textareas/selects) & `Ctrl+K` shortcuts, 250ms debounce, min 2 chars, up to 5 results per entity group (`Orders`, `Enquiries`, `Customers`, `Products`), server-side role filtering, phone normalization, rate limiting, full-width mobile sheet, keyboard nav, zero PII in analytics.

5. **Stage 5 (Part 6 — Versioned Payment & UPI Management Centre)**:
   - Currently `StoreSetting` / `StoreSettings` stores mutable flat fields with no version table (`PaymentConfigVersion`), no UPI verification lifecycle enum (`DRAFT`, `PENDING_VERIFICATION`, `VERIFIED`, `ACTIVE`, `SUSPENDED`, `RETIRED`), no order-level payment instruction snapshot (`OrderPaymentSnapshot` / columns on `Order`/`Payment`), no `Reissue Payment Instructions` audited action, and no full Payment Methods Manager (min/max order, eligible/blocked pincodes, surcharge, display order, maintenance state, COD product/category/pincode/OTP enforcement on `/api/orders` & `/admin/settings`).
   - Also allow configuring multiple payment methods (`UPI_MERCHANT_QR`, `NET_BANKING_DIRECT`, `COD`) with 2FA step-up + password re-auth + change reason + confirmation for UPI changes, preserving active VPA until new VPA is verified and explicitly activated, and QR verification matching active VPA/merchant name/instructions.

6. **Stage 6 (Part 7 — Marketing Skills & Business Research)**:
   - Review local skills in `.agent/skills/marketingskills` & `.agents/skills/`, record exact local paths / upstream metadata (`https://github.com/coreyhaines31/marketingskills`), study `https://github.com/offerkit/offerkit` patterns (validation, atomic redemption, limits, segmentation, referrals, audit, idempotency, failure diagnostics).
   - Populate real grounded `.agents/product-marketing.md` and `docs/NAVA_MARKETING_STRATEGY.md` (90-day practical studio growth plan using real catalogue & DB data, separating evidence from hypotheses).

7. **Stage 7 & 8 (Parts 8, 9, 10, 11 — Campaign Hub, Flexible Coupon Engine, Margin Guardrails, Simulator, Segments, Referrals & Analytics)**:
   - **Campaigns**: Add `Campaign` model (Draft, Scheduled, Active, Paused, Expired, Archived; objective, audience, products/collections, coupon link, budget, copy for Instagram/WhatsApp/Email, calendar view, occasion tags) in `/admin/promotions` + extended `/admin/content` (banners desktop/mobile, highlights, promo labels, announcement bars, landing copy, SEO metadata, alt text, schedule, preview/restore).
   - **Promotions Engine (`@nava/domain` + `PromotionService` + `Coupon` schema)**: Extend beyond basic flat/% to max cap, free shipping, product/collection/exclusion targeting, first-order/returning/segment rules, payment-method/prepaid incentive/COD exclusion, per-customer & total limits, automatic promos, priority & stacking (`EXCLUSIVE` default), pincode conditions, minor-unit paise math, atomic transaction redemption ledger (`CouponRedemption`), deterministic refund/cancellation handling, historical `Order` promotion snapshot.
   - **Margin Guardrails & Coupon Simulator**: Real COGS-backed CM1 calculation on promotion activation, configurable thresholds (`ordinaryMaxDiscount`, `exceptionalMaxDiscount`, `minContributionMargin`, `campaignSpendCap`), `SUPER_ADMIN` re-auth + reason override with audit log, interactive admin simulator (never consumes coupon).
   - **Customer Segments, Enquiries, Referrals & BI Analytics**: Live authorized segment counts (new, returning, high-value, bridal enquiry, collection buyers, repeat-eligible, unresolved enquiry), referral audit/reversal integrity, UTM first/last-touch attribution separate from reconciled revenue, privacy-safe funnel/event tracking, audited manual ad-spend entry.

8. **Stages 9 & 10 (Parts 12–21 — Checkout Integration, Storefront Review, Security Audit, UI/UX 1440/1280/390 Screenshots, Full Test Matrix, 3x Suite Certification, Docs & `v5.0.0-rc1`)**:
   - End-to-end checkout enforcement, 28 new dedicated E2E tests, 3x consecutive Playwright Chromium passes (`seeded`, `no-seed`, `no-seed`), full screenshot capture under `docs/screenshots/v5-final/`, `APPLY_TO_REAL_DB.md` tested against restored DB copy, staging rehearsal doc, final report, tag `v5.0.0-rc1`.

---

## 4. Planned Database Migrations & Rollback Strategy

All migrations will follow the mandatory **Database Backup Rule** (`D:\nava-db-backup\`, backup -> verify -> apply -> rollback test -> restore -> repeat verify on `nava_gateb_test`, NEVER production):
1. `2026120101_v5_media_pdf_and_test_flags`:
   - `LookbookAsset` / `LookbookVersion` (or `MediaAsset` version history for Bridal Lookbook PDF)
   - `Product.isTest` (`Boolean @default(false)` + index)
   - `InventoryItem.version` (`Int @default(1)`)
   - Explicit reorder session / audit enhancements (using existing `AuditLog`)
2. `2026120102_v5_versioned_payments_and_bank`:
   - `PaymentConfigVersion` (versioned immutable payment/UPI/bank/COD configuration records)
   - `UpiVerificationStatus` enum (`DRAFT`, `PENDING_VERIFICATION`, `VERIFIED`, `ACTIVE`, `SUSPENDED`, `RETIRED`)
   - `Order` & `Payment` payment snapshot fields (`paymentConfigVersionId`, `issuedPaymentInstructions`, `issuedUpiVpa`, `issuedMerchantName`, etc.)
3. `2026120103_v5_campaigns_flexible_promotions_attribution`:
   - `Campaign` model + `CampaignStatus` enum
   - Extended `Coupon` fields (targeting, payment method filter, per-customer limit, priority, stacking mode, automatic flag, budget, margin override ref, `isFreeShipping`, etc.) + `CouponRedemption` ledger table
   - `Order` promotion snapshot fields (`promotionSnapshot`, `couponCode`, etc.)
   - `AnalyticsAttribution` / privacy-safe `FunnelEvent` or UTM attribution columns on `Order`
   - Mandatory RLS `nava_app_all` / appropriate role policies on every new table!

---

## 5. Implementation Order (Staged Gates)

- **STAGE 0**: Baseline audit & full existing verification run (`tsc`, `lint`, `build`, `domain` tests, `verify-no-test-bypass-in-build`, `verify-gateb-roles-and-rls`, `pnpm audit --prod`, Playwright full Chromium baseline, latency & 3x Lighthouse mobile baseline).
- **STAGE 1**: Core stability, caching & security (verify/complete any subtle gaps in catalog guard, preview links, rate limiting, `/api/admin/session-status`, performance benchmarks).
- **STAGE 2**: Image storage (`.local-media/` dev/test adapter, R2 diagnostics & mapped error UX, `SUPER_ADMIN` Test Storage Connection, Bridal Lookbook PDF upload/versioning/restore, 4MB+ JPEG & PDF Playwright tests).
- **STAGE 3**: Business logic & Go-Live safeguards (funnel %-helper & `-0%` fix, IST coupon scheduling, `Product.isTest` & order test flagging, bank transfer readiness, placeholder contact validation, reorder session audit, Go-Live readiness checks).
- **STAGE 4**: Owner daily UX (WhatsApp concierge buttons & editable templates, clickable COGS link + Cost Prices quick-entry page, sticky ProductForm Save Draft/Update/Publish + Copy Link/Preview Link, transactional Inventory popover with optimistic locking + 409 conflict, ARIA combobox Global Search).
- **STAGE 5**: Versioned Payment & UPI Management Centre (Payment Methods Manager, UPI lifecycle Draft->Retired + 2FA/reauth/QR match, `PaymentConfigVersion` immutable snapshots on orders, Reissue Payment Instructions, Bank Transfer & COD full API enforcement).
- **STAGE 6**: Marketing skills inspection, OfferKit study, `.agents/product-marketing.md` & `docs/NAVA_MARKETING_STRATEGY.md`.
- **STAGE 7**: Campaign Management Hub, Extended Content Studio, Flexible Promotion Engine (all 18 promo types, integer paise, atomic ledger, order snapshots, margin guardrails + owner override, interactive simulator, customer checkout explanations).
- **STAGE 8**: Customer segments (live rules + verified counts), Enquiries polish, Referrals ledger & reversal hardening, BI Analytics & UTM first/last-touch attribution (privacy-safe).
- **STAGE 9**: Storefront full buying-experience review & integration polish (checkout payment/coupon/COD alignment, mobile browsing, accessibility, zero fake urgency).
- **STAGE 10**: Full 28+ dedicated E2E tests, 3x consecutive Playwright runs (seeded + 2x no-seed), 1440/1280/390 screenshots under `docs/screenshots/v5-final/`, `APPLY_TO_REAL_DB.md` restored-copy migration test, security & RLS verification, documentation overhaul, staging rehearsal guide, `v5.0.0-rc1` tag.
