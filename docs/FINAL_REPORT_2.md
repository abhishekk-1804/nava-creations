# NAVA Creations v2 — Final Security, Payment Integrity & Production Readiness Report (`docs/FINAL_REPORT_2.md`)

**Branch:** `feat/nava-v2` (NOT merged into `main`)  
**Scope:** Sections 0 through 12 (Final Fix & Finish pass on top of Phases 1–10 baseline `1f88d69`)  
**Target Verification DB:** Isolated PostgreSQL 16 `nava_gateb_test` on `127.0.0.1` (`nava_app` restricted role with RLS; `nava_prototype_dev` untouched)

---

## 1. Executive Summary & Latest Verification Gates

| Check / Gate | Command | Verified Result |
| --- | --- | --- |
| TypeScript | `npx tsc --noEmit` (`apps/web`) | **PASS** (`0` errors) |
| ESLint | `npx next lint` (`apps/web`) | **PASS** (`0` warnings/errors) |
| Production Build (Test DB) | `node scripts/build-with-test-db.js` | **PASS** (`62` Next.js routes compiled cleanly) |
| Production Bundle Security Scan | `node scripts/verify-no-test-bypass-in-build.js` | **PASS** (`0` test OTP/auth/webhook bypasses or test credentials in `.next/server` & `.next/static`) |
| PostgreSQL Role & RLS Audit | `node scripts/verify-gateb-roles-and-rls.js` | **PASS** (`31` tables including `wallet_ledger` & `otp_verifications` under `nava_app_all`; `anon`/`authenticated` denied) |
| Production Dependency Audit | `pnpm audit --prod` | **PASS** (`No known vulnerabilities found`, `0` vulnerabilities after `xlsx` removal) |
| Mutation Verification Audit | `docs/MUTATION_CHECK.md` | **PASS** (`10 / 10` security & payment mutations failed their targeted E2E test and passed upon clean restore) |
| Full E2E Certification Suite | `node scripts/run-e2e-suite.js "e2e --workers=1"` | **PASS** (`305 passed`, `0 failed`, `0 skipped` as of Section 10; final uninterrupted Section 12 run recorded in final handoff) |

---

## 2. Commit History on `feat/nava-v2` (Sections 0–10)

All Phases 1–10 rollback tags (`pre-phase-2.5` through `pre-phase-10`) remain intact on `feat/nava-v2`:

- **`c5a0bf0` — Section 0:** `scripts/run-e2e-suite.js` port-3000 pre-flight check, Windows process-tree teardown, multi-arg `spec:line` parsing, `.env.test` injection, and ephemeral secrets; removed host/DB env overrides in `test-db-guard.js`; tightened CI job secret generation; wired `assertProductionSecrets()` boot check (`instrumentation.ts`) and expanded `WEAK_SECRETS`.
- **`7a1e3c4` — Section 1:** Removed `claimedUtr` fallback in `payment-service.ts`; split validation from post-commit registry updates; enforced DB unique `verifiedTransactionId` (`409`), `ORDER_OPERATOR` `403` RBAC on approve & reject, mandatory rejection reason (`422`), full approve/reject audit logs, multi-state `/admin/payments` queue (`under_review,paid_late,amount_mismatch`), and `STOCK_EXHAUSTED` (`409`) Refund vs Backorder resolution (`Test #20`).
- **`5f77eb2` — Section 2:** Removed forbidden backwards transitions (`paid->failed`, `confirmed->paid`, `confirmed->failed`, `packed->failed`, `expired->paid`, direct `*->refunded`) in `lib/orders/state.ts`; added code-level `PaymentTransitionContext` guards (`viaAdminApproval` required for `paid_late->paid`/`amount_mismatch->paid`, COD/zero-payable/wallet-only required for `created->paid`); added `e2e/payment-lifecycle-state-machine.spec.ts` (14x14 matrix + BFS reachability + late webhook check).
- **`7f7d3b1` — Section 3:** Forced `RefundService.requestRefund` to remain `PENDING` / `refund_pending` with `gatewayRefundId: null`; updated `recordManualRefund` to settle `payment.status`, move `refund_pending -> refunded`, and trigger `WalletService.reverseOrderRewards`; updated customer UI to display `"Refund Initiated"` until `refunded` (`"Refund Completed"` with masked `••••XXXX`) (`Test #21`).
- **`2e6a1bc` — Section 4:** Content-bound `computeContentBoundIdempotencyKey` across cart items, quantities, payment method, coupon, wallet deduction, and shipping address (`order-service.ts`), backed by PostgreSQL `orders.idempotency_key` (`P2002`) + UI `submittingRef` double-click lock (`Test #22`).
- **`a839519` — Section 5:** Migrated wallet ledger from `AuditLog` to normalized PostgreSQL `wallet_ledger` (`packages/db/prisma/migrations/2026112502_wallet_ledger_table/migration.sql`) with positive-amount/direction check constraints, unique `idempotency_key`, idempotent legacy backfill, and `nava_app` RLS (backed up to `D:\nava-db-backup\nava_gateb_test_pre_sec5.dump` and verified on restored scratch DB `nava_sec5_scratch`); serialized operations via `pg_advisory_xact_lock` (`wallet-service.ts`) (`Test #23`).
- **`2a61f65` — Section 6:** Tightened `otp-service.ts` expiry to `5` minutes; added pre-lookup per-order and per-normalized-contact send rate limits (`5 / 15m`) plus timing parity (`hashOtpCode` + DB count) in `POST /api/orders/[orderNumber]/otp`; moved `NotificationService.getBaseUrl()` to canonical `NEXT_PUBLIC_SITE_URL`; exposed canonical `referralUrl` in `WalletSummaryDto`; mapped minified `@nava/shared` errors cleanly to `400`/`409` in `/api/customer/wallet/redeem-referral` (`Tests #24–#25`).
- **`f9522b6` — Section 7:** Executed 10/10 single-protection mutation checks (`docs/MUTATION_CHECK.md`) confirming each targeted E2E test fails when its guard is broken and passes cleanly on `git checkout -- <file>`.
- **`d4b232c` — Section 8:** Removed lingering unimplemented Cards/NetBanking and `"Auto-confirms instantly"` / `"Zero-MDR"` claims across `live-upi-modal.tsx`, `order-detail-client.tsx`, and `admin-settings-client.tsx`.
- **`0320939` — Section 9:** Removed public route `loading.tsx` Suspense wrappers and added `htmlLimitedBots: /.*/` (`next.config.mjs`) + `NEXT_PUBLIC_SITE_URL` `metadataBase` (`layout.tsx`) for synchronous initial-HTML SEO (`100` Mobile Lighthouse SEO on `/`, `/shop`, PDP); removed `xlsx` and replaced Excel downloads with zero-dependency RFC 4180 CSV (`export-reports.ts`), reducing `pnpm audit --prod` to `0` vulnerabilities; audited hero/card/PDP images (`CLS = 0`); documented 3x Mobile Lighthouse medians in `docs/LIGHTHOUSE.md`.
- **`f81dcb7` — Section 10:** Expanded `validateEnvironment()` (`env-validator.ts`) to require `ADMIN_AUTH_SECRET`, `SESSION_SIGNING_SECRET`, `UPI_WEBHOOK_SECRET`, `CRON_SECRET` (>= 32 chars, non-weak) plus non-localhost `NEXT_PUBLIC_SITE_URL`; gated `@nava-creations.internal` auto-admin fallback out of `NODE_ENV=production` (`auth.ts`) and removed internal domain placeholder from `/admin/login`; extended `.next/server` & `.next/static` credential scanning (`verify-no-test-bypass-in-build.js`); added `scripts/create-admin.js`; refreshed `docs/APPLY_TO_REAL_DB.md` and `docs/DEPLOY_NOTES.md` (`Test #26`).

---

## 3. 3x Idle Mobile Lighthouse Medians (`docs/LIGHTHOUSE.md`)

Executed after Section 9 build (`next start -p 3020`, `NODE_ENV=production`, headless Chromium mobile preset). Single-machine local CPU variance impacts cold hydration `LCP`/`TBT` relative to production edge CDN delivery.

| Route | Perf Median (3 Runs) | Accessibility | Best Practices | SEO | FCP Median | LCP Median | TBT Median | CLS Median |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | **`90`** (`90, 86, 96`) | **`98`** | **`100`** | **`100`** | `1,284 ms` | `1,284 ms` | `383 ms` | `0` |
| `/shop` | **`88`** (`85, 88, 89`) | **`98`** | **`100`** | **`100`** | `1,153 ms` | `3,230 ms` | `231 ms` | `0` |
| `/products/ruby-jadau-bridal-chuda` | **`71`** (`70, 71, 71`) | **`98`** | **`100`** | **`100`** | `1,028 ms` | `3,959 ms` | `657 ms` | `0` |
| `/checkout` | **`83`** (`85, 80, 83`) | **`98`** | **`96`** | **`66`*** | `853 ms` | `853 ms` | `686 ms` | `0` |

*\*`/checkout` intentionally emits `X-Robots-Tag: noindex, nofollow`, which lowers Lighthouse's automated crawlability SEO check (`66`).*

---

## 4. Deliberate Test Updates (Transparency Log)

No existing test was deleted, skipped, weakened, or marked `.only`/`fixme`. The following existing test assertions/selectors were updated solely to match intentional security hardening or behavior changes:

1. **`apps/web/e2e/capture-screenshots.spec.ts:113` (Section 0, `c5a0bf0`):** Replaced hardcoded repo test secret string with `process.env.ADMIN_AUTH_SECRET` so screenshot capture uses ephemeral runner secrets.
2. **`apps/web/e2e/security-remediation.spec.ts` `SEC.16` (Sections 0 & 10, `c5a0bf0` & `f81dcb7`):** Updated `validateEnvironment()` unit fixture secrets (previously using weak repo sample hashes) and supplied required `SESSION_SIGNING_SECRET`, `UPI_WEBHOOK_SECRET`, and `NEXT_PUBLIC_SITE_URL` in the positive production env case.
3. **`apps/web/e2e/v2-security-and-payment-state.spec.ts` `Test #5b` (Section 4, `2e6a1bc`):** Reused the exact identical payload object across duplicate `Idempotency-Key` submissions because content-bound idempotency intentionally creates a separate order when payload fields (including phone/email timestamp suffixes) differ.
4. **`apps/web/e2e/phase4-admin-analytics-and-settings.spec.ts` (Section 9, `0320939`):** Updated admin export toolbar locators from `[data-testid="export-excel-btn"]` / `[data-testid="orders-export-excel-btn"]` to `[data-testid="export-csv-btn"]` / `[data-testid="orders-export-csv-btn"]` after removing vulnerable `xlsx` and standardizing on CSV exports.
5. **7 E2E specs (`/admin/login` email selector — Section 10, `f81dcb7`):** Updated `input[placeholder="admin@nava-creations.internal"]` to `input[type="email"]` across `cro-schema-funnel-referrals.spec.ts`, `customer-account-journeys.spec.ts`, `customer-self-service-and-returns.spec.ts`, `phase3-auth-verification.spec.ts`, `phase4-admin-analytics-and-settings.spec.ts`, `stage2-prelaunch-upi-order-certification.spec.ts`, and `upi-notifications-and-parallel-tracking.spec.ts` after removing the `@nava-creations.internal` placeholder from the compiled `/admin/login` page.

---

## 5. External & Placeholder Dependencies

- **WhatsApp / SMS Dispatches (`WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `FAST2SMS_API_KEY`):** Outbound notifications log cleanly in `AuditLog` (`QUEUED` status) until live Meta WhatsApp Business API / Fast2SMS credentials and approved template IDs (`docs/whatsapp-templates.md`) are configured.
- **Transactional Emails (`RESEND_API_KEY` or `SMTP_*`):** Email dispatches remain `QUEUED` until live mail transport env vars are provisioned (emails are suppressed cleanly unless customer supplied a genuine email).
- **Analytics (`NEXT_PUBLIC_GA4_ID`, `NEXT_PUBLIC_META_PIXEL_ID`):** Tag injection is strictly env-gated (zero hardcoded IDs) and optionally consent-gated via `analyticsConsentRequired`.
- **Cards / Net Banking Gateway:** Intentionally omitted from `/checkout` and UI copy until a PCI-compliant gateway (Razorpay / Cashfree / PayU) with verified webhooks is integrated.
- **Test Catalog Sample Images (`scripts/seed-test-database.js`):** Some test fixture products retain external Unsplash URLs (with local `/branding/nava-product-placeholder.jpg` fallback), whereas live catalog products in production should upload verified studio photography via `/admin/products`.
- **Hosted Rate Limiting (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`):** Falls back to single-instance in-memory rate limiting when Redis env vars are unset; configure Upstash Redis in multi-instance serverless deployments.

---

## 6. Top 10 Owner Pre-Launch Checks

1. Back up `nava_prototype_dev` / production outside the repo (`pg_dump -Fc ...`) and run a scratch restore + migration test per `docs/APPLY_TO_REAL_DB.md`.
2. Deploy migrations `2026112501_v2_security_and_payment_state` and `2026112502_wallet_ledger_table` via `DIRECT_URL` (`nava_migrator`), then verify `nava_app` RLS across all 31 tables.
3. Generate distinct 32+ character secrets for `ADMIN_AUTH_SECRET`, `SESSION_SIGNING_SECRET`, `UPI_WEBHOOK_SECRET`, and `CRON_SECRET`, and set canonical `https://...` `NEXT_PUBLIC_SITE_URL` & `NEXT_PUBLIC_APP_URL`.
4. Bootstrap real production admin accounts via `node scripts/create-admin.js` (remove or disable any seeded test credentials before opening public traffic).
5. Schedule `POST /api/cron/release-reservations` (`Authorization: Bearer <CRON_SECRET>`) every `1–5 minutes` and verify `/admin` cron health banner stays green.
6. Verify `/admin/settings`: confirm `MERCHANT_UPI_VPA`, `standardLeadTimeDays`, `codOtpThresholdPaise`, `returnWindowDays`, `underReviewEtaText`, `paymentApproverRoles`, and `gstStatus` (`none` until CA tax sign-off).
7. Provision live Meta WhatsApp (`docs/whatsapp-templates.md`) and SMTP/Resend credentials, then verify one test dispatch changes from `QUEUED` to sent.
8. Audit all live catalog SKUs in `/admin/products` (`Photos` column) and `/admin/inventory` (`>= 0` real stock) and ensure zero test category names remain.
9. Perform a **live `₹1–₹10` UPI order test** on the production URL: place order -> scan real QR -> pay -> submit 12-digit UTR -> confirm `under_review` -> approve in `/admin/payments` with real bank statement ref -> verify masked `••••XXXX` receipt -> test cancel/refund completion (`refund_pending` -> `refunded`).
10. Keep `feat/nava-v2` verified and smoke-tested per `docs/MANUAL_TEST_PLAN.md` before fast-forwarding or merging to `main`.
