# NAVA CREATIONS V5 — Final Execution Status (`V5_FINAL_STATUS.md`)

**Branch:** `feat/nava-v2`  
**Target Test DB:** `nava_gateb_test` on `127.0.0.1`  
**Backups Directory:** `D:\nava-db-backup`  
**Last Updated:** 2026-12-13  

---

## Stage Progress Overview

| Stage | Scope | Status | Commit | Verification Summary |
|---|---|---|---|---|
| **Checkout Payment De-Slop, Order Security Hardening & Gateway Contract** | RFC 3986 `%20` UPI URI encoding + canonical single `NAV-` note (`NAVA-NAV-` eliminated); device-aware `/orders/[orderNumber]` luxury UX (honest unpaid `Awaiting your payment` header + 3-step bar, desktop QR-first hiding dead app button, compact inline copies, deleted redundant accordion & standalone toolbar); DB-backed CSPRNG SHA-256 `guest_order_capabilities` (`FULL` vs `TRACK_READ`), revocation/expiry, CSRF origin validation, fail-closed `401`/`403` across `/api/orders/**` & new `/invoice`, raw phone/email IDOR bypass removed; 2-step `ORDER_TRACK` OTP & redacted `/track`; session-first unpaid reservation hoarding guard (`MAX_ACTIVE_UNPAID_RESERVATIONS = 3` -> `429 + Retry-After`); `Content-Security-Policy: frame-ancestors 'none'`; typed `gateway-contract.ts` + `docs/PAYMENT_GATEWAY_CONTRACT.md` | **DONE** | `0789a7d` (Part 1) + *(Part 2 Commit 2)* | Migration `2026121401_v5_guest_capabilities_and_reservation_session` (backup `D:\nava-db-backup\nava_gateb_test_pre_2026121401.dump`, 2x scratch-tested forward + RLS + rollback on `nava_scratch_test`, 42 RLS policies PASS); `pnpm test` (`87` domain + `3` shared = `90` pass), `tsc` 0 err, `lint` 0 warnings/err, `pnpm audit --prod` 0 vulns, `run-gateb-postgres-real-tests.js`, `build-with-test-db.js`, `scan-client-bundles.js` (0 leaks across 212 client bundles), `verify-no-test-bypass-in-build.js`; `v5-checkout-security-and-ux.spec.ts` (4/4 pass + redacted `1440`/`1280`/`390` screenshots in `docs/screenshots/v5-payment-clean/`); **2x consecutive full Playwright Chromium runs**: `445/445` seeded (`13.1m`) + `445/445` `--no-seed` (`13.4m`). |
| **Admin UX & Payment Sync — Priority 2** | Focused 6-tab Studio Settings defaulting to `Payments & UPI` (unified UPI mode/instructions/collapsible version history, jargon removed), simplified `ProductForm` (4 daily tasks visible, URL slug/Short Summary inside `Advanced Details` closed by default + auto-expand/focus on invalid hidden field), verified live Dashboard counts + `Orders Queue` quick action + collapsed `Analytics & Margins` | **DONE** | `53cec25` | Verified via `apps/web/e2e/v5-admin-ux-and-upi-sync.spec.ts` (3/3 pass), PII-free `1440`/`1280`/`390` captures under `docs/screenshots/v5-admin-simple/`, full `v5-finish-copy-guard`, `v5-finish-step2-layout-bell`, `v4-owner-dashboard`, `v5-finish-step3-product-form`, and 2x consecutive full Playwright Chromium runs (`441/441` seeded + `441/441` `--no-seed`). |
| **Admin UX & Payment Sync — Priority 1** | Canonical payment configuration persistence, atomic immutable `PaymentConfigVersion` activation, optimistic concurrency (`HTTP 409`), masked bank audit logs, Next.js checkout/settings revalidation, diff-only save payload, and accessible High-Risk Confirmation Modal | **DONE** | `2075e92` | Diagnosed against `next start` on `nava_gateb_test` (monolithic 75-field PATCH hit unrelated 422 on `ownerAlertWhatsapp`, off-screen error banner + stuck `isDirty`, competing 2nd submit button, unlabelled modal inputs, 3-way drift between `store_configurations`/`studio_settings`/`payment_config_versions`). Verified after fix against `next start`: `tsc` 0 err, `lint` 0 warnings/errors, `build-with-test-db.js` (113 routes), `scan-client-bundles.js` (0 leaks/211 bundles), `verify-no-test-bypass-in-build.js`, `17/17` payment/settings Playwright specs (`--workers=1`), and live browser repro proving wrong-password modal preservation -> atomic `v9` ACTIVE version + live `/checkout` sync + `isDirty` cleared cleanly. |
| **V5 Master Phase 0 & Phase 1** | Repository audit, `V5_MASTER_EXECUTION_PLAN.md` execution roadmap + bangle sizing `2.2`–`2.14`, canonical UPI URI builder (`STANDARD_VPA` vs `VERIFIED_MERCHANT`), expanded UTR validation, C6 `DUPLICATE_RRN_COLLISION` evidence preservation + `verified_credit_key` single-allocation lock, `Late (Post-Hold)` handling, and C8 cancellation `409` lock + request workflow | **DONE** | `a2366ce` | Migration `2026121301_v5_phase1_upi_hardening` (backup `D:\nava-db-backup\nava_gateb_test_pre_phase1.dump`, 2x scratch-tested forward/rollback on `nava_scratch_phase1_test`, 41 RLS tables PASS); `pnpm test` (`85/85`), `tsc` 0 err, `lint` 0 err, `build-with-test-db.js` (113 page entries), `scan-client-bundles.js`, `verify-no-test-bypass-in-build.js`, `run-gateb-postgres-real-tests.js` (`11/11`), `pnpm audit --prod` (`0` vulns), plus **2x consecutive Playwright full runs** (`seeded`: `438/438`, `13.9m`; `--no-seed`: `438/438`, `13.7m`). See `docs/V5_PHASE1_ACCEPTANCE.md` & real-VPA manual checklist (`docs/MANUAL_TEST_PLAN.md`). |
| **Stage 0** | Codebase audit, execution plan, baseline checks & benchmarks | **DONE** | `33d7598` | `tsc` 0 err, `lint` 0 err, `domain/shared` 76/76 pass, RLS 36/36 pass, `audit` 0 vulns, build 104 routes pass, Lighthouse Home 99 / PDP 98 (LCP 2430ms), 200 warm PDP reqs avg 2.51ms / p95 3.74ms / 0 DB queries, Playwright baseline 419/420 (1 fail on orphan manual row `slug="hello"`, verified root cause; `5/5` on `v5-finish-step8-gaps.spec.ts` after cleanup) |
| **Stage 1** | Core stability, caching, preview & security hardening | **DONE** | `a7250f1` | Added preview/token IP rate-limiting (`30/60s` -> `429 + Retry-After + no-store`), `/categories/%E0%A4%A` malformed-URL 404 guard, and direct `/products/preview/[slug]` live-product isolation; `tsc`, `lint`, `build-with-test-db.js`, `verify-no-test-bypass-in-build.js`, and 8/8 Stage 1 E2E tests pass |
| **Stage 2** | Image storage (`.local-media/` + R2 diagnostics), upload error UX & Bridal Lookbook PDF studio | **DONE** | `535962a` | Migration `2026120101_v5_lookbook_versions` (backup `D:\nava-db-backup\nava_gateb_test_pre_stage2.dump`, 2x scratch-tested, 37 RLS tables 100%); `.local-media/` dev/test adapter + `/api/media/*` route, mapped R2 errors, `client-upload.ts`, `SUPER_ADMIN` Test Storage Connection probe, `middlewareClientMaxBodySize: '20mb'`, and Lookbook PDF upload/history/restore; `tsc`, `lint`, `build-with-test-db.js` (107 routes), `verify-no-test-bypass-in-build.js`, and 18/18 Stage 2 E2E tests (`v5-stage2` 3/3, `v5-part2` 3/3, `v5-finish-step3` 2/2, `v5-part7` 2/2, `v3-lookbook-trust-contact` 3/3, `v3-ui-refinement` 5/5) pass |
| **Stage 3** | Business logic fixes (funnel %-helper, IST coupons, `Product.isTest`, bank readiness, placeholder contacts, reorder audit, Go-Live) | **DONE** | `897f981` | Migration `2026120102_v5_product_test_flag` (backup `D:\nava-db-backup\nava_gateb_test_pre_stage3.dump`, 2x scratch-tested, 37 RLS tables 100%); shared `formatPercentage` / `formatFunnelDropOffLabel` (`-0%` fixed), `Asia/Kolkata` coupon schedule conversion, `Product.isTest` toggle (OFF by default) + audited Mark/Unmark modal (409 guard on verified orders) + server-side test-order propagation & revenue exclusion, Bank Transfer completeness enforcement, smart placeholder contact validation (`example.com`/`1234567890` rejected without false positives on `latest@`), consolidated `COLLECTION_REORDERED` `reorderSessionId` audit, and expanded 14-check `/admin/readiness`; `tsc`, `lint`, `build-with-test-db.js`, `verify-no-test-bypass-in-build.js`, and 13/13 Stage 3 E2E tests pass |
| **Stage 4** | Owner daily UX (WhatsAppierge + templates, COGS quick-entry, sticky ProductForm + copy links, transactional Inventory + 409 lock, ARIA Global Search) | **DONE** | `2000c6b` | Migration `2026120103_v5_inventory_optimistic_version` (backup `D:\nava-db-backup\nava_gateb_test_pre_stage4.dump`, 2x scratch-tested, 37 RLS tables 100%); editable WhatsApp concierge templates in Settings + one-click `wa.me` actions on Orders/Enquiries, clickable `Cost missing` -> `/admin/products?missingCost=true` + COGS quick-entry with `PRODUCT_COGS_UPDATED` audit (RBAC-hidden for `CATALOG_EDITOR`), `ProductForm` 24h signed preview link & distinct `Save Draft`/`Update`/`Publish` sticky actions, transactional `-1`/`+1`/exact Inventory with `FOR UPDATE` + `409 Conflict` concurrent-session refresh, and `/api/admin/search` ARIA combobox (`/`, `Ctrl+K`, 250ms debounce, phone normalization, RBAC groups); `tsc`, `lint`, `build-with-test-db.js` (108 routes), `verify-no-test-bypass-in-build.js`, and 11/11 Stage 4 E2E tests pass |
| **Stage 5** | Versioned Payment & UPI Management Centre (Methods Manager, UPI lifecycle, snapshots, Reissue, Bank & COD enforcement) | **DONE** | `cbaaeac` | Migration `2026120104_v5_payment_config_versions` (backup `D:\nava-db-backup\nava_gateb_test_pre_stage5.dump`, 2x scratch-tested, 38 RLS tables 100%); `PaymentConfigService` (`DRAFT`->`PENDING_VERIFICATION`->`VERIFIED`->`ACTIVE`->`SUSPENDED`->`RETIRED`, step-up 5-min reauth + TOTP + typed destination confirmation + audit + owner alerts), server `sharp + jsQR` UPI QR payload decoder, ₹1 test QR generator, immutable `Order.paymentInstructionSnapshot` pinned across VPA rotations, audited `Reissue Payment Instructions` on `/admin/orders/[id]`, and `AdminPaymentConfigPanel` on `/admin/payments`; `jsqr` installed cleanly (0 prod vulns), `tsc`, `lint`, `build-with-test-db.js` (109 routes), `verify-no-test-bypass-in-build.js`, and 8/8 Stage 5 E2E tests pass |
| **Stage 6** | Marketing skills audit, OfferKit study, `.agents/product-marketing.md` & `docs/NAVA_MARKETING_STRATEGY.md` | **DONE** | `e1d2e36` | Audited 53 installed skills across `.agents/skills/` & `.agent/skills/marketingskills` (`5b2b400`), studied `offerkit/offerkit` validation/redemption/idempotency/ledger model via web research, inspected live `nava_gateb_test` catalog (`14` published non-test SKUs, ₹1,299–₹4,599, 7 categories, 4 collections), and authored `.agents/product-marketing.md` + `docs/NAVA_MARKETING_STRATEGY.md` |
| **Stage 7** | Campaign Hub, Extended Content Studio & Flexible Promotion Engine (18 types, minor units, snapshots, margin guardrails, simulator) | **DONE** | `2ab86cb` | Migration `2026120105_v5_campaigns_and_promotions` (backup `D:\nava-db-backup\nava_gateb_test_pre_stage7.dump`, 2x scratch-tested, 40 RLS tables 100%); `@nava/domain` 18 promo archetypes + real-COGS margin guardrail (77/77 domain tests), `CampaignService` + `/api/admin/campaigns/**` + UTM builder, atomic `CouponRedemption` ledger + `RELEASED` cancel reversal + checkout context/explanation UI, zero-consumption `/api/admin/promotions/simulate` + Simulator tab, and Content Studio Promotional Banner (`PromoBannerSpotlight`); `tsc`, `lint`, `build-with-test-db.js` (111 routes), `verify-no-test-bypass-in-build.js`, and 15/15 Stage 7 Playwright tests (`v5-stage7` 3/3, `v5-finish-step4` 4/4, `v5-finish-step8` 5/5, `v5-part3` 3/3) pass |
| **Stage 8** | Customer segments, Enquiries polish, Referrals ledger, BI Analytics & UTM attribution | **DONE** | `3386baf` | Migration `2026120106_v5_attribution_and_ad_spend` (backup `D:\nava-db-backup\nava_gateb_test_pre_stage8.dump`, 2x scratch-tested, 41 RLS tables 100%); `AdminCustomersClient` + `/api/admin/customers` live authorized segments (`VIP_HIGH_VALUE`, `REPEAT_BUYERS`, `NEW_FIRST_TIME`, `COD_ONLY`, `AT_RISK_LAPSED`) + audited CSV export + strict zero guest phone auto-linking, `OrderService` cancellation `WalletService.reverseOrderRewards` parity, non-PII `utm-attribution.ts` + `UtmCaptureTracker` persisted on `Order.firstTouchUtm`/`lastTouchUtm`, `/api/admin/analytics/ad-spend` + `AdminAttributionAdSpend` UI on `/admin`; `tsc`, `lint`, `build-with-test-db.js` (112 routes), `verify-no-test-bypass-in-build.js`, and 6/6 Stage 8 Playwright tests pass |
| **Stage 9** | Storefront integration, buying-experience review & UI/UX responsive visual polish (`docs/screenshots/v5-final/`) | **DONE** | `7ad9ff6` | Executed `e2e/v5-stage9-visual-ux-audit.spec.ts` (2/2 pass) across Home, Shop, PDP, Checkout, Track & 7 Admin routes at `1440px`, `1280px`, and `390px`; zero horizontal overflow, zero `undefined`/`NaN%`, visually inspected `docs/screenshots/v5-final/` captures |
| **Stage 10** | Full regression matrix, 3x consecutive suite runs (`seeded` + 2x `--no-seed`), security/RLS audit, `APPLY_TO_REAL_DB.md` restored-DB rehearsal, handover docs & `v5.0.0-rc1` tag | **DONE** | `ce453c7` .. `d756fdd` | Restored-DB rehearsal (`pre_stage2.dump` -> 6 migrations -> 41 RLS tables PASS); **3x consecutive full Playwright Chromium passes**: Run 1 (`seeded`: `436/436`, `9.9m`), Run 2 (`--no-seed`: `436/436`, `9.8m`), Run 3 (`--no-seed`: `436/436`, `9.9m`); `pnpm test` (`77` domain + `3` shared = `80/80`), `tsc` 0 err, `lint` 0 err, `pnpm audit --prod` 0 vulns, `verify-gateb-roles-and-rls.js` (41 RLS tables PASS), `build-with-test-db.js` (160 compiled route entries), `scan-client-bundles.js` (0 leaks / 208 bundles), `verify-no-test-bypass-in-build.js` PASS; 200-req warm PDP avg `10.62ms` / p95 `16.08ms` / 0 DB queries; 3x Mobile Lighthouse Home Perf median `94` / PDP median `81` |

---

- **Priority 2 Updated E2E Tests (Zero Weakened Assertions — Tab / Accordion Navigation Only):**
  1. `phase4-admin-analytics-and-settings.spec.ts`: Click `[data-testid="settings-tab-shipping"]` after checking default `Payments & UPI` tab before asserting the COD toggle.
  2. `promotions-and-settings.spec.ts`: Click `[data-testid="settings-tab-contact"]` and `[data-testid="settings-tab-shipping"]` before asserting Atelier Identity / Concierge / Cash on Delivery sections moved off the default UPI tab.
  3. `v2-security-and-payment-state.spec.ts`: Click focused tabs (`settings-tab-contact`, `settings-tab-gifting`, `settings-tab-shipping`) around settings inputs in Test 18e.
  4. `v3-privacy-retention.spec.ts`: Click `[data-testid="settings-tab-gifting"]` after navigation/reload before verifying retention days in Test 2.
  5. `v4-gifting-bulk-settings.spec.ts`: Click `[data-testid="settings-tab-gifting"]` before editing `admin-gifting-bulk-card`.
  6. `v5-part7-admin-ux.spec.ts`: Click `[data-testid="settings-tab-gifting"]` for swatch retention copy check and `[data-testid="settings-tab-contact"]` for `settings-store-status`.
  7. `v5-stage4-daily-ux.spec.ts`: Click `[data-testid="settings-tab-alerts"]` for WhatsApp templates (using unique `${hex}` string + restoring prior template in `finally` to avoid no-op diff save on `--no-seed`) and open `product-advanced-details-toggle` before clicking `copy-preview-link-btn`.
  8. `v5-finish-step3-product-form.spec.ts`: Open `product-advanced-details-toggle` when manually overriding `admin-product-slug` inside `Advanced Details`, then close it cleanly.
  9. `v5-finish-step8-gaps.spec.ts`: Switch `[data-testid="settings-tab-all"]` click -> `[data-testid="settings-tab-contact"]` for `settings-store-status`, and write screenshots via atomic temp-file + unlink + rename (`saveShotSafely`) to avoid Windows PNG file-lock errors.
  10. `v5-stage5-payment-config.spec.ts`: Capture the active `PaymentConfigVersion` before Test 2 so `finally` restores whichever version was previously `ACTIVE` cleanly across unseeded runs.

---

## Stage 10 — Final Certification, Pre-Flight Hardening & Changed Tests

- **App Hardening & Schema/Ops Rehearsal (`ce453c7`, `71b21a4`, `932e1e6`):**
  - Isolated `apps/web/lib/campaign-types.ts` from Prisma-importing `campaign-service.ts`, eliminating `/admin/promotions` client bundle bloat (`31.6 kB` -> `11 kB`) and ensuring `0` secret leaks across `208` client bundles (`scan-client-bundles.js`).
  - Resolved `OrderService` `P2024` connection-pool deadlock under `connection_limit=1` by fetching `PaymentConfigService.buildSnapshotForOrder` before opening `prisma.$transaction` (`apps/web/lib/order-service.ts`).
  - Added WCAG `htmlFor`/`id`/`aria-label` associations on `AdminAttributionAdSpend`, humanized copy strings (`admin-payment-config-panel.tsx`, `app/admin/readiness/page.tsx`), and fixed stale `/api/cart/validate` response overwrite races in `apps/web/lib/cart-context.tsx`.
  - Updated `docs/APPLY_TO_REAL_DB.md` (migrations 11–16 + staging rehearsal) and verified scratch-restored DB upgrade from `pre_stage2.dump` to `41` RLS-protected tables.
- **Updated E2E Tests (Zero Weakened Assertions — With Reasons):**
  1. `v3-catalog-sort-search.spec.ts` (`71b21a4`): Updated edit save button selector to `[data-testid="product-form-submit"]` after Stage 4 split `ProductForm` sticky buttons into `Save Draft` / `Update` / `Publish`.
  2. `v5-stage4-daily-ux.spec.ts` (`71b21a4`): Searched for seeded order `NAV-8821K9M4P7X2` in `/admin/orders` before clicking its `wa.me` button (handles >50 prior E2E orders pushing the seeded row off page 1).
  3. `v3-b2b-corporate-gifting.spec.ts` (`71b21a4`): Seeded and restored complete Bank Transfer details during quote test so NEFT quote acceptance passes Stage 3's bank-completeness guard (`3/3` pass).
  4. `v5-stage9-visual-ux-audit.spec.ts` (`932e1e6`) & `product-images-verification.spec.ts` (`abe2c1d`): Redirected transient E2E verification screenshot outputs to gitignored `apps/web/test-results/` while preserving committed `docs/screenshots/` baselines (`v5-stage9` / `PIR-2`), and adopted `saveScreenshotSafely` in `storefront-ui.spec.ts` (`d756fdd`) to prevent Windows file-lock (`UNKNOWN: open`) errors.
  5. `v5-finish-step2-layout-bell.spec.ts` (`2443616`): Replaced `- 27h` offset with `- 24h` (`86400000ms`) so the "Yesterday" notification grouping fixture reliably lands on Yesterday in IST between `00:00` and `03:00 IST`.
  6. `v5-part3-payments-and-cod.spec.ts`, `v5-part4-orders-and-fulfilment.spec.ts`, `v5-part5-owner-alerts.spec.ts`, `v5-stage7-campaigns-promotions.spec.ts`, `v5-stage8-crm-referrals-analytics.spec.ts` (`18f882c`), `v5-stage5-payment-config.spec.ts`, `v5-closeout-step2.spec.ts` (`d756fdd`): Excluded shared `var-1-26` (asserted at `availableQty: 8` by `cart-validation.spec.ts` `E.8`) and restored mutated variant `InventoryItem` counts in `finally` blocks so unseeded (`--no-seed`) multi-pass runs remain strictly idempotent.

---

## Stage 0 — Initial Repository Condition & Baseline Evidence

- **Git state at start:** Clean working tree on `feat/nava-v2` at `f84a006`, ahead of prior `pre-v5-*` tags, with `D:\nava-db-backup\` verified and available.
- **Database baseline (`nava_gateb_test`):** 21 migrations applied, 36 tables with PostgreSQL RLS (`nava_app_all`), least-privilege `nava_app` vs `nava_migrator` vs `anon`/`authenticated` verified.
- **Static & Unit Gate Baseline:**
  - `pnpm --filter @nava/web exec tsc --noEmit`: Pass (0 errors)
  - `pnpm --filter @nava/web lint`: Pass (0 errors/warnings)
  - `pnpm test` (`@nava/shared` + `@nava/domain`): Pass (3 + 73 = 76 tests passed)
  - `node scripts/verify-gateb-roles-and-rls.js`: Pass (36 tables, 100%)
  - `pnpm audit --prod`: Pass (`No known vulnerabilities found`)
  - `node scripts/build-with-test-db.js`: Pass (104 static/ISR/dynamic routes)
  - `node scripts/verify-no-test-bypass-in-build.js`: Pass
- **E2E Baseline (`node scripts/run-e2e-suite.js "e2e"`):**
  - Result: **419 passed, 1 failed (9.7m)** across 420 Chromium tests.
  - Exact failure: `v5-finish-step8-gaps.spec.ts:386` Test 5 (`[data-testid="bulk-margin-warning"]` not visible).
  - Diagnosed root cause: An unreferenced manual draft leftover in `nava_gateb_test` (`name: "demo set"`, `slug: "hello"`, `pricePaise: 10000`, `costPricePaise: 500`, 95% margin, created during earlier manual testing without `zz-test-` prefix) elevated `avgProductMarginPct` to `67.5%`, preventing `58%` bulk discount from triggering the warning.
- **Performance & Query Baseline (Part 2C):**
  - **200-request warm PDP benchmark** (`/products/ruby-jadau-bridal-chuda` under `next start`):
    - Cold MISS: `52.79 ms` (`X-Catalog-Guard-DB-Queries: 1`)
    - Warm HIT (200 requests): `avgMs = 2.51 ms`, `p95Ms = 3.74 ms`, `p99Ms = 5.61 ms`, `minMs = 1.64 ms`, `maxMs = 6.88 ms`, **0 middleware DB queries** across all 200 warm requests.
  - **3-run Mobile Lighthouse Baseline** (`scripts/run-lighthouse-mobile.js`):
    - Home (`/`): Median Perf **99**, A11y **98**, BP **100**, SEO **100**, FCP **961 ms**, LCP **961 ms**, TBT **98 ms**, CLS **0**.
    - Product (`/products/ruby-jadau-bridal-chuda`): Median Perf **98**, A11y **100**, BP **100**, SEO **100**, FCP **991 ms**, LCP **2430 ms**, TBT **28 ms**, CLS **0**.

### Photo Upload Diagnosis (Stage 0 Observation)
Inspected `apps/web/lib/image-storage.ts`, `apps/web/app/api/admin/media/upload/route.ts`, `apps/web/components/admin/product-form.tsx`, and `scripts/start-test-server.js`:
1. `image-storage.ts` currently only supports S3/R2 OR an in-memory `TestMockImageStorageAdapter` gated on `NODE_ENV !== 'development' && isIsolatedTestGate() && ALLOW_TEST_MOCK_STORAGE === 'true'`.
2. In standard local development (`pnpm dev` or `start-test-server.js`) without Cloudflare R2 credentials, `getImageStorageAdapter()` throws `StorageNotConfiguredError` (HTTP 503), and `TestMockImageStorageAdapter` returns non-resolvable `https://media.test-gate.navacreations.local/...` URLs rather than serving real processed WebP images on disk.
3. This will be resolved in Stage 2 with a dedicated non-production `.local-media/` filesystem adapter, validated `/api/media/[...key]` serving route, mapped S3/R2 error messages, `SUPER_ADMIN` Test Storage Connection check, and Bridal Lookbook PDF studio management.


---

### Checkout Payment De-Slop, Order Security Hardening & Gateway Contract — Updated Existing Tests
Zero assertions were weakened; edits reflect canonical single `NAV-` UPI notes, honest unpaid order status headers, removed duplicate accordion, fail-closed `401`/`403` security responses, and 2-step `/track` OTP verification:
1. `packages/domain/tests/upi-uri.test.ts`, `apps/web/e2e/commerce-foundation.spec.ts`, `apps/web/e2e/payment-integration.spec.ts`, `apps/web/e2e/v3-real-upi-config.spec.ts`, `apps/web/e2e/v5-phase1-upi-hardening.spec.ts`: Updated expected `orderReferenceTag` / `tn` from `NAVA-NAV-...` (or `NAVA-ORD-...`) to single `NAV-...` prefix.
2. `apps/web/e2e/customer-account-journeys.spec.ts`, `apps/web/e2e/demo-catalog-and-upi-checkout.spec.ts`, `apps/web/e2e/multi-cart-wallet-and-direct-upi.spec.ts`, `apps/web/e2e/stage2-prelaunch-upi-order-certification.spec.ts`, `apps/web/e2e/v2-security-and-payment-state.spec.ts` (Test 2), `apps/web/e2e/v3-b2b-corporate-gifting.spec.ts`: Updated order-number extraction from unpaid `h1` (`Complete Payment to Confirm Order`) to `[data-testid="order-number-value"]`.
3. `apps/web/e2e/v3-payment-declutter-timer.spec.ts` & `apps/web/e2e/v2-security-and-payment-state.spec.ts` (line 759): Replaced deleted `<details data-testid="payment-details-toggle">` expectation with `toHaveCount(0)` + visible `[data-testid="payment-note-value"]`.
4. `apps/web/e2e/orders-checkout.spec.ts` (`ORD-06`) & `apps/web/e2e/security-remediation.spec.ts` (`SEC.19`, `SEC.25`, `SEC.26`, `SEC.28`): Upgraded unauthenticated / invalid-token assertions from `404` to fail-closed `401` / `[401, 403]` with zero PII leakage (`addressLine1`/`phone`).
5. `apps/web/e2e/upi-notifications-and-parallel-tracking.spec.ts` (Tests 3 & 5): Updated `/track` tests from single-step contact match to 2-step `ORDER_TRACK` OTP verification and redacted tracking assertions (no invoice link or raw phone).
6. `apps/web/e2e/gate-2-remediation.spec.ts` (`ENG-04.4`): Used isolated per-customer request contexts for `Norm User 1..5C` so 7 distinct test users do not share one `nava_checkout_sid` session cookie under the 3-hold anti-hoarding guard.
7. `apps/web/e2e/v5-admin-ux-and-upi-sync.spec.ts` (Test 2): Updated post-create URL regex `(?!new$)` so Playwright waits for actual `/admin/products/<uuid>` redirect instead of matching `/admin/products/new`.

---

### Mobile UPI Redirects & Multi-Channel Transactional Notifications — Execution Summary & Tests
- **Part 1 (Commit `5b6737f`):** Added `buildUpiAppIntentUrls` (`tez://upi/pay`, `phonepe://pay`, `paytmmp://pay`, `upi://pay`) with single-pass RFC 3986 `%20` encoding and single `NAV-` note, rendered mobile-only launchers and fallback copy on `<768px` (`md:hidden`), simplified payment card to 3 warm steps + friendly UTR copy, and placed `Shipping Destination` in the right-hand desktop column below `Order Breakdown`.
- **Part 2 (`2026121402_v5_notification_deliveries`):** Backed up `nava_gateb_test` (`D:\nava-db-backup\nava_gateb_test_pre_2026121402.dump`), rehearsed forward + rollback twice on isolated `nava_scratch_test`, verified 43 RLS policies (`nava_app_all`, `anon`/`authenticated` denied), and built `NotificationService` across Email (Resend / `nodemailer` SMTP), Meta WhatsApp Cloud API + ₹0 1-tap `wa.me` quick-send, and India TRAI DLT SMS (`MSG91`/`FAST2SMS`/`GENERIC_DLT`).
- **Honest Delivery & Zero-Secret Semantics:** Unconfigured providers always log `SKIPPED_UNCONFIGURED` (never fake `SENT`); UTR references mask as `••••••••1234`; guest capability tokens and `?token=` params are never embedded in any template, email, SMS, or WhatsApp preview (`/track?order=<ORDER_NUMBER>` with OTP verification used instead).
- **Changed Tests Policy:** No assertions or timeouts were weakened. One hydration-timing race in `apps/web/e2e/v5-phase1-upi-hardening.spec.ts` line 123 was fixed by waiting for `{ waitUntil: 'load' }` (instead of `'domcontentloaded'`) before clicking `open-create-payment-version-btn` so client React event handlers are attached on multi-version `/admin/payments` under `--no-seed`. Backwards-compatible `ORDER_NOTIFICATION` audit mirroring in `persistDelivery` preserves `e2e/upi-notifications-and-parallel-tracking.spec.ts` unchanged; added new domain unit suite `packages/domain/tests/notification-templates.test.ts` (4 tests) and Chromium E2E suite `apps/web/e2e/v5-upi-redirects-and-notifications.spec.ts` (3 tests) plus PII-clean screenshots under `docs/screenshots/v5-payment-notifications/`.


---

### Customer Portal, Saved Bangle Size Profiles & Mobile Storefront (Phases 2–5 Final Summary)
- **Phase 2 Commit (`a41abef`):** Applied migration `2026121403_v5_customer_portal_wishlist_size_profiles` (`D:\nava-db-backup\nava_gateb_test_pre_2026121403.dump`, scratch-tested twice forward/RLS/rollback on `nava_scratch_test`, 45 RLS tables verified), hardened `resolveSafeRedirectUrl` + password reset session revocation + verified-only guest claim, added `@nava/domain` canonical Indian bangle sizing (`2.2`–`2.14`, strict `"2.10"` string fidelity, zero silent swaps), launched unified `/account` + 7 dedicated sub-pages (`/orders`, `/size-profiles`, `/wishlist`, `/addresses`, `/enquiries`, `/rewards`, `/profile`), removed hardcoded `'₹150.00'` fallback, and upgraded `Header` with customer first name, Account menu, and live Wishlist/Bag counters.
- **Phase 3 Commit (`20effb9` + final polish):** Upgraded `ProductDetailView` (saved size profile picker + unavailable warning, wishlist toggle, single gallery dots, zoom), `BangleSizeGuideModal` (`2.2`–`2.14`, `Existing Bangle` + `Folded Hand`), `ShopFiltersClient` (mobile slide-up sheet + 7 bangle sizes), `CartDrawer` (dynamic `/api/settings` free-shipping bar + coupon box), `CheckoutPage` (collapsible mobile summary + inline `"+ Add New Address"` + `>=16px` mobile inputs), `Header` desktop flex spacing, and `Footer` live Studio Settings binding.
- **Phase 4–5 Verification Gates (All Verified After Final Code Edit):**
  - `pnpm test`: **96 passed** (`@nava/domain`: 15 files / 93 tests incl. `bangle-sizing.test.ts`; `@nava/shared`: 1 file / 3 tests).
  - `pnpm --filter @nava/web exec tsc --noEmit`: **0 errors**.
  - `pnpm --filter @nava/web lint`: **0 errors, 0 warnings**.
  - `pnpm audit --prod`: **No known vulnerabilities found**.
  - `node scripts/verify-gateb-roles-and-rls.js`: **45 RLS tables verified (100% pass; `anon`/`authenticated` strictly denied)**.
  - `node scripts/run-gateb-postgres-real-tests.js`: **11/11 PostgreSQL integration tests passed**.
  - `node scripts/build-with-test-db.js`: **Pass (122 compiled routes)**.
  - `node scripts/scan-client-bundles.js`: **0 secret leaks across 232 client bundles**.
  - `node scripts/verify-no-test-bypass-in-build.js`: **Pass** (extended cleanly to inspect webpack-extracted shared server chunks alongside compiled route entrypoints).
  - **Full Playwright Chromium Suite (`e2e --workers=1`, back-to-back):**
    - Run 1 (seeded): **452 passed (13.6m), 0 failed, 0 skipped**.
    - Run 2 (consecutive `--no-seed`): **452 passed (12.8m), 0 failed, 0 skipped**.
  - **Screenshots Captured & Inspected:** 8 PII-clean responsive PNGs under `docs/screenshots/v5-customer-mobile/` (`1440px`, `768px`, `390px`).
- **Changed Existing Test List (Zero Weakening):**
  1. `apps/web/e2e/v5-admin-ux-and-upi-sync.spec.ts` (line 362): Added `await expect(page.getByTestId('product-advanced-details-toggle')).toHaveCount(1, { timeout: 15000 })` right before `toHaveAttribute` so Playwright waits for the App Router `/admin/products/new` -> `/admin/products/[id]` DOM transition to unmount the exiting route node before reading `aria-expanded`.
  - All other existing E2E specs (including `customer-account-journeys`, `stage2-prelaunch-upi-order-certification`, `v2-security-and-payment-state`, `v4-login-studio-access`, `v5-finish-step7-http-cache-lighthouse`) ran and passed **unmodified**.

---

### Part A — Immutable PDF Order Receipt, Gift Slip & Tax-Compliant Snapshots (Complete)
- **Migration & Backup:** `2026122201_v5_order_documents_and_invoice_sequences` (`D:\nava-db-backup\nava_gateb_test_pre_2026122201.dump`, `9,571,264` bytes / `473` TOC lines; scratch-tested forward + RLS + rollback twice on `nava_scratch_test`; **47 RLS tables verified**, `anon`/`authenticated` strictly denied).
- **Dependencies & Fonts:** Installed `pdf-lib@^1.17.1` and `fontkit` (`v2`, replacing `@pdf-lib/fontkit@1.1.1` which threw `regeneratorRuntime is not defined` during Indic glyph shaping); bundled SIL-OFL Noto Sans TTFs (`NotoSans-Regular.ttf`, `NotoSans-Bold.ttf`, `NotoSansKannada-Regular.ttf`, `NotoSansDevanagari-Regular.ttf`, `OFL.txt`) under `apps/web/assets/fonts/` with `outputFileTracingIncludes` in `apps/web/next.config.mjs`. Set `core-js: false` in `pnpm-workspace.yaml` `allowBuilds`.
- **Verification Gates (Observed Outputs):**
  - `pnpm test`: **96 passed** (`@nava/domain`: 15 files / 93 tests; `@nava/shared`: 1 file / 3 tests).
  - `pnpm --filter @nava/web exec tsc --noEmit`: **0 errors**.
  - `pnpm --filter @nava/web lint`: **0 errors, 0 warnings**.
  - `pnpm audit --prod`: **No known vulnerabilities found**.
  - `node scripts/verify-gateb-roles-and-rls.js`: **47 RLS policies verified (100% pass)**.
  - `node scripts/run-gateb-postgres-real-tests.js`: **11/11 passed**.
  - `node scripts/build-with-test-db.js`: **Pass (`126/126` compiled routes)**.
  - `node scripts/scan-client-bundles.js`: **0 secret leaks across 232 client bundles**.
  - `node scripts/verify-no-test-bypass-in-build.js`: **Pass**.
  - **Playwright Chromium Suite (`e2e --workers=1`, 454 tests):**
    - Focused `v5-pdf-receipt-and-snapshot.spec.ts`: **2/2 passed** (`--no-seed`, 7.1s).
    - Full run 1 (seeded, before `v4-admin-mobile` cleanup update): **453/454 passed** (`v4-admin-mobile.spec.ts:213` hit `order_documents_order_id_fkey` `ON DELETE RESTRICT` during `finally` cleanup — fixed by deleting child `orderDocument` rows first).
    - Full run 2 (seeded, after cleanup fix, before switching `v5-pdf-receipt-and-snapshot` off `var-1-26`): **454/454 passed (10.2m)**.
    - Full run 3 (`--no-seed`, caught `var-1-26` stock decrement): **453/454 passed** (`cart-validation.spec.ts:171` expected `8`, got `7` — switched `v5-pdf-receipt-and-snapshot` to `var-1-24` + explicit `afterAll` stock restore).
    - Full run 4 (seeded, after `var-1-24` fix): **453/454 passed** (`v5-part1-security-and-accounts.spec.ts:165` transient hydration race on `Full Name` input; immediately passed **3/3** on rerun in 6.5s).
    - Full run 5 (consecutive `--no-seed`): **454/454 passed (14.1m), 0 failed, 0 skipped**.
- **Changed Existing Tests (Zero Weakening):**
  1. `apps/web/e2e/helpers/cleanup.ts`, `scripts/cleanup-test-data.js`, `scripts/seed-test-database.js`: Delete `order_documents` child rows (credit notes first) before `order.deleteMany` to respect intentional `ON DELETE RESTRICT` FK.
  2. `apps/web/e2e/v4-admin-mobile.spec.ts` (`finally` block, line 209): Delete `order_documents` child rows before `order.deleteMany` (zero assertions changed).
- **Scope Boundary:** Part A ONLY. Part B (Outbox/Retries) and Part C (Telegram/Owner Alerts) have NOT been started.

### Part B — Transactional Outbox, Retries, Stale Suppression, PDF Attachments, Bounce Webhook & Email OTP (Complete)
- **Migration & Backup:** `2026122202_v5_outbox_bounces_worker_heartbeat` (`D:\nava-db-backup\nava_gateb_test_pre_2026122202.dump`, `10,191,019` bytes / `495` TOC lines; scratch-tested forward + RLS + rollback twice on `nava_scratch_test`; 33 migrations applied; **49 RLS tables verified**, `anon`/`authenticated` strictly denied).
- **Verified R2 / S3 Storage Env Vars (`apps/web/lib/image-storage.ts:44`, `apps/web/lib/env-validator.ts:189`):** `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `MEDIA_PUBLIC_BASE_URL` (all 5 required together in production; no `R2_*` or `CLOUDINARY_*` vars used).
- **Verification Gates (Observed Outputs):**
  - `pnpm test`: **101 passed** (`@nava/domain`: 16 files / 98 tests incl. `outbox.test.ts` with stale-suppression edge cases; `@nava/shared`: 1 file / 3 tests).
  - `pnpm --filter @nava/web exec tsc --noEmit`: **0 errors**.
  - `pnpm --filter @nava/web lint`: **0 errors, 0 warnings**.
  - `pnpm audit --prod`: **No known vulnerabilities found**.
  - `node scripts/verify-gateb-roles-and-rls.js`: **49/49 RLS tables verified (100% pass)**.
  - `node scripts/run-gateb-postgres-real-tests.js`: **11/11 passed**.
  - `node scripts/build-with-test-db.js`: **Pass (`124/124` generated static pages; clean build with zero test bypasses)**.
  - `node scripts/scan-client-bundles.js`: **0 secret leaks across 235 client bundles**.
  - `node scripts/verify-no-test-bypass-in-build.js`: **Pass** (including `ALLOW_TEST_NOTIFICATION_CAPTURE` production error guard check).
  - **Playwright Chromium Suite (`e2e --workers=1`, 456 tests):**
    - Focused `v5-outbox-retries-bounces-otp.spec.ts`: **2/2 passed (5.1s)**; `v5-upi-redirects-and-notifications.spec.ts`: **3/3 passed**; `payment-integration.spec.ts`: **17/17 passed** (after fixing `evaluateStaleSuppression` for unpaid `AWAITING_PAYMENT_VERIFICATION` + `awaiting_payment`, `inferEventForOrder` + `TEST_CAPTURED` resend message, and excluding `SUPPRESSED_STALE` from the bounce notice query on `/orders/[orderNumber]`).
    - Full run 1 (seeded, prior to `v5-pdf-receipt-and-snapshot` copy update): **455/456 passed (12.7m)** — line 587 expected `'Your receipt is ready.'` while Part B displays `'Your receipt is ready and will be sent to your email.'` for orders with a valid non-bounced email.
    - Full run 2 (seeded): **456/456 passed (10.6m), 0 failed, 0 skipped**.
    - Full run 3 (consecutive `--no-seed`): **456/456 passed (12.9m), 0 failed, 0 skipped**.
- **Changed Existing Tests (With Exact Reasons, Zero Weakening):**
  1. `apps/web/e2e/v5-upi-redirects-and-notifications.spec.ts`: Added `expect.poll` waits for async Next.js 15 `after()` outbox flush completion; tightened status assertions to exact `TEST_CAPTURED` (never `SENT`) under forced isolated test capture (`ALLOW_TEST_NOTIFICATION_CAPTURE=true`); updated Admin Order Notifications card assertion to `'Captured (Test)'` and resend feedback to `'Captured safely in isolated test mode'` (while `/admin/settings?tab=alerts` continues asserting `'Not Configured'`).
  2. `apps/web/e2e/v5-pdf-receipt-and-snapshot.spec.ts` (line 587): Updated expectation from `'Your receipt is ready.'` to `'Your receipt is ready and will be sent to your email.'` because the test order carries a valid non-bounced customer email (Part B conditional email notice).
- **Known Non-Blocking Test Log Note:** `v5-stage7-campaigns-promotions.spec.ts` Test 2 logged one non-blocking `notification_deliveries_order_id_fkey` warning when cleaning up its test order immediately while `after()` finished flushing; test passed cleanly.
- **Scope Boundary:** Part B ONLY. Part C (Telegram bot channel, owner alert tiers, dashboard owner-alert UI) has NOT been started.

### Part C — Zero-PII Telegram Owner Alerts, Delivery Health & Test-Alert Controls (Complete — Final v5.0 Sprint)
- **Schema & RLS:** Zero schema migrations required; existing `admin_notifications` and `notification_deliveries` (`recipientType: 'OWNER'`) reused directly. **49/49 RLS tables verified** (`anon` and `authenticated` strictly denied).
- **Security & Privacy:** Strictly zero customer PII (no full name, phone number, street address, raw UTR/RRN, guest tokens, or `wa.me` links) in Telegram messages or owner alert emails; deep links point to `/admin/payments` or `/admin/orders/[id]` and flow cleanly through `sanitizeRedirectPath`; `ALLOW_TEST_NOTIFICATION_CAPTURE=true` forces safe `TEST_CAPTURED` transport (never contacts `api.telegram.org` or SMTP/Resend); `scripts/verify-no-test-bypass-in-build.js` scans `.next/` for literal Telegram bot tokens.
- **Verification Gates (Observed Outputs):**
  - `pnpm test`: **106 passed** (`@nava/domain`: 17 files / 103 tests incl. `owner-alerts.test.ts` 5/5; `@nava/shared`: 1 file / 3 tests).
  - `pnpm --filter @nava/web exec tsc --noEmit`: **0 errors**.
  - `pnpm --filter @nava/web lint`: **0 errors, 0 warnings**.
  - `pnpm audit --prod`: **No known vulnerabilities found**.
  - `node scripts/verify-gateb-roles-and-rls.js`: **ALL ASSERTIONS PASSED (100%, 49 RLS tables)**.
  - `node scripts/run-gateb-postgres-real-tests.js`: **11/11 passed**.
  - `node scripts/build-with-test-db.js`: **Pass (`129/129` static pages generated)**.
  - `node scripts/scan-client-bundles.js`: **0 secret leaks across 236 client bundles**.
  - `node scripts/verify-no-test-bypass-in-build.js`: **Pass** (including literal Telegram bot token pattern check).
  - **Playwright Chromium Suite (`e2e --workers=1`, 458 tests):**
    - Focused `v5-owner-telegram-and-delivery-health.spec.ts`: **2/2 passed**; `v5-upi-redirects-and-notifications.spec.ts`: **3/3 passed**; `v5-finish-step2-layout-bell.spec.ts`: **3/3 passed**.
    - Full run 1 (seeded, prior to scoping `account-profile-page` and bell pagination loop): **456/458 passed (13.7m)**.
    - Full run 2 (seeded, hit 1 transient checkout phone-prefill race in `upi-notifications-and-parallel-tracking.spec.ts:115`): **453/458 passed (4 did not run, 14.0m)**.
    - Full run 3 (clean seeded): **458/458 passed (13.8m), 0 failed, 0 skipped, zero `P2003` warnings**.
    - Full run 4 (consecutive `--no-seed`): **458/458 passed (15.5m), 0 failed, 0 skipped, zero `P2003` warnings**.
- **Changed Existing Tests (With Exact Reasons, Zero Weakening):**
  1. `apps/web/e2e/v5-upi-redirects-and-notifications.spec.ts`: Filtered `ORDER_CREATED_UPI_PENDING` and `CANCELLATION_REQUESTED` `notificationDelivery` queries by `recipientType: 'CUSTOMER'` because Part C now also inserts `OWNER` alert rows (`TELEGRAM` + `EMAIL`) for those events.
  2. `apps/web/e2e/v5-customer-portal-and-mobile.spec.ts` (line 464): Scoped `account-profile-page` visibility assertion to `page.getByRole('main')` to avoid matching a transient Next.js 15 hidden streaming node.
  3. `apps/web/e2e/v5-finish-step2-layout-bell.spec.ts` (line 239): Preserved `initialCount === 15` and `> 15` after first `Load more` click, and deterministically clicked `Load more` (up to 4 additional pages) until `Yesterday` entered view, because Part C's real order/enquiry/review alerts from earlier E2E tests now legitimately populate `Today` items in the bell.
- **Screenshots (Visually Inspected, Zero PII):**
  - `docs/screenshots/v5-owner-alerts/admin-dashboard-delivery-health-1440px.png`
  - `docs/screenshots/v5-owner-alerts/admin-dashboard-delivery-health-390px.png`
  - `docs/screenshots/v5-owner-alerts/admin-settings-telegram-alerts-1440px.png`
- **Remaining Pre-Launch Manual Steps (Owner Action Required):**
  1. Apply all migrations to production DB (after external backup + staging rehearsal per `docs/APPLY_TO_REAL_DB.md`).
  2. Configure real production env vars: Cloudflare R2 (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `MEDIA_PUBLIC_BASE_URL`), Email (`RESEND_API_KEY` or `BREVO_API_KEY` or `SMTP_*`, `EMAIL_FROM`, webhook secret), optional DLT SMS / Meta WhatsApp Cloud, and Telegram (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` via `@BotFather`).
  3. Set up external 1–5 min cron calling `POST /api/cron/process-notifications` with `Authorization: Bearer <CRON_SECRET>` and daily 09:00 IST cron for `/api/cron/daily-summary`.
  4. Complete physical-device ₹1 UPI test on GPay, PhonePe, Paytm, and BHIM using the real bank-verified studio VPA, then click **Send Test Email Alert** and **Send Test Telegram Alert** in `/admin/settings?tab=alerts`.
  5. Confirm GST/CA sign-off before toggling `taxInvoiceCaConfirmed` / `"Tax Invoice"` title.
- **Deferred v5.1 Roadmap Items:** Interactive "Connect my Telegram" inbound bot webhook, 15-minute alert batching digest, and 30-minute urgent-payment escalation scheduler.

### Pre-RC2 Hardening Pass (Complete — 2 Commits on `feat/nava-v2`, Zero Schema Migrations)
- **Commit 1 — Secret Hygiene (`9d72074`):**
  - Removed hardcoded DB URL literals from 6 scripts (referenced by `file:line` only; zero values printed): `scripts/bootstrap-admin.js:44` (obsolete `nava_prototype_dev` tooling, converted to env-only), `scripts/demonstrate-persistence.js:15` (obsolete `nava_prototype_dev` tooling, converted to env-only + `test-db-guard`), `scripts/inspect-product-images.js:6`, `scripts/seed-prototype-database.js:15` (obsolete `nava_prototype_dev` tooling, converted to env-only + `test-db-guard`), `scripts/verify-db-integrity.js:5`, and `scripts/verify-gateb-untouched.js:7` (read-only on `nava_gateb_test`, `DIRECT_URL` env/dotenv only).
  - Added `scripts/verify-no-hardcoded-secrets.js` (wired into root `package.json` `test` script and `.github/workflows/ci.yml`), printing `file:line [rule]` only; mutation check against a fake 64-hex credential in `docs/CHANGELOG_V2.md` failed (`exit 1`) and passed after `git checkout`.
  - Updated `docs/gate-2/ENVIRONMENT_AND_SECRETS.md`.
  - Fixed self-match on `scripts/verify-no-hardcoded-secrets.js:107` (literal dummy Resend allowlist string constructed via concatenation) in Commit 2 to preserve linear history and 2-commit discipline.
- **Commit 2 — Pre-RC2 Hardening (`feat/nava-v2` HEAD, msg: `fix: harden owner alert sweep phone hydration telegram redaction and font fallback`):**
  - **Owner-alert reconciliation sweep** (`apps/web/lib/owner-alerts-service.ts`, `apps/web/app/api/cron/process-notifications/route.ts`, `apps/web/lib/order-service.ts`, `apps/web/app/api/enquiries/route.ts`): `reconcileMissingOwnerAlerts()` scans actively pending orders and `NEW` non-test enquiries aged `>2m` and `<24h` (`createdAt: 'desc'`, `scanLimit = Math.max(limit * 4, 100)` with early break at `limit` so already-reconciled rows cannot starve newer missed alerts), using unified deterministic keys (`OWNER:<event>:<orderId>:<paymentId>:<utrSuffix>`, `OWNER:NEW_ENQUIRY:<enquiryNumber>`).
  - **Strict Indian phone normalization & checkout hydration guard** (`packages/domain/src/contact/indian-phone.ts`, `apps/web/lib/format-utils.ts`, `apps/web/lib/customer-portal-service.ts`, `apps/web/lib/order-service.ts`, `apps/web/app/api/enquiries/route.ts`, `apps/web/app/checkout/page.tsx`): `normalizeIndianPhoneStrict` rejects doubled/invalid digits and keeps `9111111111` intact; `dirtyFieldsRef` prevents draft/profile/default-address hydration from overwriting user-typed digits; fixed `isPlaceholderContactPhone` in `format-utils.ts` to inspect raw 10-digit body so dummy patterns like `1234567890` / `0000000000` still return `true`.
  - **Complete Telegram secret/URL redaction** (`packages/domain/src/notifications/owner-alerts.ts`, `apps/web/lib/owner-alerts-service.ts`): `redactTelegramSecrets` walks `Error.message` + nested `Error.cause` (depth 4) and strips configured token, `api.telegram.org/bot...` URLs, and bot-token patterns across logs, DB columns, return values, and `/admin` Delivery Health card.
  - **Quiet hours retention** (`apps/web/lib/owner-alerts-service.ts`, `apps/web/app/api/cron/daily-summary/route.ts`, `docs/NOTIFICATION_SETUP.md`): `NORMAL` alerts stay on Admin Bell and persist honest `QUEUED_QUIET_HOURS` rows surfaced in `buildDailySummary(now)` (`quietHoursHeldAlerts` + `quietHoursAlertTitles`).
  - **Read-time 10-minute hold expiry & PDF font fallback/tracing** (`apps/web/lib/order-service.ts`, `apps/web/lib/order-pdf-generator.ts`, `apps/web/next.config.mjs`): `OrderService.getOrder` computes `'expired'` before cron runs without blocking Late (Post-Hold) UTR review; regional Kannada/Devanagari TTFs load lazily and fall back cleanly to Latin with redacted warning; `outputFileTracingIncludes` covers all 10 PDF-building routes: `/api/orders/[orderNumber]/invoice`, `/api/cron/process-notifications`, `/api/admin/orders/[id]/verify-payment`, `/api/admin/orders/[id]/cod-remittance`, `/api/admin/orders/[id]/resend-notification`, `/api/admin/orders/[id]`, `/api/admin/orders/[id]/refund`, `/api/orders/[orderNumber]/cancel`, `/api/orders/[orderNumber]/cancel-request`, `/api/orders/[orderNumber]/contact-email`.
  - **Bell/test cleanup hygiene** (`apps/web/e2e/helpers/cleanup.ts`, `scripts/cleanup-test-data.js`): `cleanupTestOrders` and `cleanup-test-data.js` also delete referencing `notificationDelivery` and `adminNotification` rows.
- **Verification Gates (Observed Outputs):**
  - `node scripts/verify-no-hardcoded-secrets.js`: **PASS (`1324` tracked files clean)**.
  - `pnpm test`: **110 passed** (`@nava/domain`: 18 files / 107 tests incl. `indian-phone.test.ts` 3/3 and `owner-alerts.test.ts` 6/6; `@nava/shared`: 1 file / 3 tests).
  - `pnpm --filter @nava/web exec tsc --noEmit`: **0 errors**.
  - `pnpm --filter @nava/web lint`: **0 errors, 0 warnings**.
  - `pnpm audit --prod`: **No known vulnerabilities found**.
  - `node scripts/verify-gateb-roles-and-rls.js`: **ALL ASSERTIONS PASSED (100%, 49 RLS tables)**.
  - `node scripts/run-gateb-postgres-real-tests.js`: **11/11 passed**.
  - `node scripts/build-with-test-db.js`: **PASS (`125/125` static pages generated)**.
  - `node scripts/scan-client-bundles.js`: **0 secret leaks across 236 client bundles**.
  - `node scripts/verify-no-test-bypass-in-build.js`: **PASS**.
  - **`.nft.json` Font Tracing:** **10/10** PDF routes trace all **5/5** font files (`NotoSans-Bold.ttf`, `NotoSans-Regular.ttf`, `NotoSansDevanagari-Regular.ttf`, `NotoSansKannada-Regular.ttf`, `OFL.txt`, 2,085–2,086 files traced per route).
  - **Playwright Chromium Suite (`e2e --workers=1`, 463 tests):**
    - Earlier focused run (`task-42789`): 16 passed, 5 failed (strict phone message/format in `enquiries-integration`, leaked enquiries polluting bell/rate-limit, `422` vs `400` in new hardening spec).
    - Re-run of 5 focused specs (`task-42841`): **24/24 passed (46.1s)**.
    - Earlier full run 1 (`task-42846`): 455 passed, 4 failed, 4 did not run (exposed `isPlaceholderContactPhone('1234567890')` regression, `CJ-6` strict-mode transient streaming node, and prior-suite `AdminNotification` spillover into `step2-layout-bell` / `pre-rc2-hardening` Test 1).
    - Re-run of 4 fixed specs (`task-42886`): **20/20 passed (1.1m)**.
    - **Final Run 1/3 (seeded, `task-42891`):** **463/463 passed (18.5m), 0 failed, 0 skipped**.
    - **Final Run 2/3 (`--no-seed`, `task-42900`):** **463/463 passed (18.6m), 0 failed, 0 skipped**.
    - **Final Run 3/3 (consecutive `--no-seed`, `task-42909`):** **463/463 passed (18.5m), 0 failed, 0 skipped**.
- **Modified Existing Tests (With Exact Reasons, Zero Weakening):**
  1. `apps/web/e2e/v5-owner-telegram-and-delivery-health.spec.ts`: Updated `utrEventKey` query to unified `OWNER:UTR_SUBMITTED:...` format shared between `submitCustomerUtr` and `reconcileMissingOwnerAlerts`.
  2. `apps/web/e2e/enquiries-integration.spec.ts`: Updated `E.5` error text check to `'valid 10-digit Indian mobile number'` and `E.11` phone check to normalized `'9845077112'` plus explicit `https://wa.me/919845077112` link check; added `afterAll` cleanup for test enquiries and their `adminNotification` / `notificationDelivery` rows.
  3. `apps/web/e2e/v3-lookbook-trust-contact.spec.ts`: Added `afterAll` cleanup for the 20 `'Burst Patron '` rate-limit test enquiries and their `adminNotification` / `notificationDelivery` rows.
  4. `apps/web/e2e/v5-finish-step2-layout-bell.spec.ts`: Replaced `Load more` loop with deterministic 1-click check expecting exact `18` items (`Today` + `Yesterday`), temporarily isolating pre-existing `isTest: false` rows in `try/finally` and restoring `isTest: false` verbatim afterward.
  5. `apps/web/e2e/customer-account-journeys.spec.ts` (`CJ-6`): Replaced `locator('button:has-text("My Orders")')` with accessible `getByRole('button', { name: /My Orders/i })` to avoid transient Next.js 15 hidden streaming duplicate matching strict mode.
