# NAVA CREATIONS V5 — Phase 0 & Phase 1 Acceptance Report (`V5_PHASE1_ACCEPTANCE.md`)

**Branch:** `feat/nava-v2` (not merged to `main`)  
**Target Test DB:** `nava_gateb_test` on `127.0.0.1`  
**Migration & Rollback Scratch DB:** `nava_scratch_phase1_test`  
**External Pre-Migration Backup:** `D:\nava-db-backup\nava_gateb_test_pre_phase1.dump` (`7.05 MB`, `373` TOC entries, verified via `pg_restore --list`)

---

## 1. Phase 0 Summary (Repository, Architecture & Security Audit)

- Appended **V5 Phase 0–5 Master Execution Plan (2026-12-13 Audit)** to `docs/V5_MASTER_EXECUTION_PLAN.md` while preserving all Stage 0–10 history (lines 1–154 verbatim).
- Established clean baseline checks before Phase 1 changes (`pnpm test` `80/80`, `tsc --noEmit` 0 errors, `next lint` 0 warnings, `verify-gateb-roles-and-rls.js` `41` tables RLS pass, `verify-no-test-bypass-in-build.js` pass, `pnpm audit --prod` `0` vulns).
- Updated `apps/web/lib/bangle-sizing.ts` with the complete 7-row Indian bangle sizing table (`2.2 = 54.0 mm` through `2.14 = 73.0 mm`).

---

## 2. Database Migration, Backup & RLS Verification (Phase 1)

- **Migration:** `packages/db/prisma/migrations/2026121301_v5_phase1_upi_hardening/migration.sql`
- **Rollback Script:** `packages/db/prisma/migrations/2026121301_v5_phase1_upi_hardening/rollback.sql`
- **Schema Changes:**
  - `PaymentConfigVersion`: `upi_mode`, `merchant_category_code`, `upi_instructions`, `whatsapp_concierge_number`.
  - `Order`: `cancellation_requested_at`, `cancellation_request_reason`.
  - `Payment`: `claim_submitted_at`, `verified_credit_key` (`@unique`), `collision_flag`, `collision_resolution_status`, `collision_resolved_by_user_id`, `collision_resolved_at`, `collision_resolution_reason`.
  - Replaced legacy active-UTR claim partial uniqueness (`payments_claimed_utr_active_unique` / `payments_claimed_utr_verified_unique`) with C6 evidence preservation (colliding `claimed_utr` rows stored and flagged `DUPLICATE_RRN_COLLISION`) combined with DB-level single bank-credit allocation uniqueness (`verified_transaction_id` + `verified_credit_key`).
- **Proof:** Scratch-tested forward + rollback **twice** on isolated `nava_scratch_phase1_test` (`exit 0`), deployed to `nava_gateb_test` (`28` total migrations applied), regenerated Prisma Client, documented in `docs/APPLY_TO_REAL_DB.md`, and verified `verify-gateb-roles-and-rls.js` (`41` public tables with `nava_app_all` RLS intact) + `run-gateb-postgres-real-tests.js` (`11/11` passed).

---

## 3. Phase 1 Deliverables Matrix (C1–C10)

| Requirement | Summary of Implementation | Key Files | Verified By |
|---|---|---|---|
| **C1: Canonical UPI URI & Two Modes** | Single canonical builder `buildUpiPaymentUri` shared across QR PNG generation, app deep links, and order UI. `STANDARD_VPA` emits `upi://pay?pa=...&pn=...&am=...&cu=INR&tn=...` via `URLSearchParams` with **zero** fabricated `mc`, `mode`, `orgid`, `tr`, or `sign`. `VERIFIED_MERCHANT` appends only configured merchant metadata. | `packages/domain/src/payment/upi-uri.ts`, `apps/web/lib/upi-intent-service.ts`, `apps/web/lib/payment-service.ts`, `apps/web/lib/payment-config-service.ts` | `packages/domain/tests/upi-uri.test.ts` (`4/4`), `e2e/v5-phase1-upi-hardening.spec.ts` (#1), `e2e/v3-real-upi-config.spec.ts` |
| **C2: Admin Payment Config & Immutable Snapshots** | Extended `AdminPaymentConfigPanel`, `PaymentConfigService`, and `PATCH /api/admin/settings` synchronization (`syncActiveFromSettings`). Rotating VPA/mode creates/updates live defaults without altering existing orders' `paymentInstructionSnapshot`. | `apps/web/components/admin/admin-payment-config-panel.tsx`, `apps/web/app/api/admin/payment-config/route.ts`, `apps/web/app/api/admin/settings/route.ts` | `e2e/v5-phase1-upi-hardening.spec.ts` (#1), `e2e/v5-stage5-payment-config.spec.ts` |
| **C3: Honest Studio Verification Copy** | Removed `"This page confirms automatically once received."` from `/orders/[orderNumber]`. Shows clear Bengaluru studio bank verification wording, configurable verification ETA, distinct status semantics, and `"A submitted reference number is not confirmed payment."` | `apps/web/components/orders/order-detail-client.tsx` | `e2e/v5-phase1-upi-hardening.spec.ts` (#1, #2) |
| **C4: Responsive Mobile/Desktop Payment Controls** | All controls (`upi-qr-image`, `copy-upi-id-btn`, `copy-upi-amount-btn`, `copy-order-ref-btn`, `open-upi-app-btn`, manual fallback instructions) visible on `390px` & `430px` viewports with zero horizontal overflow (`scrollWidth <= clientWidth + 2`) and toast copy feedback. | `apps/web/components/orders/order-detail-client.tsx`, `apps/web/app/orders/[orderNumber]/page.tsx` | `e2e/v5-phase1-upi-hardening.spec.ts` (#1), screenshot: `docs/screenshots/v5-phase1/order-payment-390px.png` |
| **C5: Expanded UTR Form & Validation** | UTR submission section is expanded by default whenever awaiting payment (`inputMode="numeric"`, `maxLength={12}`, inline validation, double-click prevention, rate limiting, and non-PII SHA-256 hash + masked suffix audit logging). Also fixed `isFailed` exclusion for `paymentState === 'expired'`. | `apps/web/components/orders/order-detail-client.tsx`, `apps/web/app/api/orders/[orderNumber]/submit-utr/route.ts` | `e2e/v5-phase1-upi-hardening.spec.ts` (#2), `e2e/gate-2-remediation.spec.ts` (`ENG-04.4`) |
| **C6: Cross-Order RRN Collision Preservation & Single Bank-Credit Lock** | Preserves colliding cross-order RRN claims cleanly with `isDuplicateClaim: true` & `collisionFlag: 'DUPLICATE_RRN_COLLISION'`, flags both conflicting rows in `/admin/payments` via `/api/admin/payments/collisions` without exposing unrelated customer PII, and enforces single bank-credit allocation at transaction & DB (`@unique` `verified_credit_key`) levels. | `apps/web/lib/order-service.ts`, `apps/web/app/api/admin/payments/collisions/route.ts`, `apps/web/components/admin/admin-payment-queue-client.tsx` | `e2e/v5-phase1-upi-hardening.spec.ts` (#2), `e2e/v2-security-and-payment-state.spec.ts` (#5, #20), `packages/db/tests/integration/postgres-real.integration.ts` (#5) |
| **C7: Late (Post-Hold) Payment Evidence** | Expired orders allow late 12-digit UTR submission, transition into `under_review` with `LATE_UTR_REVIEW`, never recreate expired stock holds, and require live stock check or manual `REFUND`/`BACKORDER` resolution on admin approval. | `apps/web/lib/order-service.ts`, `apps/web/app/api/admin/orders/[id]/verify-payment/route.ts` | `e2e/v5-phase1-upi-hardening.spec.ts` (#2), `e2e/v2-security-and-payment-state.spec.ts` (#5, #20) |
| **C8: Cancellation Lock & Advisory Serialization** | `OrderStateMachine.canCustomerCancelDirectly` allows pre-dispatch cancel before UTR or after `VERIFIED`/`paid`, and rejects direct cancel during `under_review` / `AWAITING_VERIFICATION` with HTTP `409`. Replaced one-click cancel in UI with `POST /api/orders/[orderNumber]/cancel-request` + WhatsApp support. Shared advisory lock `pg_advisory_xact_lock(hashtext('order_payment_lifecycle_' + order.id))` serializes concurrent cancel vs UTR submission. | `packages/domain/src/order/state-machine.ts`, `apps/web/app/api/orders/[orderNumber]/cancel/route.ts`, `apps/web/app/api/orders/[orderNumber]/cancel-request/route.ts`, `apps/web/components/orders/order-detail-client.tsx` | `packages/domain/tests/order-state-machine.test.ts`, `e2e/v5-phase1-upi-hardening.spec.ts` (#2) |
| **C9: Manual Bank Reconciliation Only** | Preserved manual per-order bank-credit verification & CSV bank statement matcher (`Statement match` hint only; bulk approval remains strictly disabled). | `apps/web/components/admin/admin-payment-queue-client.tsx`, `apps/web/app/api/admin/orders/[id]/verify-payment/route.ts` | `e2e/v5-part5-owner-alerts.spec.ts`, `e2e/v2-security-and-payment-state.spec.ts` |
| **C10: Owner Real-VPA Verification Checklist** | Added physical UPI app verification checklist (GPay, PhonePe, Paytm, BHIM) in Section 4 of `docs/MANUAL_TEST_PLAN.md` (not claimed verified without physical device execution). | `docs/MANUAL_TEST_PLAN.md`, `docs/V5_PHASE1_ACCEPTANCE.md` | **REQUIRES MANUAL VERIFICATION** on real VPA & phones |

---

## 4. Visual Evidence (`390px` Mobile Checkout Payment View)

- Captured in browser test #1 and visually inspected: `docs/screenshots/v5-phase1/order-payment-390px.png` (displays 1-tap UPI buttons, manual fallback guidance, scannable UPI ID/Amount/Reference copy buttons, toast confirmation, and expanded 12-digit UTR input with zero horizontal overflow or customer PII leakage).

---

## 5. Tests Added & Modified (With Exact Justifications)

### New & Extended Test Suites
- **New E2E:** `apps/web/e2e/v5-phase1-upi-hardening.spec.ts` (2 comprehensive UI + API + DB race tests covering `STANDARD_VPA` vs `VERIFIED_MERCHANT`, QR PNG decode via `jsQR`, immutable order snapshots, `390px`/`430px` layout & copy toast, expanded UTR validation + double-click guard, C6 `DUPLICATE_RRN_COLLISION` + single credit `409`, `Late (Post-Hold)` expiry rendering, C8 HTTP `409` cancellation block + request flow + parallel UTR/cancel race).
- **New Unit Tests:** `packages/domain/tests/upi-uri.test.ts` (4 tests for canonical UPI URI builder, RRN normalization/validation, and `buildVerifiedCreditKey`).

### Modified Existing Tests & Reasons
1. `packages/domain/tests/order-state-machine.test.ts`: Added customer-actor `canCustomerCancelDirectly` transition assertions (allowed pre-UTR and post-verification pre-dispatch, blocked `under_review`).
2. `packages/db/tests/integration/postgres-real.integration.ts` (Test 5): Updated from testing rejected active `claimed_utr` uniqueness to testing C6 colliding `claimed_utr` evidence preservation alongside strict PostgreSQL `UNIQUE` enforcement on `verified_credit_key` / `verified_transaction_id`.
3. `apps/web/e2e/gate-2-remediation.spec.ts` (`ENG-04.2`): Updated colliding duplicate UTR submission test to match C6 requirement (second customer's colliding `claimedUtr` returns HTTP `200` with `isDuplicateClaim: true` & `collisionFlag: 'DUPLICATE_RRN_COLLISION'` instead of silent `409` discard, while duplicate bank-credit verification still returns `409`).
4. `apps/web/e2e/v2-security-and-payment-state.spec.ts` (Tests 5, 12, 20): Aligned Test 5 duplicate UTR assertion with C6 (`200` + `DUPLICATE_RRN_COLLISION`), Test 12 with C3/C5 honest ETA/expanded UTR copy, and removed superseded raw `'AWAITING_PAYMENT_VERIFICATION'` JSON string check after human label enforcement.
5. `apps/web/e2e/v3-payment-declutter-timer.spec.ts`: Updated superseded assertion expecting a 120s delayed UTR accordion to verify the Phase 1 C3/C4/C5 behavior (expanded UTR input, visible Copy UPI ID / Exact Amount / Order Ref buttons, no `"confirms automatically"` copy).
6. `apps/web/e2e/v3-real-upi-config.spec.ts` & `apps/web/e2e/upi-notifications-and-parallel-tracking.spec.ts`: Updated expected `upi://pay` URI format to match canonical `buildUpiPaymentUri` output (including proper `%20` merchant name encoding and preserving hyphens in `tn=NAVA-<ORDER_NUMBER>`).
7. `apps/web/e2e/commerce-foundation.spec.ts` (`CF.5`) & `apps/web/e2e/payment-integration.spec.ts` (`P.1`): Updated `orderReferenceTag` / instruction substring expectations from hyphen-stripped `NAVA-ORD2026BLR88` / `NAVA-ORD2026BLR01` to canonical `NAVA-ORD-2026-BLR-88` / `NAVA-ORD-2026-BLR01`.
8. `apps/web/e2e/customer-account-journeys.spec.ts`, `apps/web/e2e/demo-catalog-and-upi-checkout.spec.ts`, `apps/web/e2e/multi-cart-wallet-and-direct-upi.spec.ts`, `apps/web/e2e/stage2-prelaunch-upi-order-certification.spec.ts`: Updated customer order-page UI locators/copy (`Orders & Payment Reconciliation` heading role strict locator in `CJ-7`, expanded UTR submit flow & honest verification copy instead of collapsed UTR accordion / legacy copy).

---

## 6. Final Gate Verification Results (Observed After Final Edit)

| Check Command | Result |
|---|---|
| `pnpm test` (`@nava/shared` + `@nava/domain`) | **PASSED** (`85/85`: 3 shared + 82 domain) |
| `pnpm --filter @nava/web exec tsc --noEmit` | **PASSED** (`0` errors) |
| `pnpm --filter @nava/web lint` | **PASSED** (`0` warnings/errors) |
| `node scripts/build-with-test-db.js` | **PASSED** (`113` Next.js page entries built against `nava_gateb_test`) |
| `node scripts/scan-client-bundles.js` | **PASSED** (`0` client secret leaks) |
| `node scripts/verify-no-test-bypass-in-build.js` | **PASSED** |
| `node scripts/verify-gateb-roles-and-rls.js` | **PASSED** (`41` public tables protected with `nava_app_all`) |
| `node scripts/run-gateb-postgres-real-tests.js` | **PASSED** (`11/11` PostgreSQL 16 engine tests) |
| `pnpm audit --prod` | **PASSED** (`No known vulnerabilities found`) |
| `node scripts/run-e2e-suite.js "e2e --workers=1"` (Run 1 — Seeded) | **PASSED** (`438/438`, `13.9m`, `0` failed, `0` skipped) |
| `node scripts/run-e2e-suite.js "e2e --workers=1 --no-seed"` (Run 2 — Consecutive Unseeded) | **PASSED** (`438/438`, `13.7m`, `0` failed, `0` skipped) |

---

## 7. Owner Manual Real-VPA Acceptance Checklist

Live compatibility across **Google Pay, PhonePe, Paytm, and BHIM** cannot be claimed from synthetic tests alone. Complete Section 4 (`steps 9–12`) of `docs/MANUAL_TEST_PLAN.md` using a controlled ₹1 payment to NAVA's real bank-verified studio VPA before switching production traffic live.
