# NAVA Creations — Production Launch Checklist

Use this checklist before promoting branch `feat/nava-v2` to production.

## 1. Database Backup, Migration & RLS Verification
- [ ] Run an external `pg_dump` backup outside the repository folder (`../nava-db-backup/`) before applying any schema changes (`docs/APPLY_TO_REAL_DB.md`).
- [ ] Verify the dump restores cleanly on a staging copy before touching the target database.
- [ ] Run `npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma` using `DIRECT_URL` (`nava_migrator` table owner).
- [ ] Apply/verify Row Level Security (`ENABLE ROW LEVEL SECURITY`, `nava_app_all` policy, and `anon`/`authenticated` restrictions) for all tables including `otp_verifications`.
- [ ] Run sequential order-number backfill (`NAV-YYYY-XXXX` -> `legacy_order_number` + random 12-char `NAV-*` `order_number`) if legacy orders exist.
- [ ] Audit `categories`, `collections`, and `products` for any leftover test fixtures (`Test Category*`, `Variants Cat *`, `Inv Cat *`, `Integration Test*`) and delete only after read-only `SELECT` verification.

## 2. Environment Variables & Secrets
- [ ] `DATABASE_URL` points to the restricted `nava_app` runtime role (RLS enforced, `CREATE = false`).
- [ ] `DIRECT_URL` is configured only for migrations/admin schema tooling (`nava_migrator`), never used by runtime app requests.
- [ ] Generate distinct 32+ character cryptographically random secrets for:
  - `ADMIN_AUTH_SECRET`
  - `CUSTOMER_AUTH_SECRET`
  - `CRON_SECRET`
  - `UPI_WEBHOOK_SECRET`
- [ ] Set `NODE_ENV=production` and confirm `APP_ENV` is NOT `'test'` in production.
- [ ] Set `NEXT_PUBLIC_SITE_URL` and `NEXT_PUBLIC_APP_URL` to your canonical `https://...` production domain.
- [ ] Set `TRUST_PROXY="true"` only if running behind a sanitized reverse proxy (Vercel/Cloudflare/Nginx/ALB).
- [ ] Configure payment & storefront toggles accurately:
  - `MERCHANT_UPI_VPA`
  - `MERCHANT_ONBOARDING_APPROVED` (`"true"` only when verified merchant UPI onboarding is active; otherwise static QR / manual verification applies)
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

## 5. Pre-Launch Build & Security Gate
- [ ] Run `npm exec tsc -- --noEmit` / `npx tsc --noEmit` and `npx next lint` in `apps/web`.
- [ ] Run `node scripts/verify-no-test-bypass-in-build.js` against the production `.next` build to prove zero test OTP/auth bypasses are compiled in.
- [ ] Verify all real admin accounts (`SUPER_ADMIN`, `STORE_MANAGER`, `ORDER_OPERATOR`) have strong scrypt password hashes and rotate any seeded demo credentials before public DNS cutover.
