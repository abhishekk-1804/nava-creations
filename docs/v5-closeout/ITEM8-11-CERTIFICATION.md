# V5 Items 8–11 — Implementation and Certification Report

Branch: `feat/nava-v2`  
Test DB: `nava_gateb_test` on `127.0.0.1`  
Date: 2026-11-29

---

## Gate checks (all passed before certification runs)

| Gate | Command | Result |
|------|---------|--------|
| TypeScript | `pnpm --filter @nava/web exec tsc --noEmit` | Zero errors |
| ESLint | `pnpm --filter @nava/web lint` | Zero warnings / errors |
| Production build | `node scripts/build-with-test-db.js` | 104 pages, all ISR |
| Security bypass | `node scripts/verify-no-test-bypass-in-build.js` | No test-gate code in bundle |
| DB roles / RLS | `node scripts/verify-gateb-roles-and-rls.js` | 36 tables, all with `nava_app_all` policy |
| Dependency audit | `pnpm audit --prod` | No known vulnerabilities |

---

## Certification runs

| Run | Seed? | Command | Result | Task ID |
|-----|-------|---------|--------|---------|
| Pass 1 | Yes | `node scripts/run-e2e-suite.js "e2e"` | **420 passed (14.0m)** | task-37198 |
| Pass 2 | No | `node scripts/run-e2e-suite.js "e2e --no-seed"` | **420 passed (8.9m)** | task-37208 |
| Pass 3 | No | `node scripts/run-e2e-suite.js "e2e --no-seed"` | **420 passed (9.2m)** | task-37213 |

> [!IMPORTANT]
> 3 × 420/420 consecutive passes required. All three achieved on the same working-tree state.

---

## Item 8 — Customer Registration Ownership & Anti-Enumeration

**Commits**: `ea13aba feat(security): require ownership verification before registration & guest linking`

### What was built

| File | Change |
|------|--------|
| `apps/web/app/api/auth/verify-registration/route.ts` | New. Single-use signed email verification link (POST code path + GET redirect path) |
| `apps/web/components/auth/registration-otp-verify-form.tsx` | New. OTP phone verification UI |
| `apps/web/lib/customer-auth.ts` | Added `signRegistrationVerificationToken`, `verifyRegistrationVerificationToken`, `hashPassword` exports |
| `apps/web/lib/redirect-utils.ts` | Added `buildRequestRedirectUrl()` — reads `X-Forwarded-Host` / `X-Forwarded-Proto` (gated on `TRUST_PROXY=true`) so 308 Location headers carry the public hostname, not `localhost:3000` |
| `apps/web/middleware.ts` | Replaced inline `buildMiddlewareRedirectUrl` with `buildRequestRedirectUrl`; catalog guard 308s also use it |
| `apps/web/app/api/auth/login/route.ts` | Guest order auto-link only for verified contacts |
| `apps/web/app/products/[slug]/loading.tsx` | **Deleted** — Suspense wrapper caused `<div hidden id="S:0">` duplicate wrapper duplicating `product-reviews-section` in built HTML (strict mode violation: resolved to 2 elements) |
| `apps/web/e2e/helpers/auth-test-helper.ts` | New. `prepareSignedEmailVerificationUrl`, `registerAndVerifyCustomerApi` |
| `apps/web/e2e/v5-item8-registration-ownership.spec.ts` | New. 4 tests: anti-enumeration, unverified blocks, signed link verification + order linking, OTP phone verification |

### Test changes with reasons

| Test file | Change | Reason |
|-----------|--------|--------|
| `v5-item8-registration-ownership.spec.ts` (Test 2) | Replaced `issueCustomerSession` direct call with real HTTP login via `/api/auth/login` + cookie extraction | `issueCustomerSession` bypasses the actual login flow and doesn't go through the `autoLinkGuestOrders` guard; real HTTP login correctly exercises the unverified-user rejection path |

---

## Item 9 — Strengthened Modified Test Assertions

**Commit**: `7152e2d test(e2e): strengthen modified admin settings and system health assertions`

### Test changes with reasons

| Test file | Change | Reason |
|-----------|--------|--------|
| `promotions-and-settings.spec.ts` | `'Sovereign Direct UPI Gateway'` → `'Direct UPI Payments'`; added `admin-upi-vpa-input` check with `/@/` regex | Selector was stale after the payments section heading was renamed in `admin-settings-client.tsx` |
| `v5-part7-admin-ux.spec.ts` | `'Image Storage Adapter'` → `'Image Storage'` + adapter state regex check | Heading text changed; added explicit state assertion to prevent regression |

---

## Item 10 — HTTP Catalog Guard Certification Tests

**Commit**: `da7ca80 test(e2e): add HTTP catalog guard, invalidation, 503 and rate-limit suite`

### What was built

| File | Change |
|------|--------|
| `apps/web/e2e/v5-item10-catalog-guard-http.spec.ts` | New. 2 tests covering full HTTP contract of the catalog guard |

**Test 1 — Status codes and headers**

- Missing slug → 404
- Archived slug → 410
- Draft / unlisted slug → 404
- Published slug → 200; warm = 0 DB queries; response is cacheable
- Old slug (renamed) → 308 preserving `Host` header
- Malformed `%` URL → 404
- Preview token → `noindex` in `<meta robots>`

**Test 2 — Failure modes and invalidation**

- Simulated DB failure (`x-nava-test-simulate-db-error: 1`) → 503 + `Retry-After` + `Cache-Control: no-store`, never 404
- Per-IP miss flood → 429 without blocking published hits
- Live edit → archive → guard cache invalidated; previously 200 hit now returns 410

**Test infrastructure used**

- `rawHttpGet()` helper (Node `http` module) — verifies raw status codes and response headers without browser overhead
- `x-nava-test-cache-bypass: 1` — forces a MISS on the in-process slug cache
- `x-nava-test-simulate-db-error: 1` — triggers the 503 path
- Both headers only recognised in `isIsolatedTestGate()` environment; `verify-no-test-bypass-in-build.js` asserts they cannot be exercised in a production bundle

### Test changes with reasons

| Test file | Change | Reason |
|-----------|--------|--------|
| `v5-item10-catalog-guard-http.spec.ts` (initial) | Switched from pre-seeded slug `ruby-jadau-bridal-chuda` to freshly created slug for cache warm/cold lifecycle assertion | Pre-seeded slug may already be warm at test start; fresh slug gives a deterministic cold → warm sequence |
| `v5-item10-catalog-guard-http.spec.ts` | `crypto.randomBytes(1)[0] % 80` → `(crypto.randomBytes(1)[0] ?? 1) % 80` | TypeScript `TS2532`: `randomBytes(1)[0]` can be `undefined` per type definition; nullish fallback satisfies the strict check |

---

## Item 11 — PDP Rating Badge Cross-Component Sync Fix

**Commit**: `5de2583 fix(pdp): sync review summary badge between ProductDetailView and ProductReviewsSection via custom event`

### Root cause

`ProductDetailView` used `const reviewSummary = initialReviewSummary || ...` — a static constant that never re-renders when `ProductReviewsSection` (a sibling component, not a child) refreshed its data via the idle fetch or after a customer submitted a new review.

### Fix

| File | Change |
|------|--------|
| `apps/web/components/product-reviews-section.tsx` | Added `applySummaryUpdate` as `useCallback` that dispatches `CustomEvent('nava:review-summary', { detail: { slug, summary } })` after every idle-fetch and POST-submit refresh |
| `apps/web/components/product-detail-view.tsx` | Changed `reviewSummary` from `const` to `useState`; added `useEffect` listening for `nava:review-summary` custom event, calling `setReviewSummary` when `event.detail.slug === product.slug` |

Window `CustomEvent` chosen over lifting state to a React context because `ProductDetailView` and `ProductReviewsSection` are siblings in the App Router tree with no common client-boundary ancestor that could hold a provider without a large refactor.

---

## Commit log (Items 8–11)

```
5de2583 fix(pdp): sync review summary badge between ProductDetailView and ProductReviewsSection via custom event
da7ca80 test(e2e): add HTTP catalog guard, invalidation, 503 and rate-limit suite
7152e2d test(e2e): strengthen modified admin settings and system health assertions
ea13aba feat(security): require ownership verification before registration & guest linking
```

---

## Errors encountered and fixed

| Error | Fix |
|-------|-----|
| `strict mode violation: locator resolved to 2 elements` on `product-reviews-section` | Deleted `app/products/[slug]/loading.tsx` to remove Suspense wrapper |
| `HIT` expected but got `MISS` for `ruby-jadau-bridal-chuda` in Item 10 Test 1 | Switched to freshly created slug with explicit cold → warm lifecycle |
| `TS2532: Object is possibly 'undefined'` on `crypto.randomBytes(1)[0]` | Used `?? 1` nullish coalescing operator |
| ESLint `react-hooks/exhaustive-deps` warning on `applySummaryUpdate` | Wrapped in `useCallback([product.slug])` and added to `useEffect` deps |
| Item 8 Test 2: `issueCustomerSession` direct call didn't correctly simulate unverified-user scenario | Replaced with real HTTP login via `/api/auth/login` + cookie extraction |
| `promotions-and-settings.spec.ts` selector `'Sovereign Direct UPI Gateway'` stale | Updated to `'Direct UPI Payments'` |
| `v5-part7-admin-ux.spec.ts` selector `'Image Storage Adapter'` stale | Updated to `'Image Storage'` with adapter state regex |
| Pass 1 had 1 failure on `product-ratings-and-reviews.spec.ts:92` (top rating badge not refreshing) | Added `useState` / `useCallback` / custom event bridge (Item 11) |
