# NAVA Creations — Deployment & Operations Notes

## 1. Required Background Cron: Reservation Expiry & Reward Sweep

Execute `/api/cron/release-reservations` **every 1 to 5 minutes** using an external scheduler (Vercel Cron, GitHub Actions, Cloud Scheduler, or server `crontab`):

- **Endpoint:** `POST https://<your-domain>/api/cron/release-reservations`
- **Authentication Header:** `Authorization: Bearer <CRON_SECRET>` (or `x-cron-secret: <CRON_SECRET>`)
  - `GET` requests return `405 Method Not Allowed`.
  - Query string secrets (`?secret=...`) are rejected.
  - `CRON_SECRET` must be at least 32 high-entropy characters.

### Example `crontab` (every 2 minutes)

```cron
*/2 * * * * curl -fsS -X POST "https://navacreations.com/api/cron/release-reservations" -H "Authorization: Bearer ${CRON_SECRET}" >/dev/null
```

### What the Cron Job Performs

1. Expires `awaiting_payment` inventory reservations older than the configured checkout TTL (default `10` minutes via `paymentWindowMinutes`), sets `payment_state = 'expired'`, and returns held stock to `available_qty`.
2. Pauses expiry countdowns whenever `under_review` applies; emits an `ADMIN_ALERT_UNDER_REVIEW_OVERDUE` audit alert when an `under_review` order hits the 24-hour verification cap.
3. Credits deferred cashback and friend-referral wallet rewards only for `DELIVERED` orders whose configurable `returnWindowDays` (default 7 days) has elapsed without return or cancellation.
4. Purges expired private saree swatch uploads (`saree_uploads` rows + unlinked files under `NAVA_PRIVATE_UPLOAD_DIR` / `data/saree-uploads/`) and sweeps expired `customer_sessions`, `admin_sessions`, `otp_verifications`, and `password_reset_tokens` past `retainedSessionDays` (`90` days default).
5. Records execution telemetry into `store_settings` (`last_cron_release_reservations`) and `audit_logs` (`SYSTEM_CRON / release-reservations`).

### Private Upload Storage (`data/saree-uploads/`)
- Corporate & Event Gifting saree reference images are stripped of EXIF/XMP/comment chunks and stored outside `public/` under `NAVA_PRIVATE_UPLOAD_DIR` (defaults to `<repoRoot>/data/saree-uploads/`). Mount persistent private disk volume or object storage before multi-instance scaling.

### Monitoring Cron Health (Admin UI & API)

- Visual Banner: `/admin` displays `AdminCronHealthBanner`, highlighting stale (>10 minutes) or overdue `under_review` queues.
- API Endpoint: `GET /api/admin/cron/health` (requires valid `nava_admin_session`) returns `lastRunAt`, `isStale`, `lastReleasedCount`, and `overdueUnderReviewCount`.

---

## 2. Production Secrets & Configuration Checklist

### Required Core Environment Variables
- `DATABASE_URL` (`nava_app` restricted RLS connection) & `DIRECT_URL` (`nava_migrator` migration connection)
- `ADMIN_AUTH_SECRET` (>= 32 chars, cryptographically random)
- `SESSION_SIGNING_SECRET` (>= 32 chars, cryptographically random; used for signed links & OTP HMACs)
- `UPI_WEBHOOK_SECRET` (>= 32 chars, cryptographically random)
- `CRON_SECRET` (>= 32 chars, cryptographically random)
- `NEXT_PUBLIC_SITE_URL` (`https://<your-production-domain>`, never `localhost` or `127.0.0.1`)
- `NEXT_PUBLIC_APP_URL` (`https://<your-production-domain>`)
- `TRUST_PROXY="true"` only behind a sanitized reverse proxy (Cloudflare/Vercel/ALB/Nginx)

### Sovereign Merchant UPI Collection (Dynamic QR Only)
- `MERCHANT_UPI_VPA`: Exact merchant UPI VPA verified with your acquiring bank/aggregator (e.g. `studio@icici`). Zero hardcoded fallback exists in `NODE_ENV=production`.
- `MERCHANT_DISPLAY_NAME`: Exact legal recipient name displayed in GPay/PhonePe/Paytm (e.g. `NAVA CREATIONS`).
- `MERCHANT_ONBOARDING_APPROVED`: Set `"true"` once merchant VPA & onboarding are live; `env-validator.ts` (`assertProductionSecrets`) fails closed at startup if `"true"` without a valid `@` VPA.
- **Dynamic QR Only:** `/orders/[orderNumber]` and `/api/payments/create-intent` always encode order-locked `upi://pay?pa=<vpa>&pn=<name>&mc=5944&mode=02&am=<rupees>&cu=INR&tr=<orderNumber>&tn=NAVA-<orderNumber>` payloads dynamically — never static QR images.

### Optional Messaging & Analytics Integrations (Env-Gated)
If unset, customer notifications stay safely recorded in `QUEUED` state (`whatsapp-templates.md`) and external analytics scripts are not injected:
- WhatsApp / SMS: `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `FAST2SMS_API_KEY`, `FAST2SMS_ROUTE`
- Email: `RESEND_API_KEY`, or `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- Analytics: `NEXT_PUBLIC_GA4_ID`, `NEXT_PUBLIC_META_PIXEL_ID` (controlled alongside `analyticsConsentRequired` in `/admin/settings`)

---

## 3. Production Dependency Audit & Admin Account Bootstrapping

- **Zero Production Vulnerabilities:** The legacy `xlsx` dependency was removed from `apps/web/package.json` in Section 9 and replaced with dependency-free RFC 4180 CSV exports (`apps/web/lib/export-reports.ts`). `pnpm audit --prod` exits cleanly with **`0` vulnerabilities**.
- **No Production Test Credentials / Auto-Admins:** Production server startup (`apps/web/instrumentation.ts` -> `assertProductionSecrets()`) fails closed if `ADMIN_AUTH_SECRET`, `SESSION_SIGNING_SECRET`, `UPI_WEBHOOK_SECRET`, `CRON_SECRET`, or non-localhost `NEXT_PUBLIC_SITE_URL` is missing/weak. Provision studio admin accounts cleanly using `node scripts/create-admin.js`.
- **Admin 2FA Encryption Key (`ADMIN_TOTP_ENCRYPTION_KEY`):**
  - Required in production whenever any active admin has TOTP 2FA enabled (startup/auth fails closed without it).
  - Generate a 32-byte base64 key: `openssl rand -base64 32` and store it in your host secret manager.
  - **Rotation:** To rotate `ADMIN_TOTP_ENCRYPTION_KEY`, temporarily disable 2FA for enrolled admins (or re-encrypt `users.totp_secret_encrypted` offline), update the env var, restart the server, and have admins re-enroll in `/admin/security`.
- **UPI VPA Single Source of Truth:** Studio Settings in PostgreSQL (`SettingsService.getSettings().upiVpa`) is the authoritative runtime UPI VPA (seeded from `MERCHANT_UPI_VPA` only when DB is empty). Changes require `SUPER_ADMIN`, 5-minute password re-auth, and typed confirmation, and automatically clear `isMerchantConfirmed`.

## V5 Part 2 — Cloudflare R2 / S3-Compatible Image Storage
- Set all five environment variables in production (never set `ALLOW_TEST_MOCK_STORAGE` in production):
  - `S3_ENDPOINT` (e.g. `https://<account_id>.r2.cloudflarestorage.com`)
  - `S3_BUCKET` (e.g. `nava-media-prod`)
  - `S3_ACCESS_KEY_ID`
  - `S3_SECRET_ACCESS_KEY`
  - `MEDIA_PUBLIC_BASE_URL` (custom domain mapped to the bucket, e.g. `https://media.navacreations.com` — automatically added to `next/image` `remotePatterns` in `next.config.mjs`)
  - `S3_REGION` (optional, defaults to `auto`)
- **Manual Real-Bucket Smoke Test (before go-live):**
  1. Configure the 5 R2 env vars in `.env.production` and restart the server.
  2. Visit `/admin/system` and confirm **Media Storage Engine** shows `Cloudflare R2 / S3 Active`.
  3. Upload a JPEG/PNG on `/admin/products/[id]` -> verify 3 WebP variants (`-full.webp`, `-card.webp`, `-thumb.webp`) appear in the R2 bucket with random UUID keys and stripped EXIF metadata, and render on the storefront PDP.
  4. Remove the test photo and confirm the objects are deleted from the R2 bucket.

---

## 4. Node.js Server Runtime Requirement for Catalog Guard Middleware

- **`runtime: 'nodejs'` Required (`apps/web/middleware.ts`):**
  - `apps/web/middleware.ts` executes pre-render catalog HTTP status guards (`404`, `410`, `308`, `429`, `503`) backed by PostgreSQL/Prisma lookups on cache misses (`apps/web/lib/catalog-guard-cache.ts`), an in-process LRU TTL cache (`45s` positive / `15s` negative, invalidated immediately on catalog mutations), and `node:crypto` + `HybridRateLimiter`.
  - **Do NOT deploy to Edge-only runtimes or static exports:** Deploy NAVA CREATIONS strictly on a persistent Node.js Next.js server (`next start` / standalone Node container). Static export (`output: 'export'`) and Edge-only middleware runtimes (e.g. Cloudflare Workers or Vercel Edge Middleware without Node.js runtime support) will fail to run `@nava/db` and the in-process guard cache.
  - **Multi-Instance Note:** If scaling horizontally across multiple Node server processes, configure `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` so per-IP guard miss rate limiting (`catalog-guard:*`) stays distributed across instances, while each worker preserves bounded 45s TTL caching on warm slugs.
