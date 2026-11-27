# NAVA Creations v4 — Admin Access, Content Control & Mobile Admin Mutation Audit (`docs/MUTATION_CHECK_V4.md`)

**Branch:** `feat/nava-v2`  
**Combined Coverage:** **25 / 25** automated security, payment-state, privacy, commerce integrity, and V4 admin/content guards verified (`10 / 10` V2 baseline in `docs/MUTATION_CHECK.md` + `7 / 7` V3 guards in `docs/MUTATION_CHECK_V3.md` + `8 / 8` V4 guards below).  
**Method:** Single-protection mutation -> clean Next.js test-DB build (`node scripts/build-with-test-db.js`) -> targeted Playwright E2E spec via `node scripts/run-e2e-suite.js "<spec:line> --workers=1"` (**FAIL** confirmed) -> `git checkout -- <file>` -> clean build & re-run (**PASS** confirmed).

## 1. New V4 Mutation Checks (`#18` – `#23`)

| # | Broken Protection (Temporary Mutation) | Target File | Targeted E2E Test | Mutated Result | Clean Restore Result | Captured Failure Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| 18 | Bypass `allowedRoles.includes(actor.role)` check in `SettingsService.updateContentSettings` | `apps/web/lib/settings-service.ts` | `e2e/v4-content-settings.spec.ts:65` (`Test #2`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 403 \| Received: 200` when `ORDER_OPERATOR` patched `/api/admin/content` |
| 19 | Disable `HTML_TAG_REGEX` / `SCRIPT_LIKE_REGEX` check in `validatePlainTextContent` | `apps/web/lib/content-settings.ts` | `e2e/v4-content-settings.spec.ts:65` (`Test #2`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 422 \| Received: 200` on `<script>alert(1)</script> Festive Sale` |
| 20 | Bypass `SCRIPT_LIKE_REGEX` and `//` checks in `validateContentLinkPath` | `apps/web/lib/content-settings.ts` | `e2e/v4-content-settings.spec.ts:65` (`Test #2`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 422 \| Received: 200` on `javascript:alert(1)` announcement link |
| 21 | Bypass `verifyAdminSession` check in `GET /api/admin/session-status` | `apps/web/app/api/admin/session-status/route.ts` | `e2e/v4-studio-admin-link.spec.ts:8` (`Test #1`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: { isAdmin: false } \| Received: { isAdmin: true, role: "SUPER_ADMIN" }` for anonymous request |
| 22 | Skip `prisma.auditLog.create` (`STOREFRONT_CONTENT`) inside `updateContentSettings` | `apps/web/lib/settings-service.ts` | `e2e/v4-content-settings.spec.ts:65` (`Test #2`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: truthy \| Received: undefined` for newly created `heroHeading` audit entry (caught and strengthened stale-row test assertion!) |
| 23 | Bypass `ALLOWED_CONTENT_TOKENS` whitelist check in `validatePlainTextContent` | `apps/web/lib/content-settings.ts` | `e2e/v4-content-settings.spec.ts:65` (`Test #2`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: 422 \| Received: 200` on unknown `{unknownDiscount}` token |
| 24 | Bypass strict `RELATIVE_CONTENT_PATH_REGEX` / backslash / `%2f` checks in `isSafeRelativeContentPath` | `apps/web/lib/content-defaults.ts` | `e2e/v4-hardening.spec.ts:10` (`Test #1`) | **FAILED (`exit=1`)** | **PASSED (`exit=0`)** | `Expected: false \| Received: true` on `/\evil.com` |
| 25 | Weaken `isIsolatedE2eTestTokenGateActive` in `POST /api/admin/auth` so production accepts `ADMIN_AUTH_SECRET` as a credential | `apps/web/app/api/admin/auth/route.ts` | `verify-no-test-bypass-in-build.js` + `e2e/v4-admin-token-hardening.spec.ts:138` (`Test #2`) | **FAILED (`exit=1`, both)** | **PASSED (`exit=0`)** | Bundle scan: `missing the isolated E2E test-token / bootstrap hardening guards`; E2E: `Expected: 401 \| Received: 200` on `{ token: prodAdminSecret }` |

## 2. Production Dependency & Security Bundle Scan
- `pnpm audit --prod`: **PASS** (`No known vulnerabilities found`, `0` advisories).
- `node scripts/verify-no-test-bypass-in-build.js`: **PASS** (`0` test OTP/auth/webhook bypasses, test credentials, or hardcoded demo VPA in `.next/server` & `.next/static`).
- `node scripts/verify-gateb-roles-and-rls.js`: **PASS** (`34` PostgreSQL tables protected by `nava_app_all` RLS policy; `anon` & `authenticated` revoked).
