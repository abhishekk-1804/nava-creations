# NAVA Creations V5 — Mutation Check Proof

Date: 2026-11-28
Branch: `feat/nava-v2`
Database: `nava_gateb_test`

Each security, state-machine, and data-integrity guard introduced or hardened in V5 was temporarily broken ("mutated") and verified against its Playwright E2E test suite. Every mutation was immediately reverted via `git checkout --` after confirming failure.

For earlier V4 / pre-V5 mutation checks, see [MUTATION_CHECK.md](file:///d:/NAVA/docs/MUTATION_CHECK.md).

| # | Guard / Invariant | Mutated File | Mutation Applied | E2E Test Run | Result |
|---|-------------------|--------------|------------------|--------------|--------|
| 1 | COD enforcement in `createOrder` & `createOrderFromQuote` | `apps/web/lib/order-service.ts` | Bypassed COD eligibility rejection | `e2e/v5-part3-payments-and-cod.spec.ts:85` | **CAUGHT (FAIL)** |
| 2 | Order action-state matrix (AWB required before dispatch) | `apps/web/lib/orders/fulfilment-rules.ts` | Removed AWB validation check | `e2e/v5-part4-orders-and-fulfilment.spec.ts:7` | **CAUGHT (FAIL)** |
| 3 | Manual mark-as-paid approver role guard | `apps/web/lib/orders/fulfilment-rules.ts` | Allowed non-approver role in `approverRoles` | `e2e/v5-part4-orders-and-fulfilment.spec.ts:7` | **CAUGHT (FAIL)** |
| 4 | `/api/admin/reauth` rate limit | `apps/web/app/api/admin/reauth/route.ts` | Disabled rate-limit block | `e2e/v5-catchup-fixes.spec.ts:70` | **CAUGHT (FAIL)** |
| 5 | Upload magic-byte / SVG signature validation | `apps/web/lib/image-storage.ts` | Bypassed SVG/magic-byte rejection | `e2e/v5-part2-products-and-media.spec.ts:9` | **CAUGHT (FAIL)** |
| 6 | Funnel consistency guard (`hasConsistentFunnel`) | `apps/web/lib/analytics-service.ts` | Forced `hasConsistentFunnel = true` | `e2e/v5-part6-honest-numbers-and-store-switch.spec.ts:24` | **CAUGHT (FAIL)** |
| 7 | Store pause enforcement on order creation | `apps/web/app/api/orders/route.ts` | Bypassed `storeStatus === 'PAUSED'` 503 check | `e2e/v5-part6-honest-numbers-and-store-switch.spec.ts:52` | **CAUGHT (FAIL)** |
| 8 | Test-order exclusion from analytics | `apps/web/lib/analytics-service.ts` | Removed `isTestOrder: false` filter | `e2e/v3-sharing-seo-analytics.spec.ts:126` | **CAUGHT (FAIL)** |
| 9 | Bank statement matcher never auto-approves | `apps/web/app/api/admin/payments/bank-match/route.ts` | Returned `autoApproved: true` | `e2e/v5-part5-owner-alerts.spec.ts:11` | **CAUGHT (FAIL)** |
