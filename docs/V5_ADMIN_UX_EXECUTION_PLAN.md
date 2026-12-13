# NAVA CREATIONS V5 — Admin Payment Sync Fix & Studio UX Simplification Plan

> **Documentation Preservation Note:** Historical Stage 0–10 records in `docs/V5_MASTER_EXECUTION_PLAN.md`, `docs/V5_FINAL_STATUS.md`, and completed Phase 0–1 records (`V5_PHASE1_ACCEPTANCE.md`) remain intact and unmodified.

## 1. Diagnosed Root Causes of `/admin/settings` UPI Save & Checkout Sync Failure

Reproduced in a live Chromium browser against `next start` on `nava_gateb_test` (`2026-12-13`):

1. **Monolithic Form Payload Rejecting Unrelated Fields (`HTTP 422`):**
   - `apps/web/components/admin/admin-settings-client.tsx` submitted all ~75 settings keys on every Save rather than only modified fields.
   - Changing only the UPI ID (`upiVpa`) triggered server-side validation on untouched fields (`ownerAlertWhatsapp`), returning `HTTP 422 ("Owner alert WhatsApp number cannot use a placeholder digit pattern.")` under `next start` (`NODE_ENV=production`).
2. **Off-Screen Error & Stuck `"Unsaved changes"` State + Competing Submit Bars:**
   - Error banners rendered only at the top of the 1,922-line page, out of sight below the fold while an unlabelled inline yellow box (`labelCountInYellow = 0`) rendered a second `type="submit"` bar (`submitBtnCount = 2`).
   - Even when `PATCH /api/admin/settings` succeeded, `handleSaveSettings` omitted `setIsDirty(false)`, leaving `"Unsaved changes — save or reset before leaving"` stuck visible.
3. **Three-Way Configuration Drift (`store_configurations` vs `studio_settings` vs `payment_config_versions`):**
   - `/admin/settings` and `GET /api/settings` (read by `/checkout`) queried `store_configurations` + `studio_settings`, whereas `/admin/payments` and `OrderService.createOrder()` read `PaymentConfigVersion` (`WHERE verificationStatus = 'ACTIVE'`).
   - Changing UPI via `/admin/settings` forced `isMerchantConfirmed = false` and mutated the active `PaymentConfigVersion` row **in place** to `SUSPENDED` instead of atomically retiring prior versions and creating/activating a new immutable `PaymentConfigVersion`.
4. **Missing Optimistic Concurrency & Checkout Cache Revalidation:**
   - Concurrent admin updates could silently overwrite each other (no `expectedUpdatedAt` / `expectedPaymentVersionNumber` guard), and `/checkout` did not force `cache: 'no-store'` on `/api/settings` nor did `PATCH /api/admin/settings` revalidate checkout/settings paths.

## 2. Two-Priority Execution Plan

### Priority 1 — Atomic Canonical Payment Config, Modal Confirmation & Live Checkout Sync
- Make `PaymentConfigVersion` (`ACTIVE`) + `StoreConfiguration` + `store_settings` update **atomically inside one `prisma.$transaction`** whenever payment fields change, retiring prior `ACTIVE` versions and creating a **new immutable `PaymentConfigVersion`** row (never mutating historical rows in place).
- Add optimistic concurrency checks (`expectedUpdatedAt`, `expectedPaymentVersionNumber` -> `HTTP 409 Conflict` on concurrent overwrite).
- Mask sensitive bank account numbers (`••••1234`) in confirmation diffs and `AuditLog` entries.
- Revalidate `/checkout`, `/api/settings`, `/orders/[orderNumber]`, `/admin`, `/admin/settings`, `/admin/payments` after save/transition; enforce `cache: 'no-store'` on `/checkout`'s `/api/settings` fetch; always read authoritative DB state in `SettingsService.getSettings()`.
- Replace the inline yellow box + competing Save button in `AdminSettingsPageClient` with one accessible High-Risk Confirmation Modal (explicit labels, Admin Password, typed VPA/bank confirmation, Reason for Change, inline modal error retention without losing form state), diff-only `PATCH` payload, and proper `setIsDirty(false)`.
- Commit independently: `fix: admin payment configuration persistence and checkout sync`.

### Priority 2 — Focused Studio Settings, Product Form Auto-Expand & Simplified Dashboard
- Default `/admin/settings` to `Payments & UPI` (`payments`), rendering one focused tab at a time across 6 owner-friendly tabs (`Payments & UPI`, `Store & Contact`, `Shipping & COD`, `WhatsApp & Alerts`, `Gifting & Policies`, `Security`), consolidate into one UPI management area with collapsible version history, and remove engineering jargon.
- Ensure `ProductForm` keeps `Advanced Details` collapsed by default while keeping all fields mounted, and automatically opens `Advanced Details` and focuses/scrolls to any failing hidden field on submit/validation error.
- Verify `ExecutiveAnalytics` (`Analytics & Margins` collapsed by default) and live backend counts in `/admin` `Needs Attention Now` cards.
- Add `apps/web/e2e/v5-admin-ux-and-upi-sync.spec.ts`, update affected E2E selectors cleanly (tab/modal clicks only), capture `1440`/`1280`/`390` screenshots in `docs/screenshots/v5-admin-simple/`, run all repository gates (`seeded` + `--no-seed`), update `docs/V5_FINAL_STATUS.md` and `docs/V5_FINAL_ACCEPTANCE.md`, and commit: `feat: simplify studio admin settings product form and dashboard`.
