# NAVA Creations — Deployment & Operations Notes

## 1. Required Background Cron: Reservation Expiry & Reward Sweep

Run `/api/cron/release-reservations` **every 1 to 5 minutes** using an external scheduler (Vercel Cron, GitHub Actions, Railway Cron, Cloud Scheduler, or server `crontab`):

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
3. Credits deferred cashback and friend-referral wallet rewards only for `DELIVERED` orders whose configurable return window (default 7 days) has elapsed without return or cancellation.
4. Records telemetry into `store_settings` (`last_cron_release_reservations`) and `audit_logs` (`SYSTEM_CRON / release-reservations`).

### Monitoring Cron Health (Admin Only)

Query `GET /api/admin/cron/health` with a valid `nava_admin_session` cookie (or Bearer admin token). Returns:
- `lastRunAt`: ISO-8601 timestamp of last successful execution
- `isStale`: `true` if no run occurred within the last 10 minutes
- `lastReleasedCount`: Reservations released in last run
- `overdueUnderReviewCount`: Orders awaiting verification past their 24h cap

---

## 2. Production Secrets Checklist

Set these environment variables explicitly before building/starting in production:
- `DATABASE_URL` (`nava_app` pooled connection) & `DIRECT_URL` (`nava_migrator` owner connection)
- `ADMIN_AUTH_SECRET` (>= 32 chars)
- `CUSTOMER_AUTH_SECRET` (>= 32 chars)
- `CRON_SECRET` (>= 32 chars)
- `UPI_WEBHOOK_SECRET` (>= 32 chars)
- `NEXT_PUBLIC_SITE_URL` (`https://navacreations.com`)
- `TRUST_PROXY="true"` only behind a sanitized reverse proxy (Cloudflare/Vercel/ALB/Nginx)
