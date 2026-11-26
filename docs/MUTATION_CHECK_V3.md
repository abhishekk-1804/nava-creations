# NAVA Creations v3 — Security, Privacy & Commerce Integrity Mutation Audit (`docs/MUTATION_CHECK_V3.md`)

**Branch:** `feat/nava-v2`  
**Combined Coverage:** **17 / 17** automated security, payment-state, privacy, and commerce guards verified (`10 / 10` V2 baseline in `docs/MUTATION_CHECK.md` + `7 / 7` new V3 guards below).  
**Method:** Single-protection mutation -> clean Next.js test-DB build (for Next.js route/runtime guards) -> targeted Playwright E2E spec via `node scripts/run-e2e-suite.js "<spec:line> --workers=1"` (**FAIL** confirmed) -> `git checkout -- <file>` -> clean build & re-run (**PASS** confirmed).

## 1. New V3 Mutation Checks (`#11` – `#17`)

| # | Broken Protection (Temporary Mutation) | Target File | Targeted E2E Test | Mutated Result | Clean Restore Result | Captured Failure Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| 11 | Remove `!isGenuineMrp` gate in `computeGenuineDiscountPercent` | `apps/web/lib/catalog-ranking.ts` | `e2e/v3-catalog-sort-search.spec.ts:16` (`Test #1`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 0 \| Received: 67` on non-genuine inflated MRP |
| 12 | Treat `'under_review'` as verified paid inside `isPaymentVerified` | `apps/web/lib/orders/state.ts` | `e2e/v3-payment-declutter-timer.spec.ts:9` (`Test #1`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: false \| Received: true` for pending `under_review` UPI claim |
| 13 | Bypass `MERCHANT_UPI_VPA` validation when `MERCHANT_ONBOARDING_APPROVED=true` | `apps/web/lib/env-validator.ts` | `e2e/v3-real-upi-config.spec.ts:4` (`Test #1`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | Failed fail-closed `validateEnvironment()` production VPA check |
| 14 | Bypass magic-byte image inspection in `validateAndStripSareeImage` | `apps/web/lib/saree-upload-service.ts` | `e2e/v3-b2b-corporate-gifting.spec.ts:20` (`Test #1`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 422 \| Received: 201` on `<script>` disguised `.jpg` upload |
| 15 | Bypass `verifyAdminSession` auth gate on `POST /api/admin/customers/[id]/anonymize` | `apps/web/app/api/admin/customers/[id]/anonymize/route.ts` | `e2e/v3-privacy-retention.spec.ts:76` (`Test #3`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 401 \| Received: 404` on unauthenticated anonymize request |
| 16 | Bypass `scrubAnalyticsValue` PII redaction in `POST /api/analytics/track` | `apps/web/app/api/analytics/track/route.ts` | `e2e/v3-sharing-seo-analytics.spec.ts:59` (`Test #2`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `not.toContain('9886011223')` failed when raw phone/email leaked to `audit_logs` |
| 17 | Bypass `verifyAdminSession` auth gate on `GET /api/admin/uploads/saree/[id]` | `apps/web/app/api/admin/uploads/saree/[id]/route.ts` | `e2e/v3-b2b-corporate-gifting.spec.ts:20` (`Test #1`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 401 \| Received: 200` on unauthenticated private saree swatch fetch |

## 2. Production Dependency & Security Bundle Scan
- `pnpm audit --prod`: **PASS** (`No known vulnerabilities found`, `0` high/critical advisories).
- `node scripts/verify-no-test-bypass-in-build.js`: **PASS** (`0` test OTP/auth/webhook bypasses, test credentials, or hardcoded `nava.creations@bharatpe` VPA in `.next/server` & `.next/static`).
- `node scripts/verify-gateb-roles-and-rls.js`: **PASS** (`34` PostgreSQL tables protected by `nava_app_all` RLS policy; `anon` & `authenticated` revoked).
