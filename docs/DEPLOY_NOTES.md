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

1. Expires `awaiting_payment` inventory reservations older than the 15-minute checkout TTL, sets `payment_state = 'expired'`, and returns held stock to `available_qty`.
2. Pauses expiry countdowns whenever `under_review` applies; emits an `ADMIN_ALERT_UNDER_REVIEW_OVERDUE` audit alert when an `under_review` order hits the 24-hour verification cap.
3. Credits deferred cashback and friend-referral wallet rewards only for `DELIVERED` orders whose configurable `returnWindowDays` (default 7 days) has elapsed without return or cancellation.
4. Records execution telemetry into `store_settings` (`last_cron_release_reservations`) and `audit_logs` (`SYSTEM_CRON / release-reservations`).

### Monitoring Cron Health (Admin UI & API)

- Visual Banner: `/admin` displays `AdminCronHealthBanner`, highlighting stale (>10 minutes) or overdue `under_review` queues.
- API Endpoint: `GET /api/admin/cron/health` (requires valid `nava_admin_session`) returns `lastRunAt`, `isStale`, `lastReleasedCount`, and `overdueUnderReviewCount`.

---

## 2. Production Secrets & Configuration Checklist

### Required Core Environment Variables
- `DATABASE_URL` (`nava_app` restricted RLS connection) & `DIRECT_URL` (`nava_migrator` migration connection)
- `ADMIN_AUTH_SECRET` (>= 32 chars)
- `CUSTOMER_AUTH_SECRET` (>= 32 chars)
- `CRON_SECRET` (>= 32 chars)
- `UPI_WEBHOOK_SECRET` (>= 32 chars)
- `NEXT_PUBLIC_SITE_URL` & `NEXT_PUBLIC_APP_URL` (`https://<your-production-domain>`)
- `TRUST_PROXY="true"` only behind a sanitized reverse proxy (Cloudflare/Vercel/ALB/Nginx)

### Optional Messaging & Analytics Integrations (Env-Gated)
If unset, customer notifications stay safely recorded in `QUEUED` state (`whatsapp-templates.md`) and external analytics scripts are not injected:
- WhatsApp / SMS: `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `FAST2SMS_API_KEY`, `FAST2SMS_ROUTE`
- Email: `RESEND_API_KEY`, or `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`
- Analytics: `NEXT_PUBLIC_GA4_ID`, `NEXT_PUBLIC_META_PIXEL_ID` (controlled alongside `analyticsConsentRequired` in `/admin/settings`)

---

## 3. Dependency Vulnerability Note (`xlsx`)

- `pnpm audit --prod` currently flags two high-severity advisories on `xlsx` (`<0.19.3` Prototype Pollution `GHSA-4r6h-8v6p-xvw6` and `<0.20.2` ReDoS `GHSA-5pgg-2g8v-p4x9`), for which SheetJS publishes no patched npm registry release.
- Usage in this repository (`apps/web/lib/export-reports.ts`) is strictly **client-side generation** (`XLSX.writeFile`) triggered by authenticated admins on `/admin` and `/admin/orders`; untrusted `.xlsx` files are never parsed on the server or client. Monitor SheetJS CDN/replacement options (e.g., `exceljs`) if strict zero-CVE policy scanning requires removing `xlsx`.
