# NAVA Creations — Admin Authentication Security Review (`docs/ADMIN_AUTH_REVIEW.md`)

**Date:** 2026-11-27  
**Branch:** `feat/nava-v2`  
**Files Inspected:**
- `apps/web/app/api/admin/auth/route.ts` (lines 1–255)
- `apps/web/lib/auth.ts` (lines 1–261)
- `apps/web/lib/env-validator.ts` (lines 1–154)
- `apps/web/lib/otp-service.ts` (lines 45–85)
- `scripts/verify-no-test-bypass-in-build.js` (lines 1–89)
- `scripts/build-with-test-db.js` (lines 1–57)
- `scripts/run-e2e-suite.js` (lines 1–218)
- `scripts/create-admin.js` (lines 1–117)

---

## Findings (with File & Line References)

### (a) What value does `token` / `secretKey` / `password` get compared against?
- In `apps/web/app/api/admin/auth/route.ts:57`, `secretInput` reads `(body.token || body.secretKey || body.password || '').trim()`.
- Lines `129–150`: If `explicitAccount` (`body.account || body.username || body.email`) is present, it first looks up an active admin `User` (`role IN ['SUPER_ADMIN', 'STORE_MANAGER', 'ORDER_OPERATOR', 'CATALOG_EDITOR']`, `isActive: true`) and checks `passwordHash` via `verifyPassword()` (`scrypt`).
- **CRITICAL VULNERABILITY (`route.ts:116,154–161`):** If `explicitAccount` is omitted OR even if email+password verification failed (`!isValid`), lines `154–161` unconditionally compare `secretInput` against `process.env.ADMIN_AUTH_SECRET` — the **exact same HMAC-SHA256 signing key** used by `apps/web/lib/auth.ts:24,50,146` to sign and verify `nava_admin_session` cookies!

### (b) What does `isProd` do, and which credentials work in a production build with no test flags?
- In `apps/web/app/api/admin/auth/route.ts:16–30`, `isProd` (`process.env.NODE_ENV === 'production'`) only controls client IP rate-limiting strictness (`ipKey = ip:<clientIp>` vs `untrusted:<hash>`). It does **not** gate line `154–161`.
- In `apps/web/lib/env-validator.ts:60–68,127–135`, `assertProductionSecrets()` enforces `>= 32` non-weak characters on `ADMIN_AUTH_SECRET` when `NODE_ENV === 'production'`.
- In `apps/web/lib/auth.ts:23–30,74,106,188,194`, `NODE_ENV === 'production'` enforces 32+ char `ADMIN_AUTH_SECRET` and requires PostgreSQL session persistence (refusing auto-creation of dev users or fallback sessions).
- **Result in a real production start (`NODE_ENV=production`, no test flags):** Both email+password accounts (`scripts/create-admin.js`) **AND** the raw `ADMIN_AUTH_SECRET` signing key work as login credentials (`token`, `secretKey`, or `password`), as long as at least one active `SUPER_ADMIN` or `STORE_MANAGER` exists in PostgreSQL (`auth.ts:65–70`).

### (c) Is the comparison constant-time?
- **Partially / leaks length:** `route.ts:158–160` uses `inputBuffer.length === secretBuffer.length && crypto.timingSafeEqual(inputBuffer, secretBuffer)`. Checking `.length` first short-circuits on length mismatch and reveals byte length via timing. Hashing both operands with SHA-256 to fixed 32-byte digests prior to `crypto.timingSafeEqual` eliminates the length side-channel. Password verification in `customer-auth.ts` uses fixed 64-byte `scrypt` + `crypto.timingSafeEqual`.

### (d) Do failed attempts count against `authRateLimiter`, with lockout?
- **Yes:** Missing credentials (`!secretInput`, `route.ts:96–102`) and failed credentials (`!isValid`, `route.ts:163–180`) both call `await authRateLimiter.recordFailure(..., 900)` on `ipKey` and (when provided) `accountKey`, enforcing HTTP `429` after `10` failed attempts per `900s` (`route.ts:34–52,70–87`). In `NODE_ENV=production`, `ipKey` is always non-null (`route.ts:26–30`), so every failed attempt counts toward lockout.

### (e) How does the project currently keep test-only behavior out of real builds?
- `apps/web/lib/otp-service.ts:61` uses `process.env.NODE_ENV === 'test'`, which Next.js dead-code-eliminates during `next build` (`NODE_ENV=production`).
- `scripts/verify-no-test-bypass-in-build.js:14–89` scans compiled `.next/server` and `.next/static` JS files for leaked test patterns (`123456`, `testOtp`, `Use Seed Admin`, `Admin@Nava2026!`, `Password123!`, `@nava-creations.internal`, `nava.creations@bharatpe`).
- Meanwhile, `scripts/build-with-test-db.js` runs `npx next build` (`NODE_ENV=production`) with `DATABASE_URL` pointing to `nava_gateb_test`, and `scripts/run-e2e-suite.js:82–110` launches `npx next start -p 3000` with `NODE_ENV=production`, `APP_ENV=test`, `DATABASE_URL` targeting `nava_gateb_test`, and an ephemeral `ADMIN_AUTH_SECRET` prefixed with `'test-only-e2e-admin-'`.
- Crucially, `route.ts:16`, `lib/env-validator.ts:103–105`, `lib/proxy-trust.ts:45`, and E2E test `SEC.18` (`e2e/security-remediation.spec.ts:459`) explicitly establish that `APP_ENV=test` alone must **never** downgrade production authentication guards, and `verify-no-test-bypass-in-build.js` currently checks **nothing** on `app/api/admin/auth/route.js`.

---

## Remediation Plan (Step 2)
1. **Never accept `ADMIN_AUTH_SECRET` in production:** Remove un-gated `ADMIN_AUTH_SECRET` login from `POST /api/admin/auth`. Production admin sign-in requires **email + password** (verified via `scrypt` against active admin `User` rows created by `scripts/create-admin.js`).
2. **Optional first-time bootstrap (`ADMIN_BOOTSTRAP_TOKEN`):** Support only a separate `ADMIN_BOOTSTRAP_TOKEN` (`>= 32` chars, non-weak, validated in `env-validator.ts` and `route.ts` to strictly differ from `ADMIN_AUTH_SECRET`), active **only** while `0` active admin users exist in PostgreSQL (`activeAdminCount === 0`), compared via fixed-length SHA-256 + `crypto.timingSafeEqual`, and logged to `audit_logs` (`ADMIN_BOOTSTRAP_LOGIN`).
3. **E2E suite compatibility without downgrading production:** Test-suite token login (`ADMIN_AUTH_SECRET` prefixed with `test-only-e2e-admin-`) is allowed **only** when ALL three test-only preconditions hold simultaneously (`APP_ENV === 'test'`, `configuredSecret.startsWith('test-only-e2e-admin-')`, and `DATABASE_URL` targets loopback `nava_gateb_test`), so no production server — even one misconfigured with `APP_ENV=test` — can ever accept its signing secret as a credential, and existing E2E tests do not need to be rewritten.
4. **Hardening & bundle check:** Use fixed-length SHA-256 + `crypto.timingSafeEqual` for all secret comparisons, never log submitted secrets, and extend `scripts/verify-no-test-bypass-in-build.js` to fail if `.next/server/app/api/admin/auth/route.js` omits the strict test-only guard or falls back to un-gated `ADMIN_AUTH_SECRET` login.
