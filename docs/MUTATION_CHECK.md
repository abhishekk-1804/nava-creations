# NAVA Creations v2 — Security & Payment Logic Mutation Verification (`docs/MUTATION_CHECK.md`)

**Branch:** `feat/nava-v2`  
**Verification Method:** Temporary single-protection mutation -> `node scripts/build-with-test-db.js` -> single Playwright spec via `node scripts/run-e2e-suite.js "<spec:line> --workers=1"` (confirm **FAIL**) -> `git checkout -- <file>` -> `node scripts/build-with-test-db.js` -> re-run spec (confirm **PASS**).  
**Final Working Tree Check:** `git status` confirmed zero leftover mutations across the codebase before committing.

| # | Broken Protection (Temporary Mutation) | Target File | Targeted E2E Test | Mutated Result | Clean Restore Result | Failure Evidence Captured |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Allow empty `verifiedTransactionId` on `POST /api/admin/orders/[id]/verify-payment` | `apps/web/app/api/admin/orders/[id]/verify-payment/route.ts` | `e2e/v2-security-and-payment-state.spec.ts:416` (`Test #7`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 422 \| Received: 200` on blank `verifiedTransactionId` |
| 2 | Bypass `paymentApproverRoles` RBAC check (`ORDER_OPERATOR`) on `verify-payment` | `apps/web/app/api/admin/orders/[id]/verify-payment/route.ts` | `e2e/v2-security-and-payment-state.spec.ts:416` (`Test #7`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 403 \| Received: 200` when `ORDER_OPERATOR` called verify-payment |
| 3 | Bypass `x-upi-webhook-secret` timing-safe verification on `POST /api/webhooks/upi-credit` | `apps/web/app/api/webhooks/upi-credit/route.ts` | `e2e/v2-security-and-payment-state.spec.ts:499` (`Test #9`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 401 \| Received: 200` on bad webhook secret |
| 4 | Bypass exact `creditedPaise !== targetOrder.totalPaise` amount check in UPI webhook | `apps/web/app/api/webhooks/upi-credit/route.ts` | `e2e/v2-security-and-payment-state.spec.ts:499` (`Test #9`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 422 \| Received: 200` on mismatched amount (`totalPaise - 500`) |
| 5 | Bypass unauthenticated denial in `authorizeOrderApiRequest` / `authorizeOrderPageRender` | `apps/web/lib/order-access.ts` | `e2e/v2-security-and-payment-state.spec.ts:92` (`Test #2`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Locator('[data-testid="order-access-gate"]')` not visible on unauthenticated `/orders/[id]` |
| 6 | Bypass `sanitizeRedirectPath` validation and return raw `redirect` query value | `apps/web/lib/redirect-utils.ts` | `e2e/v2-security-and-payment-state.spec.ts:216` (`Test #4`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: "/account" \| Received: "/\\evil.com"` on login redirect response |
| 7 | Bypass app-level `duplicatePayment` conflict check on `POST /api/orders/[id]/submit-utr` | `apps/web/lib/order-service.ts` | `e2e/v2-security-and-payment-state.spec.ts:255` (`Test #5`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 409 \| Received: 400` (unhandled DB constraint rejection instead of clean `409 Conflict`) |
| 8 | Disable OTP `MAX_OTP_ATTEMPTS = 5` lockout check in `verifyHashedOtp` | `apps/web/lib/otp-service.ts` | `e2e/v2-security-and-payment-state.spec.ts:1697` (`Test #24`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 429 \| Received: 200` when valid OTP retried after 5 failed attempts |
| 9 | Allow forbidden `paid -> failed` transition in payment lifecycle state machine | `apps/web/lib/orders/state.ts` | `e2e/payment-lifecycle-state-machine.spec.ts` | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: false \| Received: true` in exhaustive 14x14 transition matrix |
| 10 | Bypass `returnWindowDays` maturation wait (`Date.now() < eligibleAtMs`) before crediting cashback | `apps/web/lib/wallet-service.ts` | `e2e/v2-security-and-payment-state.spec.ts:1877` (`Test #25`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: null \| Received: CREDIT ORDER_CASHBACK row` immediately upon delivery cron |

## Summary
- **10 / 10** security and payment-state protections were proven to be actively enforced by the automated E2E suite: mutating any single guard caused its targeted Playwright assertion to fail immediately (`exit=1`).
- Every file was cleanly restored (`git checkout -- <file>`) and verified green (`exit=0`) before proceeding.
