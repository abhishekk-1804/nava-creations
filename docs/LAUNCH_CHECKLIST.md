# NAVA Creations — Production Launch Checklist

Use this checklist before promoting branch `feat/nava-v2` to production.

## 1. Database Backup, Migration & RLS Verification
- [ ] Run an external `pg_dump` backup outside the repository folder (`../nava-db-backup/`) before applying any schema changes (`docs/APPLY_TO_REAL_DB.md`).
- [ ] Verify the dump restores cleanly on a staging copy before touching the target database.
- [ ] Run `npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma` using `DIRECT_URL` (`nava_migrator` table owner) to apply `2026112501_v2_security_and_payment_state` and `2026112502_wallet_ledger_table`.
- [ ] Apply/verify Row Level Security (`ENABLE ROW LEVEL SECURITY`, `nava_app_all` policy, and `anon`/`authenticated` restrictions) for all 31 tables including `otp_verifications` and `wallet_ledger`.
- [ ] Verify unique database index `payments_verified_transaction_id_key` (`payments.verified_transaction_id`) and `wallet_ledger_idempotency_key_key` (`wallet_ledger.idempotency_key`).
- [ ] Run sequential order-number backfill (`NAV-YYYY-XXXX` -> `legacy_order_number` + random 12-char `NAV-*` `order_number`) if legacy orders exist.
- [ ] Audit `categories`, `collections`, and `products` for any leftover test fixtures (`Test Category*`, `Variants Cat *`, `Inv Cat *`, `Integration Test*`) and delete only after read-only `SELECT` verification.

## 2. Environment Variables & Secrets
- [ ] `DATABASE_URL` points to the restricted `nava_app` runtime role (RLS enforced, `CREATE = false`).
- [ ] `DIRECT_URL` is configured only for migrations/admin schema tooling (`nava_migrator`), never used by runtime app requests.
- [ ] Generate distinct 32+ character cryptographically random secrets for all 4 core secrets (enforced fail-closed at startup):
  - `ADMIN_AUTH_SECRET`
  - `SESSION_SIGNING_SECRET`
  - `UPI_WEBHOOK_SECRET`
  - `CRON_SECRET`
- [ ] Set `NODE_ENV=production` and confirm `APP_ENV` is NOT `'test'` in production.
- [ ] Set `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_APP_URL` to your canonical `https://...` production domain (never `localhost` or `127.0.0.1`).
- [ ] Set `TRUST_PROXY="true"` only if running behind a sanitized reverse proxy (Vercel/Cloudflare/Nginx/ALB).
- [ ] Configure payment & storefront toggles accurately (zero hardcoded demo VPA fallback in production):
  - `MERCHANT_UPI_VPA` (required verified merchant handle before enabling live UPI)
  - `MERCHANT_DISPLAY_NAME` (exact legal payee name printed on dynamic QR & UPI apps)
  - `MERCHANT_ONBOARDING_APPROVED` (`"true"` only when verified merchant UPI VPA above is configured; fails closed at boot otherwise)
  - `COD_ENABLED` (`"true"` / `"false"`)
- [ ] Configure optional messaging & analytics keys (leave blank if intentionally disabled; WhatsApp/email will stay safely in `QUEUED` state):
  - `WHATSAPP_CLOUD_TOKEN` & `WHATSAPP_PHONE_NUMBER_ID` (and/or `FAST2SMS_API_KEY`)
  - `RESEND_API_KEY` or `SMTP_HOST`/`SMTP_USER`/`SMTP_PASS`/`SMTP_FROM`
  - `NEXT_PUBLIC_GA4_ID` & `NEXT_PUBLIC_META_PIXEL_ID`

## 3. Background Cron Job & Ops Monitoring
- [ ] Schedule `POST /api/cron/release-reservations` every **1 to 5 minutes** with `Authorization: Bearer <CRON_SECRET>`.
- [ ] Verify `GET /api/admin/cron/health` (authenticated as admin) and check the cron health banner on `/admin` stays green (`isStale: false`).

## 4. Studio Settings & Legal / Tax Sign-Off
- [ ] Review `/admin/settings` after launch:
  - `standardLeadTimeDays` (default `4`)
  - `codOtpThresholdPaise` (default `250000` / INR 2,500)
  - `returnWindowDays` (default `7`)
  - `underReviewEtaText` (default `"within 2-4 business hours"`)
  - `gstStatus` (`none` until CA signs off GSTIN, HSN codes, and sequential GST invoice series)
  - `paymentApproverRoles` (`SUPER_ADMIN`, `STORE_MANAGER`)
  - `analyticsConsentRequired` (enable `true` if requiring explicit visitor opt-in banner)
- [ ] Owner confirms transit insurance coverage policy before re-introducing any `"100% Insured"` phrasing.
- [ ] Register & get Meta Business approval for the 4 utility templates in `docs/whatsapp-templates.md`.

## 5. Pre-Launch Build, Dependency Audit & Live ₹1–₹10 UPI Smoke Test
- [ ] Run `npx tsc --noEmit` and `npx next lint` in `apps/web`, plus `pnpm audit --prod` (`0` vulnerabilities verified after removing `xlsx`).
- [ ] Run `node scripts/verify-no-test-bypass-in-build.js` against the production `.next` build to prove zero test OTP/auth/webhook bypasses or test credentials (`Admin@Nava2026!`, `Password123!`, `@nava-creations.internal`) exist in compiled server or static chunks.
- [ ] Bootstrap real studio admin accounts (`SUPER_ADMIN`, `STORE_MANAGER`, `ORDER_OPERATOR`) via `node scripts/create-admin.js` (never use seeded demo logins).
- [ ] **Live ₹1–₹10 UPI Production Smoke Test (Mandatory Before Traffic):**
  - Place a real `₹1–₹10` test order on your live domain -> scan your verified `MERCHANT_UPI_VPA` QR -> complete actual UPI transfer -> submit the 12-digit UTR -> confirm `under_review` UI + masked `••••XXXX` -> approve in `/admin/payments` with real bank reference -> verify `ORDER RECEIPT` unlocks -> rehearse cancel/refund (`refund_pending` -> record settlement -> `refunded`).
