# NAVA Creations v2 — Open Questions & Engineering Log

_Last updated: Phase 1–2 Security & Payment State Machine Overhaul (`feat/nava-v2`)_

## 1. Items Inferred from Code & Repository Context

- **Dual database usage (`nava_gateb_test` vs `nava_prototype_dev`):** Inspection of `.env.test`, `scripts/seed-test-database.js`, and PostgreSQL backups confirmed that the automated build (`scripts/build-with-test-db.js`) and Playwright verification harness (`scripts/run-e2e-suite.js`) operate exclusively against `nava_gateb_test` with `nava_app` (non-owner DML + RLS) vs `nava_migrator` (table owner DDL). All Phase 1 cleanup and migrations were executed on `nava_gateb_test` after full backup + restore verification.
- **Role separation on admin endpoints & pages:** `UserRole` in `packages/db/prisma/schema.prisma` includes `SUPER_ADMIN`, `STORE_MANAGER`, `ORDER_OPERATOR`, and `CATALOG_EDITOR`. `auth.ts` previously omitted `ORDER_OPERATOR` from `adminRoles`, so `ORDER_OPERATOR` was included alongside `SUPER_ADMIN` and `STORE_MANAGER` for order/payment verification, while `CUSTOMER` remains strictly denied from all admin endpoints and Server Components.
- **Seeded customer test password:** Existing Playwright journeys (`customer-account-journeys.spec.ts`, `phase3-auth-verification.spec.ts`, `multi-cart-wallet-and-direct-upi.spec.ts`) expect `customer@nava-creations.in` to authenticate via `/login` using `'Password123!'`, which previously succeeded only because missing `passwordHash` skipped verification. To remove the bypass without weakening tests, `scripts/seed-test-database.js` now hashes and persists real `scrypt` password hashes for both `customer@nava-creations.in` and admin seed users.
- **Historical `NAV-2026-8821` order migration:** Existing orders using sequential `NAV-YYYY-XXXX` identifiers were migrated into `legacy_order_number` and issued non-guessable 12-character random `order_number` codes (e.g., `NAV-8821K9M4P7X2` for the seeded canonical order). Public routes `/orders/[orderNumber]` and `/api/orders/[orderNumber]` resolve strictly on `order_number`, preventing old sequential URLs from acting as an enumeration bypass.

## 2. Unclear Requirements & Concrete Decisions Made

- **UTR format enforcement (`12 digits` vs older alphanumeric test inputs):** Phase 2 mandates 12-digit UTRs unique across all orders (`^\d{12}$`), which matches Indian NPCI UPI RRN standards. Both the client modals/forms and `OrderService.submitCustomerUtr` normalize and enforce 12 numeric digits, rejecting duplicates (`409 Conflict`) across all orders.
- **COD order receipt eligibility:** Prompt specifies *"show the receipt only when paid, or after dispatch for COD"*. Because an un-dispatched COD order (`PENDING_PAYMENT` / `PROCESSING` / `PACKING`) has not yet collected funds or handed off parcels, the printable/on-screen `Order Receipt` is suppressed until `SHIPPED`, `OUT_FOR_DELIVERY`, `DELIVERED`, or payment `COLLECTED`.
- **SMS / WhatsApp / Email delivery status terminology:** Because current notification integrations dispatch asynchronously via HTTP/SMTP APIs (or remain unconfigured in local/staging) without provider delivery-receipt webhooks, statuses were standardized to `QUEUED` (unconfigured/local), `SENT` (HTTP/SMTP 2xx accepted), `FAILED` (provider error), and `DELIVERED` (reserved strictly for verified provider delivery-receipt callbacks).
- **Track order vs full order view (`/track` vs `/orders/[orderNumber]`):** `/track` (`POST /api/orders/track-lookup`) validates order number + customer phone/email and returns non-PII milestone state only. Full order details, receipts, and actions on `/orders/[orderNumber]` remain locked behind owner session, verified admin session, short-lived scoped checkout/OTP cookies (`3600s` TTL), or signed expiring link tokens (`v2.<exp>.<hmac>`).

## 3. Intentionally Out-of-Scope Work (Halted at Phase 2 Boundary)

- **Storefront & Admin UI visual redesign:** Per Phase 2 stop directive, broader storefront redesign (typography, hero layout, product page refresh, checkout layout redesign, Figma component restyling) has NOT been started.
- **Production provider webhook integrations:** Live Meta WhatsApp delivery-receipt webhook (`/api/webhooks/notification-receipt`), Resend/Fast2SMS delivery callbacks, and BharatPe live production signing credentials remain placeholder-guarded until live merchant onboarding keys are provisioned.
- **Supabase production email templates & RLS migration review:** Local/test environment uses PostgreSQL `otp_verifications` + `scrypt`; live Supabase SMTP templates and redirect allowlist configuration must be synchronized in the Supabase dashboard before production launch.

## 4. Operational Risks, Security Posture & Pre-Launch Recommendations

1. **Tax Invoice vs Order Receipt threshold:** Current atelier documentation labels every customer document as `ORDER RECEIPT`. Before enabling formal GST Tax Invoices (`TAX INVOICE`), consult an Indian CA to configure verified GSTIN, HSN codes, CGST/SGST/IGST splits, and sequential GST invoice series (`invoice_number`) separate from public random `order_number`.
2. **Production secret hygiene (`SESSION_SIGNING_SECRET`, `ADMIN_AUTH_SECRET`, `UPI_WEBHOOK_SECRET`):** Ensure separate, high-entropy 32+ character secrets are injected via environment variables before deploying `.next`; never reuse test seeds in production.
3. **Cron reservation & 24h under-review monitor:** `/api/cron/release-reservations` must be invoked every 1–5 minutes in production via authenticated scheduler (`CRON_SECRET`) so abandoned 15-minute `awaiting_payment` holds release cleanly and `under_review` holds approaching 24 hours emit `ADMIN_ALERT_UNDER_REVIEW_OVERDUE` operational alerts.
4. **Static QR manual review burden:** Because manual UTR submissions transition orders to `under_review` with per-row Approve/Reject controls (zero bulk approve), studio operators should cross-check bank statement entries verbatim before clicking Approve.
