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


---

# V5 Phase 0–5 Master Execution Plan (2026-12-13 Audit)

> **Documentation Preservation Note**: Lines 1–154 above record the prior Stage 0–10 audit and implementation baseline (`commit 1d3d45f`, tag `v5.0.0-rc1`). Nothing above has been truncated or overwritten. This section documents the **2026-12-13 Phase 0 Audit** and the execution roadmap for **Phases 0–5**.  
> **Session 1 Execution Boundary**: Only **Phase 0 + Phase 1** are executed in the first session (`STOP` after Phase 1 acceptance and commit on `feat/nava-v2`).

## P0.1 Verified Git, Environment & Baseline Results (2026-12-13)
- **Git root**: `D:\NAVA`
- **Active branch**: `feat/nava-v2` (HEAD `1d3d45f`, clean working tree at audit start)
- **Preserved tags**: `v5.0.0-rc1` plus all `pre-phase-*`, `pre-v3-*`, `pre-v4-*`, `pre-v5-*`, `rc1..rc3`
- **Database target**: PostgreSQL 16 `nava_gateb_test` on `127.0.0.1:5432` (27 applied migrations via `node scripts/list-applied-migrations.js`; backup scripts `scripts/backup-database.js` & `scripts/restore-database.js` present; `pg_dump` / `psql` at `C:\Program Files\PostgreSQL\16\bin\`)
- **Baseline Checks Executed Before Any Edit**:
  - `pnpm test` (`@nava/domain`: 11 files, 77 tests; `@nava/shared`: 1 file, 3 tests): **PASSED** (80/80)
  - `pnpm --filter @nava/web exec tsc --noEmit`: **PASSED** (0 errors)
  - `pnpm --filter @nava/web lint`: **PASSED** (`No ESLint warnings or errors`)
  - `node scripts/verify-gateb-roles-and-rls.js`: **PASSED** (41 tables RLS-enabled, `nava_app` non-superuser CRUD only, `anon`/`authenticated` denied)
  - `node scripts/verify-no-test-bypass-in-build.js`: **PASSED**
  - `pnpm audit --prod --audit-level=moderate`: **PASSED** (`No known vulnerabilities found`)
  - Baseline Payment Playwright Subset (`e2e/v3-real-upi-config.spec.ts`, `e2e/v3-payment-declutter-timer.spec.ts`, `e2e/v5-stage5-payment-config.spec.ts`, `e2e/orders-checkout.spec.ts` `--workers=1`): **PASSED** (18/18)

## P0.2 Existing Application Architecture & Database Models (Verified)
- **Monorepo packages**:
  - `@nava/shared` (`packages/shared`): typed errors (`ValidationError`, `ConflictError`, `NotFoundError`, `InsufficientStockError`), `Result` monad.
  - `@nava/domain` (`packages/domain`): pure state machines (`OrderStateMachine`, `PaymentStateMachine`, `RefundStateMachine`, `ReservationStateMachine`), integer-paise math, tax engine, promotion engine.
  - `@nava/db` (`packages/db`): Prisma 6 schema (`packages/db/prisma/schema.prisma`, 27 migrations) on PostgreSQL 16 with RLS policies for `nava_app` vs `nava_migrator` owner.
  - `@nava/web` (`apps/web`): Next.js 15 App Router SSR/ISR storefront & `/admin` studio back-office.
- **Models Reused & Preserved**:
  - `User`, `CustomerAddress`, `AdminSession`, `CustomerSession`, `PasswordResetToken`, `AuditLog`
  - `Product`, `ProductVariant`, `ProductImage`, `Category`, `Collection`, `InventoryItem`, `InventoryReservation`, `InventoryReservationItem`
  - `Order`, `OrderItem`, `Payment`, `PaymentAttempt`, `Refund`, `WebhookEvent`, `ReturnRequest`, `ReturnItem`
  - `StoreSetting`, `StoreSettings`, `PaymentConfigVersion`, `AdminNotification`, `Enquiry`, `Quote`, `Coupon`, `CouponRedemption`, `Campaign`, `WalletLedger`, `OtpVerification`
- **Existing Routes & APIs Reused**:
  - Customer checkout & payment: `/checkout`, `/checkout/success`, `/orders/[orderNumber]`, `/track`, `/api/orders`, `/api/orders/[orderNumber]`, `/api/orders/[orderNumber]/payment-status`, `/api/orders/[orderNumber]/submit-utr`, `/api/orders/[orderNumber]/cancel`, `/api/payments/create-intent`, `/api/webhooks/upi-credit`
  - Admin payment management: `/admin/payments`, `/admin/settings`, `/admin/orders/[id]`, `/api/admin/payment-config`, `/api/admin/payment-config/[id]/transition`, `/api/admin/orders/[id]/verify-payment`, `/api/admin/orders/[id]/reissue-payment`, `/api/admin/payments/bank-match`
- **What Must NOT Be Duplicated**:
  - Do not create second payment config tables, admin panels, order/payment state machines, checkout APIs, cart/wishlist stores, or auth providers. Extend `PaymentConfigVersion`, `Payment`, `Order`, `UpiIntentService`, `PaymentConfigService`, `OrderService`, and `AdminPaymentConfigPanel`.

## P0.3 Audit of Phase 1 (C1–C10) — Implemented vs Partial vs Missing

| Requirement | Current Status | Concrete Findings in Codebase |
|---|---|---|
| **C1: Two Explicit UPI Modes (`STANDARD_VPA` vs `VERIFIED_MERCHANT`) & Canonical URI Builder** | **PARTIAL / DEFECTIVE** | `upi-intent-service.ts:59`, `payment-config-service.ts:131`, and `order-detail-client.tsx:309,372` hardcode `mc=5944&mode=02` and `tr=` without any account mode selector. `checkout/page.tsx:471` and `PaymentService` build separate UPI query strings instead of a canonical `URLSearchParams`-based builder. |
| **C2: Admin Payment Config & Immutable Order Snapshots** | **PARTIAL** | `PaymentConfigVersion` + `Order.paymentInstructionSnapshot` exist and work (`v5-stage5-payment-config.spec.ts`), EXCEPT `PaymentConfigVersion` lacks `upiMode` (`STANDARD_VPA` \| `VERIFIED_MERCHANT`), `merchantCategoryCode`, `upiInstructions`, and `whatsappConciergeNumber`. |
| **C3: Honest Payment Instructions on `/orders/[orderNumber]`** | **MISSING / DEFECTIVE** | `order-detail-client.tsx:1465` still tells customers *"This page confirms automatically once received."* Needs replacement with honest Bengaluru studio manual verification copy, configurable SLA, and explicit statement that a submitted RRN/UTR is not confirmed payment. |
| **C4: Mobile & Desktop Customer Payment Controls** | **PARTIAL / DEFECTIVE** | On `390px`/`430px` viewports, `order-detail-client.tsx:1458` hides the QR (`hidden md:flex`), lacks `Copy Exact Amount`, lacks `Copy Order Reference`, lacks a unified `Open UPI App to Pay` action alongside manual fallback copy, and uses plain inline `"Copied!"` text without toast feedback. |
| **C5: UTR Form Always Expanded by Default** | **DEFECTIVE** | `order-detail-client.tsx:557-564` hides the UTR form for `alreadyPaidDelaySeconds` (120s) AND wraps it inside a collapsed `<details data-testid="toggle-manual-utr">` with `maxLength={22}`. Must be expanded by default for awaiting-payment orders with `inputMode="numeric"`, `maxLength={12}`, duplicate-click guard, and server audit log. |
| **C6: Cross-Order RRN Collision Preservation vs Single Bank-Credit Allocation** | **DEFECTIVE** | PostgreSQL migration `2026111801` added `payments_claimed_utr_active_unique` (blocking duplicate unverified `claimed_utr` rows) and `OrderService.submitCustomerUtr` throws `409 Conflict` instead of preserving colliding evidence with `DUPLICATE_RRN_COLLISION`. Conversely, `/admin/payments` does not surface structured cross-order collision warnings, conflicting orders, config versions, review history, and audited collision resolution. `verifiedTransactionId` uniqueness (plus a canonical `verifiedCreditKey`) must remain strictly enforced in PostgreSQL so 1 bank credit can NEVER verify 2 orders. |
| **C7: Late Payment (`Late (Post-Hold)`) Workflow** | **PARTIAL / WORKING CORE** | 10m hold expiry + cron `release-reservations` (`expired`) + late UTR acceptance + admin `REFUND`/`BACKORDER` live-stock resolution already work. Ensure UTR form remains visible on `expired` orders so customers can submit late payment evidence without recreating an expired reservation. |
| **C8: Secure Cancellation Block After UTR Submission** | **MISSING** | Direct customer `POST /api/orders/[orderNumber]/cancel` currently allows cancelling `AWAITING_PAYMENT_VERIFICATION` / `under_review` orders and uses a different advisory lock (`cancel_order_`) than `submitCustomerUtr` (`utr_claim_`). Both `@nava/domain` `OrderStateMachine` and `/cancel` route must enforce `HTTP 409` for direct customer cancellation once UTR evidence is submitted, synchronize on the same per-order advisory lock, hide one-click Cancel on the frontend, and offer a `POST /api/orders/[orderNumber]/cancel-request` + WhatsApp concierge workflow. |
| **C9: Manual Bank Reconciliation** | **IMPLEMENTED / PRESERVED** | Manual per-order approval, bank statement CSV matcher (never auto-approves), immutable audit log, bulk approve disabled. Enhance reconciliation modal/UI to surface `DUPLICATE_RRN_COLLISION` context and payment config snapshot version. |
| **C10: Phase 1 Comprehensive Testing** | **TO EXTEND** | Add unit tests in `@nava/domain` + comprehensive Playwright tests for C1–C9; update only specs whose legacy assumptions (`mc=5944` on standard VPA, collapsed `<details>` / 120s UTR delay, or rejecting duplicate unverified UTR instead of preserving `DUPLICATE_RRN_COLLISION`) were superseded by Phase 1. |

## P0.4 Reference Bangle Sizing Table (Corrected Authoritative Chart)
Used across sizing utilities (`apps/web/lib/bangle-sizing.ts`), Phase 2 Saved Bangle Size Profiles (`/account/size-profiles`), and Phase 3 Bangle Size Guide:

| Indian Bangle Size | Approximate Inner Diameter |
|---|---|
| `2.2` | approximately 54.0 mm |
| `2.4` | approximately 57.2 mm |
| `2.6` | approximately 60.3 mm |
| `2.8` | approximately 63.5 mm |
| `2.10` | approximately 66.7 mm |
| `2.12` | approximately 69.9 mm |
| `2.14` | approximately 73.0 mm |

*(Note: `2.10` must always be handled as an opaque string label, never parsed as decimal `2.1`.)*

## P0.5 Phase 1 Database Migration, Rollback & RLS Plan
- **Planned Migration**: `packages/db/prisma/migrations/2026121301_v5_phase1_upi_hardening/migration.sql`
- **Database Changes**:
  1. `payment_config_versions`:
     - `ADD COLUMN IF NOT EXISTS "upi_mode" TEXT NOT NULL DEFAULT 'STANDARD_VPA'`
     - `ADD COLUMN IF NOT EXISTS "merchant_category_code" TEXT`
     - `ADD COLUMN IF NOT EXISTS "upi_instructions" TEXT`
     - `ADD COLUMN IF NOT EXISTS "whatsapp_concierge_number" TEXT`
  2. `orders`:
     - `ADD COLUMN IF NOT EXISTS "cancellation_requested_at" TIMESTAMP(3)`
     - `ADD COLUMN IF NOT EXISTS "cancellation_request_reason" TEXT`
  3. `payments`:
     - `DROP INDEX IF EXISTS "payments_claimed_utr_active_unique"` (removes raw uniqueness on unverified submissions so colliding evidence can be preserved and audited without blocking legitimate customer submissions!)
     - `DROP INDEX IF EXISTS "payments_claimed_utr_verified_unique"` (verified bank credit uniqueness moves authoritatively to `verified_transaction_id` & `verified_credit_key` so two verified orders can NEVER share one bank credit, even if a customer's original `claimed_utr` contained a typo that collided and was later reconciled to a distinct verified bank reference!)
     - `ADD COLUMN IF NOT EXISTS "claim_submitted_at" TIMESTAMP(3)`
     - `ADD COLUMN IF NOT EXISTS "collision_flag" TEXT`
     - `ADD COLUMN IF NOT EXISTS "collision_resolution_status" TEXT`
     - `ADD COLUMN IF NOT EXISTS "collision_resolved_by_user_id" TEXT`
     - `ADD COLUMN IF NOT EXISTS "collision_resolved_at" TIMESTAMP(3)`
     - `ADD COLUMN IF NOT EXISTS "collision_resolution_reason" TEXT`
     - `ADD COLUMN IF NOT EXISTS "verified_credit_key" TEXT`
     - `CREATE UNIQUE INDEX IF NOT EXISTS "payments_verified_credit_key_key" ON "payments"("verified_credit_key")`
     - `CREATE INDEX IF NOT EXISTS "payments_collision_flag_idx" ON "payments"("collision_flag")`
- **Rollback Script** (tested twice on scratch DB): reverse column drops + drop new indexes cleanly without touching existing `orders`/`payments` rows.
- **RLS & Ownership Plan**: No new un-gated tables required; existing RLS on `orders`, `payments`, `payment_config_versions`, `audit_logs` remains enforced for `nava_app`, and `verify-gateb-roles-and-rls.js` + `run-gateb-postgres-real-tests.js` verify integrity.

## P0.6 Race Conditions, Security Risks & Acceptance Matrix Across Phases 1–5
- **Key Race Conditions & Mitigations**:
  - *Simultaneous UTR submission vs order cancellation*: Unified PostgreSQL transaction advisory lock `pg_advisory_xact_lock(hashtext('order_payment_lifecycle_' || order.id))` in both `submitCustomerUtr` and `/api/orders/[orderNumber]/cancel` + `/verify-payment`.
  - *Simultaneous colliding RRN claims across 2 orders*: Lock `pg_advisory_xact_lock(hashtext('utr_claim_' || normUtr))` serializes claims so both `Payment` records are persisted cleanly (`claimSubmittedAt`, `isDuplicateClaim = true`, `collisionFlag = 'DUPLICATE_RRN_COLLISION'`, first order also updated to flag collision in review queue).
  - *Concurrent approval of 2 orders with same bank credit*: `pg_advisory_xact_lock(hashtext('utr_verify_' || normVerifiedId))` + PostgreSQL UNIQUE constraints on `payments.verified_transaction_id` and `payments.verified_credit_key` guarantee `409 Conflict` if a bank credit is already allocated.
- **Phases 2–5 Summary (Deferred to Subsequent Sessions)**:
  - **Phase 2** (*Next Session*): `/login` + `/register` polish, strict same-origin `next`/`callbackUrl` validation, verified guest-order claiming, `/account` hub (`/orders`, `/addresses`, `/size-profiles` with 2.2–2.14 guide & PDP `Use My Saved Size`, `/wishlist` DB + guest merge, `/enquiries`, `/rewards`, `/profile` + global session revocation), IDOR + RLS suite.
  - **Phase 3**: Mobile-first PDP swipeable gallery + sticky purchase bar, Bangle Size Guide modal (with 2.2–2.14 chart & folded-hand method), Shop bottom-sheet filters, Cart drawer live threshold, Mobile Checkout, Footer dynamic studio settings, WCAG AA + overflow across `390, 412, 768, 1280, 1440`.
  - **Phase 4**: `apps/web/e2e/v5-customer-portal-upi-mobile.spec.ts`, full verification gates, seeded + no-seed suite passes, screenshots in `docs/screenshots/v5-customer-mobile/`.
  - **Phase 5**: Final updates to `V5_MASTER_EXECUTION_PLAN.md`, `V5_FINAL_STATUS.md`, `V5_FINAL_ACCEPTANCE.md`, `MANUAL_TEST_PLAN.md`, clean commits without pushing/merging `main`.

### Phase-Specific Acceptance Criteria
- **Phase 0**: Git/branch verified, baseline executed & recorded, master plan preserved & updated, no unapproved edits.
- **Phase 1**: Canonical UPI builder supporting `STANDARD_VPA` (clean `pa/pn/am/cu/tn`, zero fabricated MCC/mode/orgid) & `VERIFIED_MERCHANT`, Admin config & immutable snapshots, honest `/orders/[orderNumber]` copy, QR + Copy UPI ID + Copy Exact Amount + Copy Order Reference + Open UPI App + fallback text visible at `390px`/`430px` with toast feedback, UTR form expanded by default (`inputMode="numeric"`, `maxLength={12}`), `DUPLICATE_RRN_COLLISION` evidence preservation + admin resolution panel + strict single bank-credit DB lock, `Late (Post-Hold)` preserved, direct customer cancellation blocked (`HTTP 409`) + race-safe lock + cancellation request flow, backup/scratch-twice migration verified, all unit + Playwright + Gate B RLS/build/audit checks green, committed on `feat/nava-v2`, **STOP**.


---

## V5 Checkout Payment De-Slop, Order Security Hardening & Gateway Contract (Audit & Execution Plan)

*Appended after inspecting codebase at `feat/nava-v2` HEAD `53cec25` against `nava_gateb_test`.*

### 1. Root-Cause Audit Findings
1. **Doubled `NAVA-NAV-...` Payment Note Prefix & Non-Canonical Encoding**:
   - `packages/domain/src/payment/upi-uri.ts` constructs `\`NAVA-\${safeOrderSuffix}\`` even when `orderNumber` already begins with `NAV-`, producing `tn=NAVA-NAV-...`.
   - `apps/web/components/orders/order-detail-client.tsx` and `apps/web/components/checkout/live-upi-modal.tsx` also hardcode `NAVA-${orderNumber}` in display/QR helpers.
   - URL encoding currently preserves spaces via `encodeURIComponent` (`%20`), which must be formalized with explicit RFC 3986 escaping (`!'()*` percent-encoded, control chars `\u0000-\u001F\u007F` and `&=?#` stripped, no double encoding, no `+`).
2. **Checkout Payment UX Clutter & Premature "Placed" Copy (`/orders/[orderNumber]`)**:
   - Header currently renders `"Order {order.orderNumber}"` and `"Placed on ... • Handcrafted in Bengaluru"` even when a UPI order is unpaid.
   - Missing 3-step indicator (`1. Details ✓ → 2. Complete Payment → 3. Studio Verification`) for unpaid orders.
   - Desktop renders a dead `Open UPI App to Pay` button, a bulky 3-button copy row, a redundant `<details data-testid="payment-details-toggle">` accordion, and a standalone white `Customer Action Bar` card between the header and payment card.
3. **Order & Tracking Security Gaps**:
   - `apps/web/lib/order-service.ts` (`generateGuestAccessToken` / `verifyGuestAccessToken`) uses deterministic HMAC over `orderNumber + createdAt` without DB storage, hash lookup, expiry, revocation, or scope (`FULL` vs `TRACK_READ`).
   - `apps/web/app/api/orders/[orderNumber]/cancel/route.ts` and `return-request/route.ts` permit unauthenticated requests supplying raw matching `phone` or `email` in the JSON body (IDOR / contact-enumeration risk).
   - `apps/web/app/api/orders/track-lookup/route.ts` verifies raw `phone`/`email` equality without OTP, distinguishes missing vs unverified orders (`404` vs `403`), and exposes `shippingAddress` + `claimedUtr` / `verifiedTransactionId`.
   - Missing dedicated `/api/orders/[orderNumber]/invoice` endpoint and CSRF `Origin` / `Sec-Fetch-Site` validation on cookie-authorized order mutations.
   - Checkout lacks a session-first stock-hoarding cap (`userId` / signed `nava_checkout_sid` cookie / normalized contact capped at max 3 concurrent `PENDING` holds, while raising raw IP burst allowance for shared Indian NAT).

### 2. Exact Files to Modify & Add
- **Part 1 (UPI Encoding & Luxury Payment UX — Commit 1)**:
  - `packages/domain/src/payment/upi-uri.ts` (`encodeRfc3986Component`, `normalizeUpiReferenceNote`, canonical single `NAV-` prefix)
  - `packages/domain/tests/upi-uri.test.ts`
  - `apps/web/lib/payment-service.ts`
  - `apps/web/components/checkout/live-upi-modal.tsx`
  - `apps/web/components/orders/order-detail-client.tsx` (device-aware QR/UPI layout, inline copies, honest 5-stage lifecycle & 3-step bar, remove redundant accordion & toolbar)
  - `apps/web/e2e/commerce-foundation.spec.ts`, `payment-integration.spec.ts`, `v3-real-upi-config.spec.ts`, `v2-security-and-payment-state.spec.ts`, `upi-notifications-and-parallel-tracking.spec.ts` (updated strictly for clean `NAV-` note & honest header copy)
- **Part 2 (Security Hardening, Migration, Track OTP & Gateway Contract — Commit 2)**:
  - `packages/db/prisma/schema.prisma` & `packages/db/prisma/migrations/2026121401_v5_guest_capabilities_and_reservation_session/`
  - `packages/domain/src/payment/gateway-contract.ts`, `packages/domain/src/index.ts`, `packages/domain/tests/gateway-contract.test.ts`, `docs/PAYMENT_GATEWAY_CONTRACT.md`
  - `apps/web/lib/order-access.ts` (DB-backed SHA-256 `GuestOrderCapability`, `FULL` vs `TRACK_READ` scopes, CSRF same-origin helper, fail-closed `401`/`403`)
  - `apps/web/lib/order-service.ts` (issue random 32-byte guest capability token hashed in DB, enforce session-first active hold cap of 3, remove deterministic token acceptance)
  - `apps/web/lib/inventory-reservation-service.ts` (persist `checkoutSessionKey` on `InventoryReservation`)
  - `apps/web/app/api/orders/route.ts`, `apps/web/app/api/orders/[orderNumber]/**`, `apps/web/app/api/orders/[orderNumber]/invoice/route.ts`
  - `apps/web/app/api/orders/track-lookup/route.ts` & `apps/web/app/track/page.tsx` (`ORDER_TRACK` 6-digit OTP verification, anti-enumeration parity, redacted tracking response, `TRACK_READ` cookie)
  - `apps/web/app/api/payments/create-intent/route.ts`, `apps/web/app/orders/[orderNumber]/page.tsx`, `apps/web/components/orders/order-access-gate.tsx`, `apps/web/next.config.mjs` (confirm security headers)
  - `apps/web/e2e/v5-checkout-security-and-ux.spec.ts` + targeted security E2E updates + `docs/APPLY_TO_REAL_DB.md`, `docs/V5_FINAL_STATUS.md`, `docs/V5_FINAL_ACCEPTANCE.md`, `docs/MANUAL_TEST_PLAN.md`

### 3. Schema Migration & Rollback Plan (`2026121401_v5_guest_capabilities_and_reservation_session`)
- **Forward**:
  - Create `guest_order_capabilities` (`id`, `orderId` FK `CASCADE`, `tokenHash` UNIQUE, `scope` `TEXT`, `expiresAt`, `revokedAt`, `createdAt`; index `(orderId, scope)`) with `ENABLE ROW LEVEL SECURITY` and `nava_app_all` policy matching existing V5 tables.
  - Add `checkoutSessionKey` (`TEXT`, indexed) to `inventory_reservations`.
- **Rollback**:
  - Drop `inventory_reservations` index & column `checkoutSessionKey`; drop policy, triggers/indexes, and `guest_order_capabilities` table cleanly.
- **Safety Gate**: Back up `nava_gateb_test` to `D:\nava-db-backup\`, verify backup archive, run forward + rollback twice on isolated scratch DB before applying to `nava_gateb_test`.

### 4. Security Threat Model & Regression Risks
- **Order IDOR / Enumeration**: Enforced fail-closed `401`/`403` before leaking order existence or PII; raw phone/email mutations eliminated; `/track` uses hashed OTP with uniform anti-enumeration responses.
- **Token Theft / Replay**: CSPRNG 32-byte tokens stored only as SHA-256 digests (`guest_order_capabilities`); per-order `HttpOnly` cookies never appear in URLs, JSON bodies, or logs; CSRF origin validation protects cookie-based mutations.
- **Unpaid Inventory DoS vs Shared Indian NAT**: Capping active `PENDING` holds per `userId`/`nava_checkout_sid`/contact (max 3) stops scripted hoarding loops (`429 + Retry-After`) without blocking multi-buyer Wi-Fi/carrier NATs.
- **Regression Watchlist**: Legacy E2E specs asserting `tn=NAVA-NAV-...`, `Order NAV-` header before payment, `404` instead of `401` on unauthorized API reads, or 1-step `/track` contact lookup must be updated cleanly with documented justification and zero assertion weakening.


---

## V5 Mobile UPI Launchers, Human Payment UX & Multi-Channel Transactional Notifications (Execution Plan)

*Appended after inspecting codebase at `feat/nava-v2` HEAD `77c275a` against `nava_gateb_test`.*

### 1. Audit Summary
1. **UPI Intent & Payment Screen (`upi-uri.ts`, `order-detail-client.tsx`)**:
   - `buildUpiPaymentUri` already builds `appDeepLinks` (`genericUpi`, `gpay`, `phonepe`, `paytm`, `bhim`) using RFC 3986 `%20` encoding and single `NAV-` `tn` note. We will export `buildUpiAppIntentUrls` cleanly and surface crisp mobile-only **Pay with UPI App (₹X)** + **GPay / PhonePe / Paytm / BHIM** launchers (`< 768px`) while keeping ALL mobile redirect buttons and mobile-only fallback helper copy hidden on desktop (`>= 768px`).
   - Replace dense legalistic payment copy with 3 warm steps and friendly Indian UTR terminology (`Enter 12-Digit UTR / UPI Transaction ID` + app hint), and move `Shipping Destination` into the desktop right column directly under `Order Breakdown`.
2. **Existing Notification Infrastructure (`notification-service.ts`, `email-service.ts`, `whatsapp-concierge.ts`, `nodemailer`)**:
   - `nodemailer` (`^10.6.1`) is already installed. `NotificationService` currently logs to `audit_logs` (`ORDER_NOTIFICATION`) across 4 legacy events (`ORDER_CONFIRMED`, `SHIPMENT_DISPATCHED`, `ORDER_CANCELLED`, `DELIVERY_CARE_REVIEW`) and lacks lifecycle triggers for `ORDER_CREATED_UPI_PENDING`, `PAYMENT_UTR_SUBMITTED`, `PAYMENT_REJECTED`, `ORDER_DELIVERED`, and `CANCELLATION_REQUESTED`, plus lacks a dedicated DB delivery table with unique idempotency constraint, honest `SKIPPED_UNCONFIGURED` status, India DLT SMS adapter, and Admin Order Detail resend/inspection UI.

### 2. Exact Files to Modify & Add
- **Part 1 (`Commit 1`)**:
  - `packages/domain/src/payment/upi-uri.ts` & `packages/domain/tests/upi-uri.test.ts`
  - `apps/web/components/orders/order-detail-client.tsx`
- **Part 2 (`Commit 2`)**:
  - `packages/db/prisma/schema.prisma` & `packages/db/prisma/migrations/2026121402_v5_notification_deliveries/` (+ `rollback.sql`, RLS `nava_app_all`, `verify-gateb-roles-and-rls.js`, `docs/APPLY_TO_REAL_DB.md`)
  - `apps/web/lib/notification-templates.ts` (pure HTML/text email, WhatsApp Meta/fallback, and <160-char DLT SMS builders + masking helpers — zero raw capability tokens or unmasked UTRs; safe `/track?order=<orderNumber>` links)
  - `apps/web/lib/notification-service.ts` (Resend, SMTP/Gmail `nodemailer`, Meta WhatsApp Cloud API, MSG91/Generic DLT SMS adapters; DB-backed `notification_deliveries` persistence with unique `idempotency_key`; honest `SENT | FAILED | SKIPPED_UNCONFIGURED | TEST_CAPTURED`)
  - `apps/web/lib/order-service.ts`, `apps/web/app/api/orders/[orderNumber]/cancel-request/route.ts`, `apps/web/app/api/orders/[orderNumber]/cancel/route.ts`, `apps/web/app/api/orders/[orderNumber]/payment-status/route.ts`, `apps/web/app/api/orders/track-lookup/route.ts`, `apps/web/app/track/page.tsx` (`?order=` query prefill)
  - `apps/web/app/api/admin/orders/[id]/resend-notification/route.ts`, `apps/web/components/admin/admin-order-notifications-card.tsx`, `apps/web/app/admin/orders/[id]/page.tsx`, `apps/web/components/admin/admin-payments-client.tsx`, `apps/web/app/api/admin/settings/route.ts`, `apps/web/components/admin/admin-settings-client.tsx`
  - `.env.example`, `docs/NOTIFICATION_SETUP.md`, unit tests (`apps/web/lib/__tests__/notification-templates.test.ts` or `packages/domain/tests/`), E2E spec `apps/web/e2e/v5-upi-redirects-and-notifications.spec.ts`, `docs/screenshots/v5-payment-notifications/`, `docs/V5_FINAL_STATUS.md`, `docs/V5_FINAL_ACCEPTANCE.md`, `docs/MANUAL_TEST_PLAN.md`

### 3. Security, Privacy & Migration Safety
- **Zero Token / PII Leakage**: All outbound templates & `payloadPreview` columns mask phones/emails/UTRs (`••••••••1234`), never include `guestAccessToken`, raw capability tokens, `?token=`, or credentials, and route links cleanly to `/track?order=<orderNumber>` or `/account`.
- **DB Safety**: Backup `nava_gateb_test` -> `D:\nava-db-backup\`, scratch-test forward + RLS + rollback twice before `prisma migrate deploy`, update `verify-gateb-roles-and-rls.js` (43 RLS policies).


---

## V5 Customer Account Portal, Saved Bangle Size Profiles & Mobile Storefront (Phases 2–5)

*Executed cleanly on branch `feat/nava-v2` against `nava_gateb_test` across commits `a41abef` (Phase 2), `20effb9` (Phase 3), and final acceptance commit (Phases 4–5).*

### 1. Schema & RLS Additions
- **Migration**: `2026121403_v5_customer_portal_wishlist_size_profiles` (backup saved at `D:\nava-db-backup\nava_gateb_test_pre_2026121403.dump`, scratch-tested forward + RLS + rollback twice on `nava_scratch_test`):
  - Added `recipient_name`, `phone`, and `label` columns to `customer_addresses`.
  - Added optional `user_id` column + index onto `enquiries`.
  - Created `bangle_size_profiles` (`user_id`, `profile_name`, string `bangle_size` `'2.2'`–`'2.14'`, `inner_diameter_mm`, `folded_hand_circumference_cm`, `measurement_method`, `fit_preference`, `is_default`).
  - Created `wishlist_items` (`user_id`, `product_id`, `variant_id`, `preferred_size`) with unique `(user_id, product_id)` constraint.
  - Enabled PostgreSQL RLS (`nava_app_all`) and denied `anon` / `authenticated` across **45 tables** (`scripts/verify-gateb-roles-and-rls.js`).

### 2. Phase 2 — Customer Auth, Account Portal & Saved Bangle Sizes (`a41abef`)
- **Auth & Security**: `resolveSafeRedirectUrl` in `apps/web/lib/redirect-utils.ts` rejects backslashes, control chars, malformed encodings, protocol-relative paths, and off-origin hosts via `new URL(candidate, appOrigin)`. Added SHA-256 `/api/auth/forgot-password` & `/api/auth/reset-password` revoking all active `CustomerSession`s on password reset; `middleware.ts` preserves `?resetToken=` bypass when logged in and permits guest access to `/account/wishlist`. Updated `claimGuestOrder` to require `verifyDbGuestOrderCapability` (`FULL`) or verified customer contact channel ownership.
- **Account Hub (`/account` + 7 dedicated routes)**: Shared `<AccountShell>` (`desktop` sidebar + `390px` horizontal pill bar) wrapping `/account`, `/account/orders`, `/account/size-profiles`, `/account/wishlist` (with guest localStorage fallback + auto-merge on sign-in), `/account/addresses`, `/account/enquiries` (internal studio notes stripped), `/account/rewards`, and `/account/profile` (session management + "Sign out of all devices"), backed by `CustomerPortalService` and strict ownership-checked APIs (`/api/account/**`, `/api/addresses/**`, `/api/customer/addresses/**`, `/api/size-profiles/**`, `/api/wishlist/**`, `/api/enquiries`). Replaced hardcoded `'₹150.00'` fallback balance with honest `'₹0.00'` when empty.
- **Indian Bangle Size Domain**: `packages/domain/src/catalog/bangle-sizing.ts` stores `2.2`–`2.14` strictly as canonical strings (preserving `"2.10"` vs `"2.1"`) and exports `matchVariantBySavedBangleSize` returning explicit `EXACT_AVAILABLE | OUT_OF_STOCK | UNAVAILABLE_FOR_PRODUCT` statuses (never silently swapping sizes).

### 3. Phase 3 — Mobile-First Storefront (`20effb9` + UI refinements)
- **PDP (`product-detail-view.tsx`, `bangle-size-guide-modal.tsx`)**: Touch-swipe gallery + single dot counter (`1/N`) + 2x zoom modal, `"Use My Saved Size"` picker with explicit `[data-testid="saved-size-unavailable-warning"]`, DB/guest wishlist Heart toggle, `2.2`–`2.14` closed-bangle Size Guide (`Existing Bangle` + `Folded-Hand Knuckle Circumference`), and sticky mobile quick-add bar.
- **`/shop`, `CartDrawer`, `/checkout`, `Header` & `Footer`**: Slide-up mobile filter bottom sheet covering `2.2`–`2.14`, `CartDrawer` dynamic free-shipping threshold bar + coupon validation box, `/checkout` collapsible mobile summary + 1-tap `"+ Add New Address"` saving to `/api/addresses` + `>=16px` mobile inputs + `>=44px` targets, responsive desktop `Header` (first name, Account menu, Wishlist counter, Bag counter), and `Footer` bound dynamically to `StoreSettings`.

---

## V5 Part A — Immutable PDF Order Receipt, Gift Slip & Tax-Compliant Snapshots

*Executed independently on branch `feat/nava-v2` against `nava_gateb_test` (Part B Outbox/Retries and Part C Telegram/Owner Alerts intentionally NOT started).*

### 1. Schema & RLS Additions
- **Migration**: `2026122201_v5_order_documents_and_invoice_sequences` (backed up to `D:\nava-db-backup\nava_gateb_test_pre_2026122201.dump`, `9,571,264` bytes, `473` TOC lines; scratch-tested forward + RLS + rollback **twice** on `nava_scratch_test`):
  - Added enums `OrderDocumentType` (`ORDER_RECEIPT`, `TAX_INVOICE`, `CREDIT_NOTE`) and `OrderDocumentStatus` (`ISSUED`, `VOIDED`, `CREDITED`).
  - Added `invoice_sequences` (`financial_year` PK, `last_number` integer) for atomic GST-only sequential numbering (`NV2627/00001`, `<= 16` chars) inside DB transactions.
  - Added `order_documents` (`order_id` & `parent_document_id` `ON DELETE RESTRICT`, unique `document_number` and `idempotency_key`, frozen `snapshot_json` JSONB).
  - Enabled PostgreSQL RLS (`nava_app_all`) and revoked `anon` / `authenticated` across **47 tables** (`scripts/verify-gateb-roles-and-rls.js`).

### 2. Core Implementation
- **Settings (`apps/web/lib/settings-service.ts`, `apps/web/app/api/admin/settings/route.ts`, `apps/web/components/admin/admin-settings-client.tsx`)**: Added `taxInvoiceCaConfirmed` (default `false`), `receiptLegalTitle` (default `'Order Receipt'`), `receiptFooterNote`, `studioGstin`, and `studioAddress` (in `RESTRICTED_SETTING_KEYS`). Server blocks setting title to `"Tax Invoice"` unless `gstStatus === 'regular'`, `taxInvoiceCaConfirmed === true`, and a valid 15-char GSTIN is saved.
- **Snapshot Service (`apps/web/lib/order-document-service.ts`)**: Freezes seller, buyer, items (strict string bangle size `"2.10"`), integer-paise totals, `TaxEngine` CGST/SGST vs IGST split (origin Karnataka `'29'`) ONLY when GST-regular + CA-confirmed + valid GSTIN, masked payment ref (`••••••••1234`), and IST timestamps. Cancelling/refunding an invoiced order preserves the parent snapshot row untouched and creates a linked `CREDIT_NOTE`. Wired non-blocking after commit in `OrderService.verifyPayment`, `OrderService.rejectPayment`, `OrderService.updateOrderStatus`, `RefundService.requestRefund` / `recordManualRefund`, and COD remittance (`REMITTED_TO_BANK`).
- **Pure-Node Unicode PDF Renderer (`apps/web/lib/order-pdf-generator.ts`)**: Built on `pdf-lib` + `fontkit` (`v2`, avoiding `@pdf-lib/fontkit@1.1.1` `regeneratorRuntime` crash on Indic shaping) with locally bundled SIL-OFL Noto Sans TTF fonts (`NotoSans-Regular.ttf`, `NotoSans-Bold.ttf`, lazily embedded `NotoSansKannada-Regular.ttf` and `NotoSansDevanagari-Regular.ttf`, `OFL.txt` in `apps/web/assets/fonts/`). Produces Indian-grouped `₹1,23,456` Order Receipts / Tax Invoices / Credit Notes and strictly price-free Gift Slips (zero prices, totals, discounts, `₹`, or payment refs).
- **Secure API & UI**: Extended `GET /api/orders/[orderNumber]/invoice` (`?format=pdf`, `&type=gift`, `&type=credit-note`, returning `409` on premature PDF requests and keeping `403` on premature JSON requests for backward compatibility, `401`/`403` on unauth/IDOR/`TRACK_READ`, `Cache-Control: private, no-store`, `Referrer-Policy: no-referrer`). Added `"Download Receipt (PDF)"` / `"Download Gift Slip"` buttons to `/orders/[orderNumber]`, `/account/orders`, and `/admin/orders/[id]` (plus `"Issued Documents"` card).

---

## V5 Part B — Transactional Outbox, Retries, Stale Suppression, PDF Attachments, Bounce Webhook & Email OTP

*Executed independently on branch `feat/nava-v2` against `nava_gateb_test` (Part C Telegram bot channel, owner alert tiers, and dashboard owner-alert UI intentionally NOT started).*

### 1. Schema & RLS Additions
- **Migration**: `2026122202_v5_outbox_bounces_worker_heartbeat` (backed up to `D:\nava-db-backup\nava_gateb_test_pre_2026122202.dump`, `10,191,019` bytes, `495` TOC lines; scratch-tested forward + RLS + rollback **twice** on `nava_scratch_test`; 33 migrations applied).
  - Extended `notification_deliveries` (`recipient_type`, `suppressed_reason`, `has_pdf_attachment`, `attempts`, `max_attempts`, `next_retry_at`, `last_attempt_at`, index `(status, next_retry_at)`).
  - Added `email_suppressions` and `system_heartbeats` tables with PostgreSQL RLS (`nava_app_all`) and `anon`/`authenticated` denied (**49 total RLS tables** verified).

### 2. Core Implementation
- **Pure Outbox Rules (`packages/domain/src/notifications/outbox.ts`, `templates.ts`)**: `computeOutboxRetryDelayMs` (`2m -> 10m -> 30m`), `shouldAttachReceiptPdf` (UPI/Bank only on `PAYMENT_VERIFIED_CONFIRMED`; COD only on `ORDER_DISPATCHED`/`ORDER_DELIVERED`), `evaluateStaleSuppression` (fixed to distinguish unpaid `AWAITING_PAYMENT_VERIFICATION` + `awaiting_payment` from `under_review` / `AWAITING_VERIFICATION`), `sanitizeEmailHeader`, `suggestEmailTypoCorrection`, CR/LF stripping & length limits.
- **Unified Outbox Worker & Safe Capture (`apps/web/lib/notification-service.ts`, `email-service.ts`, `env-validator.ts`)**: Supports Resend, Brevo, and generic SMTP with frozen Part A PDF receipt attachments. Same-transaction `enqueueOutboxInTx(tx, ...)` wired across order creation, UTR submission, payment verify/reject, status updates, cancel, and cancel-request, followed by best-effort Next.js 15 `after()` immediate flush. `POST /api/cron/process-notifications` (constant-time `CRON_SECRET`, `401` on missing/invalid) claims rows with `FOR UPDATE SKIP LOCKED`, reclaims stale `PROCESSING_CLAIM` rows (>5m), applies live-order stale suppression (`SUPPRESSED_STALE`), skips suppressed addresses (`BOUNCED`), dead-letters after `maxAttempts`, and records `system_heartbeats`. `ALLOW_TEST_NOTIFICATION_CAPTURE=true` is strictly gated by `isIsolatedTestGate()` and blocked in real production by `env-validator.ts` and `verify-no-test-bypass-in-build.js`.
- **Bounce Webhook, Recovery & Email OTP (`email-webhook-auth.ts`, `/api/webhooks/email-events`, `/api/orders/[orderNumber]/contact-email`, `otp-service.ts`)**: Svix HMAC-SHA256 (300s replay guard) for Resend and HMAC/token verification for Brevo (`timingSafeEqual`, `401` on invalid/unsigned). Records `email_suppressions`, marks deliveries `BOUNCED`, excludes `SUPPRESSED_STALE` when surfacing the inline bounce recovery notice on `/orders/[orderNumber]`, and adds 1-tap `Send summary to my WhatsApp` (safe `/track?order=...` link, zero token) + non-blocking checkout email typo hint. Added Email OTP fallback in `otp-service.ts` / `/api/orders/track-lookup` / `/api/orders/[orderNumber]/otp` when SMS and WhatsApp Cloud are unconfigured.
- **Go-Live Readiness (`apps/web/app/admin/readiness/page.tsx`)**: Updated email readiness to check Resend/Brevo/SMTP, added `otp-delivery` fail blocker when all OTP channels are unconfigured, and added 15-minute `outbox-worker` `system_heartbeats` check.

---

## V5 Part C — Zero-PII Telegram Owner Alerts, Delivery Health & Test-Alert Controls (Final v5.0 Sprint)

*Executed cleanly on branch `feat/nava-v2` starting from `4b3d833` against `nava_gateb_test`. Zero schema migrations required (**49 RLS tables intact**).*

### 1. Core Implementation
- **Pure Zero-PII Domain Formatter & Routing (`packages/domain/src/notifications/owner-alerts.ts`, `packages/domain/tests/owner-alerts.test.ts`)**: `parseTelegramChatIds` (comma/whitespace-separated multi-chat IDs, placeholder rejection, dedupe), `maskTelegramChatId`, `escapeTelegramHtml`, `stripPiiForOwnerAlert` (strips phones, raw UTRs, emails, tokens, and `wa.me` links), `classifyOwnerAlertTier` (`URGENT` / `NORMAL` / `INFO`), `shouldSendExternalOwnerAlert` (`URGENT` bypasses quiet hours, `NORMAL` respects IST quiet hours, `INFO` bell only), `buildSafeAdminDeepLink`, `formatOwnerTelegramMessage`, and `formatOwnerAlertEmail`.
- **Extended `OwnerAlertsService` (`apps/web/lib/owner-alerts-service.ts`)**: Reuses existing `admin_notifications` bell, event toggles, quiet hours, and `notification_deliveries` (`recipientType: 'OWNER'`, `channel: 'TELEGRAM' | 'EMAIL'`). Adds Telegram Bot adapter (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, 5s timeout, HTML escaping, masked chat IDs, idempotency keys, honest `SKIPPED_UNCONFIGURED`, forced `TEST_CAPTURED` under `ALLOW_TEST_NOTIFICATION_CAPTURE=true && isIsolatedTestGate()`), Owner Email adapter via `NotificationService.sendRawTransactionalEmail`, and `sendTestOwnerAlert`. No chat-based payment approval or order mutations.
- **Operational Triggers & Outbox Hygiene**: Wired non-blocking zero-PII alerts in `order-service.ts` (`NEW_ORDER`, `HIGH_VALUE_ORDER`, `UTR_SUBMITTED`, `DUPLICATE_RRN_COLLISION`, `LATE_PAYMENT_UTR`), `cancel-request/route.ts` (`CANCELLATION_REQUESTED`), `cancel/route.ts` (`ORDER_CANCELLED`), `enquiries/route.ts` (`NEW_ENQUIRY`), and `reviews/route.ts` (`NEW_REVIEW` Info bell-only). Suppressed noisy `P2003` (`notification_deliveries_order_id_fkey`) warnings in `notification-service.ts` when async `after()` flushes race with test order deletion.
- **Dashboard Delivery Health & Settings Test Controls**: Extended `owner-dashboard-service.ts` and `/admin/page.tsx` with real-DB **Message & Email Health** card (`data-testid="dashboard-delivery-health-card"`, hidden from `CATALOG_EDITOR`). Added `POST /api/admin/settings/test-alert` (`SUPER_ADMIN` / `STORE_MANAGER` only, `403` for others, rate-limited, audited) and upgraded `/admin/settings?tab=alerts` to a 4-card non-secret status grid (`Customer & Owner Email`, `Owner Telegram Push`, `WhatsApp Cloud API`, `India DLT SMS`) plus `Send Test Email Alert` and `Send Test Telegram Alert` buttons.
- **Security Guards & Docs**: Cleared `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `scripts/run-e2e-suite.js` and `scripts/start-test-server.js`; added partial-config warning in `env-validator.ts`; added literal Telegram bot token scan in `scripts/verify-no-test-bypass-in-build.js`; updated `.env.example` and `docs/NOTIFICATION_SETUP.md` (2-minute `@BotFather` guide).

### 2. Deferred v5.1 Roadmap Items
- Interactive **"Connect my Telegram"** inbound bot webhook onboarding flow.
- **15-minute batching** digest mode for normal-priority alert spikes.
- **30-minute escalation scheduler** for unreviewed urgent payment claims.
