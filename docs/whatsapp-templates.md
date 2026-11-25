# NAVA CREATIONS — WhatsApp & Post-Purchase Notification Templates (`v2`)

All transactional WhatsApp, SMS, and Email dispatches follow a strict **config-gated, opt-out-aware, zero-fake-email** policy in `apps/web/lib/notification-service.ts`.

---

## 1. Config Gating & Opt-Out Policy

- **Default Safe State (`QUEUED`):** When `WHATSAPP_CLOUD_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are unset (local/staging/test or pre-approval), messages are rendered and logged as `status: 'QUEUED'` in `AuditLog` (`entity: 'ORDER_NOTIFICATION'`) with a manual `wa.me` concierge share link, making zero external API calls.
- **Customer Opt-Out:** Patrons can toggle WhatsApp updates off in `/account` -> **Profile & Preferences** (`PATCH /api/customer/preferences`, stored in `AuditLog` `entity: 'NOTIFICATION_PREFERENCE'`). When opted out, automated WhatsApp sends are suppressed (`QUEUED — Skipped per customer WhatsApp opt-out preference`).
- **Real Email Gate:** Emails (`ORDER_CONFIRMED`, `SHIPMENT_DISPATCHED`, `ORDER_CANCELLED`, `DELIVERY_CARE_REVIEW`) are queued/dispatched **only when the customer supplied a genuine email address**. Synthetic `@customer.nava-creations.com` addresses are never generated.
- **No Unverified Claims:** Templates never reference third-party vendor names or unverified retail street addresses.

---

## 2. Approved Utility Templates

### Template 1: `nava_order_received_v2` (Order Placed / Awaiting Verification or COD)
- **Category:** `UTILITY` (`en_IN`)
- **Parameters:** `{{1}} Customer Name`, `{{2}} Order Number`, `{{3}} Formatted Amount`, `{{4}} Tracking URL`
- **Body Preview:**
  > Namaste {{1}}, thank you for ordering from NAVA CREATIONS Bengaluru. We received your order {{2}} for {{3}}. View your live status & payment hold here: {{4}}.

### Template 2: `nava_payment_confirmed_v2` (Server-Verified Payment / Confirmed COD)
- **Category:** `UTILITY` (`en_IN`)
- **Parameters:** `{{1}} Customer Name`, `{{2}} Order Number`, `{{3}} Formatted Amount`, `{{4}} Tracking URL`
- **Body Preview:**
  > Namaste {{1}}, your NAVA CREATIONS order {{2}} ({{3}}) is confirmed! Our Bengaluru artisans are hand-finishing your pieces. Track live updates: {{4}}. Tip: Keep Kundan & silk thread bangles away from perfume & moisture.

### Template 3: `nava_order_dispatched_v2` (Courier Dispatched with AWB)
- **Category:** `UTILITY` (`en_IN`)
- **Parameters:** `{{1}} Customer Name`, `{{2}} Order Number`, `{{3}} Courier Partner`, `{{4}} AWB Code`, `{{5}} Tracking URL`
- **Body Preview:**
  > Good news {{1}}! Your NAVA CREATIONS keepsake box ({{2}}) has dispatched via {{3}} (AWB: {{4}}). Track live delivery: {{5}}.

### Template 4: `nava_care_and_review_day7_v2` (Post-Delivery Care Guide & Verified Review Request — Day +7)
- **Category:** `UTILITY` (`en_IN`)
- **Parameters:** `{{1}} Customer Name`, `{{2}} Order Number`, `{{3}} Verified Review URL`
- **Body Preview:**
  > Namaste {{1}}, we hope your NAVA CREATIONS bangles from order {{2}} arrived safely! Remember to store them flat in your keepsake box after air-drying. Loved the wrist fit? Share a verified review (and optional wrist photo): {{3}}. Reply STOP to opt out of WhatsApp updates.
