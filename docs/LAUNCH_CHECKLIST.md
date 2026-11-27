# NAVA Creations — Production Launch Checklist

Use this checklist before promoting branch `feat/nava-v2` to production.

## 1. Database Backup, Migration & RLS Verification
- [ ] Run an external `pg_dump` backup outside the repository folder (`../nava-db-backup/`) before applying any schema changes (`docs/APPLY_TO_REAL_DB.md`).
- [ ] Verify the dump restores cleanly on a staging copy before touching the target database.
- [ ] Run `npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma` using `DIRECT_URL` (`nava_migrator` table owner) to apply `2026112501_v2_security_and_payment_state`, `2026112502_wallet_ledger_table`, `2026112601_v3_product_genuine_mrp`, `2026112602_v3_store_settings_no_default_vpa`, `2026112603_v3_b2b_corporate_gifting`, and `2026112604_v3_order_test_flag`.
- [ ] Apply/verify Row Level Security (`ENABLE ROW LEVEL SECURITY`, `nava_app_all` policy, and `anon`/`authenticated` restrictions) for all **34** tables including `otp_verifications`, `wallet_ledger`, `saree_uploads`, `quotes`, and `quote_items`.
- [ ] Verify unique database index `payments_verified_transaction_id_key` (`payments.verified_transaction_id`) and `wallet_ledger_idempotency_key_key` (`wallet_ledger.idempotency_key`).
- [ ] Run sequential order-number backfill (`NAV-YYYY-XXXX` -> `legacy_order_number` + random 12-char `NAV-*` `order_number`) if legacy orders exist.
- [ ] Audit `categories`, `collections`, and `products` for any leftover test fixtures (`Test Category*`, `Variants Cat *`, `Inv Cat *`, `Integration Test*`) and delete only after read-only `SELECT` verification.

## 2. Environment Variables & Secrets
- [ ] `DATABASE_URL` points to the restricted `nava_app` runtime role (RLS enforced, `CREATE = false`).
- [ ] `DIRECT_URL` is configured only for migrations/admin schema tooling (`nava_migrator`), never used by runtime app requests.
- [ ] Generate distinct 32+ character cryptographically random secrets (`openssl rand -hex 32`) stored only in your host's encrypted secret manager (never committed to git, never printed in logs) for all 4 core secrets (enforced fail-closed at startup):
  - `ADMIN_AUTH_SECRET` (HMAC signing key ONLY — never a login credential in production, never shared with operators, rotated quarterly or immediately on staff departure by updating the secret and restarting)
  - `SESSION_SIGNING_SECRET`
  - `UPI_WEBHOOK_SECRET`
  - `CRON_SECRET`
- [ ] Optional one-time initial bootstrap only (`ADMIN_BOOTSTRAP_TOKEN`):
  - If bootstrapping an empty production database before any active admin `User` exists, generate a separate 32+ character random token (`openssl rand -hex 32`, strictly distinct from `ADMIN_AUTH_SECRET`). It works **only** when zero active admin users exist (`SUPER_ADMIN`/`STORE_MANAGER`/`ORDER_OPERATOR`/`CATALOG_EDITOR`), stops accepting logins immediately once 1 active admin exists, and logs an `ADMIN_BOOTSTRAP_LOGIN` audit entry. Remove `ADMIN_BOOTSTRAP_TOKEN` from environment variables immediately after creating the first owner account with `node scripts/create-admin.js`.
- [ ] Production admin accounts use individual `email + password` credentials created via `node scripts/create-admin.js` (never shared tokens, never seeded `@nava-creations.internal` accounts). To rotate/revoke an administrator, deactivate `User.isActive = false` or update their password via `create-admin.js` and revoke active `AdminSession` rows.
- [ ] Set `NODE_ENV=production` and confirm `APP_ENV` is NOT `'test'` in production.
- [ ] Set `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_APP_URL` to your canonical `https://...` production domain (never `localhost` or `127.0.0.1`).
- [ ] Set `TRUST_PROXY="true"` only if running behind a sanitized reverse proxy (Vercel/Cloudflare/Nginx/ALB).
- [ ] Review HSTS (`Strict-Transport-Security`): currently configured as `max-age=31536000` in production via `apps/web/next.config.mjs`. You may add `includeSubDomains` and `preload` later once all subdomains are verified HTTPS-ready.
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
  - `retainedOrderDays` (`365`) & `retainedSessionDays` (`90`)
  - B2B Studio Current Account Details (`bankTransferThresholdPaise = 2500000`, beneficiary bank name, current account number, IFSC for `₹25,000+` NEFT quotes)
- [ ] Replace the DPDP Act 2023 Grievance Officer placeholder in `apps/web/app/policies/privacy/page.tsx` (`docs/OPEN_QUESTIONS.md` #10) with the named officer's full details.
- [ ] Configure `NAVA_PRIVATE_UPLOAD_DIR` persistent storage path outside `public/` if deploying multi-container/serverless (`data/saree-uploads/` default).
- [ ] Owner confirms transit insurance coverage policy and `1-Micron 22K Gold Plating` supplier micron certificate (`docs/CLAIMS_AUDIT.md`, `docs/OPEN_QUESTIONS.md`).
- [ ] Register & get Meta Business approval for the 4 utility templates in `docs/whatsapp-templates.md`.

## 5. Pre-Launch Build, Dependency Audit & Live ₹1–₹10 UPI Smoke Test
- [ ] Run `npx tsc --noEmit` and `npx next lint` in `apps/web`, plus `pnpm audit --prod` (`0` vulnerabilities verified after removing `xlsx`).
- [ ] Run `node scripts/verify-no-test-bypass-in-build.js` against the production `.next` build to prove zero test OTP/auth/webhook bypasses or test credentials (`Admin@Nava2026!`, `Password123!`, `@nava-creations.internal`) exist in compiled server or static chunks.
- [ ] Bootstrap real studio admin accounts (`SUPER_ADMIN`, `STORE_MANAGER`, `ORDER_OPERATOR`) via `node scripts/create-admin.js` (never use seeded demo logins).
- [ ] **Live ₹1–₹10 UPI Production Smoke Test (Mandatory Before Traffic):**
  - Place a real `₹1–₹10` test order on your live domain -> scan your verified `MERCHANT_UPI_VPA` QR -> complete actual UPI transfer -> submit the 12-digit UTR -> confirm `under_review` UI + masked `••••XXXX` -> approve in `/admin/payments` with real bank reference -> verify `ORDER RECEIPT` unlocks -> rehearse cancel/refund (`refund_pending` -> record settlement -> `refunded`).

## 6. V4 Admin Access, Content Control & Mobile Admin Sign-Off
- [ ] Review `/admin/content` after launch: confirm live Announcement Bar copy/schedule, Homepage Hero heading/CTAs, and `contentEditorRoles` (`SUPER_ADMIN`, `STORE_MANAGER` by default).
- [ ] Review `"Gifting and Bulk Orders"` settings on `/admin/settings`: confirm `bulkMinQty`, tier discounts, `giftingMinOrderPaise`, `quoteValidityDays`, and `upiLimitThresholdPaise`.
- [ ] Verify `/admin` Owner Dashboard `Needs Attention Now` counts, `Today's Snapshot (IST)`, and mobile `/admin/payments` bottom-sheet approval flow on a real phone before opening traffic.
