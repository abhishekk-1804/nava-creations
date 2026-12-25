# NAVA CREATIONS — Multi-Channel Notification, Outbox & Storage Setup Guide

NAVA CREATIONS delivers customer order lifecycle updates through a **durable PostgreSQL transactional outbox** (`notification_deliveries`) across **Email**, **WhatsApp**, and **India TRAI DLT SMS** without blocking checkout, losing messages on crash, or leaking sensitive payment/order tokens.

> **Honest Delivery Policy:** Unconfigured channels are recorded honestly as `SKIPPED_UNCONFIGURED`. Outdated queued messages are suppressed before send as `SUPPRESSED_STALE`. Hard-bounced / spam-complaint addresses are recorded in `email_suppressions` and marked `BOUNCED`. Isolated test runs force `ALLOW_TEST_NOTIFICATION_CAPTURE=true` (strictly blocked outside the 3-part isolated test gate).

---

## 1. Transactional Email (Resend, Brevo, or Generic SMTP)

Provider selection order: **Resend** (`RESEND_API_KEY`) → **Brevo** (`BREVO_API_KEY`) → **Generic SMTP** (`SMTP_HOST` + `SMTP_USER` + `SMTP_PASS`).

### Option A — Resend HTTP API (Primary)
```env
RESEND_API_KEY="re_xxxxxxxxxxxxxxxxx"
RESEND_WEBHOOK_SECRET="whsec_xxxxxxxxxxxxxxxxx"
EMAIL_FROM="NAVA CREATIONS <orders@navacreations.in>"
```

### Option B — Brevo HTTP API (Secondary / Free Tier)
```env
BREVO_API_KEY="xkeysib-xxxxxxxxxxxxxxxxx"
BREVO_WEBHOOK_SECRET="your-random-32-char-webhook-secret"
EMAIL_FROM="NAVA CREATIONS <orders@navacreations.in>"
```

### Option C — Generic SMTP / Gmail App Password
```env
SMTP_HOST="smtp.gmail.com"
SMTP_PORT="587"
SMTP_USER="studio@yourdomain.com"
SMTP_PASS="xxxx xxxx xxxx xxxx"
EMAIL_FROM="NAVA CREATIONS <studio@yourdomain.com>"
```

### Required Domain DNS Records (SPF, DKIM, DMARC)
Configure these on your sending domain before go-live (never send live customer receipts from `gmail.com` or `onboarding@resend.dev`):
1. **SPF (`TXT @` or subdomain):** Add the provider's include (e.g., Resend `v=spf1 include:amazonses.com ~all` on your bounce subdomain, or Brevo `v=spf1 include:spf.brevo.com ~all`).
2. **DKIM (`TXT` / `CNAME`):** Add the exact DKIM selector records issued by Resend or Brevo and confirm **Verified** status in the provider dashboard.
3. **DMARC (`TXT _dmarc`):** Start with `v=DMARC1; p=quarantine; rua=mailto:dmarc@yourdomain.com; pct=100; adkim=r; aspf=r` (upgrade to `p=reject` after monitoring clean delivery for 2–4 weeks).

---

## 2. Final-Bill PDF Receipt Attachments

Frozen Part A PDF receipts (`NAVA-Receipt-<orderNumber>.pdf` or `NAVA-Tax-Invoice-<orderNumber>.pdf`) are automatically attached **only** when the bill is final:
- **UPI / Bank Transfer:** attached on `PAYMENT_VERIFIED_CONFIRMED` (never on unpaid pending or UTR submitted).
- **COD:** attached on `ORDER_DISPATCHED` / `ORDER_DELIVERED` (never on initial COD confirmation before dispatch).

---

## 3. Bounce & Spam Complaint Webhook

Point your email provider webhook to:
```
POST https://<your-domain>/api/webhooks/email-events
```
- **Resend:** Subscribe to `email.bounced` and `email.complained`; set `RESEND_WEBHOOK_SECRET` to the Svix signing secret (`whsec_...`). Unsigned, tampered, or >5-minute stale requests are rejected with `401`.
- **Brevo:** Subscribe to `hard_bounce`, `invalid_email`, `blocked`, and `spam`; set `BREVO_WEBHOOK_SECRET` and send HMAC-SHA256 in `x-brevo-signature` (or token in `x-webhook-token` / `Authorization: Bearer`).
- Hard bounces add the address to `email_suppressions`, mark deliveries `BOUNCED` on Admin Order Detail, and present an inline email-update recovery form to the verified order owner on `/orders/[orderNumber]`.

---

## 4. Transactional Outbox Cron Scheduler (1–5 Min Cadence)

Every order/payment state change writes `PENDING` rows inside the **same PostgreSQL transaction**, flushes best-effort via Next.js 15 `after()`, and relies on the sweeper endpoint for retries (`2m → 10m → 30m`, dead-letter after 3 attempts) and stale suppression using `FOR UPDATE SKIP LOCKED`:

```
POST https://<your-domain>/api/cron/process-notifications
Authorization: Bearer <CRON_SECRET>
```
- **Free/managed hosts (e.g., Vercel Hobby, Render, Railway):** Because free tiers limit built-in cron frequency, configure an external scheduler (cron-job.org, GitHub Actions scheduled workflow, or Cloudflare Cron Trigger) to call `POST /api/cron/process-notifications` every **1 to 5 minutes** with `Authorization: Bearer <CRON_SECRET>`.
- **Go-Live Readiness:** Flags a warning if no `system_heartbeats` entry for `process-notifications` has been recorded within the last **15 minutes**.

---

## 5. Email OTP Fallback

When **both** SMS (`SMS_API_KEY` + DLT) and Meta WhatsApp Cloud API are unconfigured, 6-digit OTPs for `/track` order lookup, high-value COD confirmation, and account verification automatically fall back to **Email OTP** whenever an email address is on file for the order or account.
- Raw OTP codes are never returned in API responses or logs.
- **Go-Live Readiness** raises a **FAIL** blocker if **none** of SMS, WhatsApp Cloud, or Email is configured.

---

## 6. WhatsApp Messaging (Official Cloud API + ₹0 1-Tap Fallback)

- Configure `WHATSAPP_CLOUD_ACCESS_TOKEN`, `WHATSAPP_CLOUD_PHONE_NUMBER_ID`, and `WHATSAPP_CLOUD_TEMPLATE_LANG` for automated template messages.
- Without Cloud API credentials, Admin screens provide 1-tap `wa.me` quick-send links and customer order pages provide **"Send summary to my WhatsApp"** using safe `/track?order=<ORDER_NUMBER>` links (zero raw capability tokens).

---

## 7. India TRAI DLT SMS Setup

```env
SMS_PROVIDER="MSG91"
SMS_API_KEY="your_provider_authkey"
SMS_SENDER_ID="NAVACR"
SMS_DLT_ENTITY_ID="1701xxxxxxxxxxxxxxxx"
```
Set each returned DLT template ID (`SMS_DLT_TEMPLATE_ID_<EVENT>`) as listed in `.env.example`.

---

## 8. Verified Cloudflare R2 / S3 Media Storage Env Vars

Confirmed directly from `apps/web/lib/image-storage.ts` and `apps/web/lib/env-validator.ts` (all 5 must be set together in production; unused Cloudinary placeholders have been removed from `.env.example`):
```env
S3_ENDPOINT="https://<account-id>.r2.cloudflarestorage.com"
S3_BUCKET="nava-media-prod"
S3_ACCESS_KEY_ID="<r2-access-key-id>"
S3_SECRET_ACCESS_KEY="<r2-secret-access-key>"
MEDIA_PUBLIC_BASE_URL="https://media.navacreations.in"
```

---

## 9. Security Guarantees

- Zero `guestAccessToken`, raw capability cookies, `?token=` params, or unmasked 12-digit UTRs (masked as `••••••••1234`) in any email, header, webhook, SMS, WhatsApp copy, or log.
- CR/LF control characters are stripped from all email subjects/headers; all customer inputs are HTML-escaped and length-limited; emails contain both HTML and plain-text parts with zero tracking pixels and IST timestamps.

---

## 10. Owner Instant Push Alerts via Telegram Bot (2-Minute Setup, ₹0)

Studio owners receive instant, **zero-PII** lock-screen alerts (no customer full name, phone number, street address, raw UTR/RRN, guest tokens, or `wa.me` links). Alerts contain only urgency tag, Order Short ID (`NAV-...`), exact ₹ amount, city/state, exception flag (`DUPLICATE_RRN_COLLISION`, `Late (Post-Hold)`), and a safe `/admin/...` deep link.

### Exact Environment Variables
```env
TELEGRAM_BOT_TOKEN="<token-from-BotFather>"
TELEGRAM_CHAT_ID="<chat-id-1>,<chat-id-2>"
```
- Supports one chat ID or multiple comma-separated chat IDs (or a single private studio group ID such as `-100...`).
- **Safety:** Never commit real tokens or chat IDs, and never put real tokens into `.env.test`. Use a separate throwaway bot if testing locally.
- When unset, Telegram alerts honestly record `SKIPPED_UNCONFIGURED` (never faked as `SENT`).

### 2-Minute `@BotFather` Setup Guide
1. Open Telegram, message `@BotFather`, send `/newbot`, choose a studio alert name (e.g., `NAVA Studio Alerts`) and username, and copy the bot token into `TELEGRAM_BOT_TOKEN`.
2. Each studio owner opens the new bot chat and taps **Start** (or add the bot to a private studio group and send one message).
3. Fetch your numeric chat ID by visiting `https://api.telegram.org/bot<YOUR_TOKEN>/getUpdates` once (look for `"chat":{"id":...}`), copy the numeric ID(s) into `TELEGRAM_CHAT_ID`, and restart the server.
4. Open **Admin → Settings → WhatsApp & Alerts**, confirm **Owner Telegram Push** shows `Configured (N chat(s))`, and click **Send Test Telegram Alert** to verify delivery.

### 3-Tier Routing Rules
- **Urgent (Telegram + Owner Email immediately, bypasses IST quiet hours + Admin Bell):** UTR submitted, `DUPLICATE_RRN_COLLISION`, `Late (Post-Hold)` UTR, post-UTR cancellation request, high-value order, UPI/bank change, new-device admin sign-in.
- **Normal (Telegram + Owner Email respecting IST quiet hours + Admin Bell):** New order, new enquiry, quote accepted, customer cancellation, failed notification, daily summary. During configured IST quiet hours, Normal alerts are **never dropped**: the Studio Admin bell item is created immediately, external push is held with status `QUEUED_QUIET_HOURS` in `notification_deliveries`, and the held alerts are included in the **09:00 IST Daily Summary**.
- **Info (Admin Bell only — zero phone noise):** Low stock warning, new product review.

### v5.1 Roadmap (Intentionally Deferred)
- Interactive **"Connect my Telegram"** inbound webhook onboarding flow.
- **15-minute batching** digest mode for normal-priority spikes.
- **30-minute escalation scheduler** for unreviewed urgent payment claims.
