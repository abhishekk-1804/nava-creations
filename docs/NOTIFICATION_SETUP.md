# NAVA CREATIONS — Multi-Channel Notification Setup Guide

NAVA CREATIONS delivers customer order lifecycle updates across **Email**, **WhatsApp**, and **India TRAI DLT SMS** without blocking checkout or leaking sensitive payment/order tokens.

> **Honest Delivery Policy:** Unconfigured channels are automatically recorded as `SKIPPED_UNCONFIGURED` in the database (`notification_deliveries`) and displayed honestly in **Admin → Settings → WhatsApp & Alerts** and **Admin → Orders → [Order Detail]**.

---

## 1. Transactional Email (Free Options Available)

Configure **either** Resend API or SMTP (including Gmail App Passwords). If `RESEND_API_KEY` is valid, Resend is used; otherwise SMTP is used.

### Option A — Resend HTTP API (Free tier: 3,000 emails/month)
```env
RESEND_API_KEY="re_xxxxxxxxxxxxxxxxx"
EMAIL_FROM="NAVA CREATIONS <orders@navacreations.in>"
```

### Option B — Free Gmail App Password SMTP
1. Enable 2-Step Verification on your studio Google Account.
2. Create a 16-character App Password under **Google Account → Security → App passwords**.
3. Configure:
```env
SMTP_HOST="smtp.gmail.com"
SMTP_PORT="587"
SMTP_USER="studio@yourdomain.com"
SMTP_PASS="xxxx xxxx xxxx xxxx"
EMAIL_FROM="NAVA CREATIONS <studio@yourdomain.com>"
```

---

## 2. WhatsApp Messaging (Official Cloud API + ₹0 1-Tap Fallback)

### Automated Dispatch (Meta WhatsApp Business Cloud API)
1. Create a Meta Business App with **WhatsApp** product enabled.
2. Approve utility templates matching:
   - `nava_order_upi_pending`
   - `nava_order_cod_confirmed`
   - `nava_payment_utr_submitted`
   - `nava_payment_verified_confirmed`
   - `nava_payment_rejected`
   - `nava_order_dispatched`
   - `nava_order_delivered`
   - `nava_cancellation_requested`
   - `nava_order_cancelled`
3. Configure:
```env
WHATSAPP_CLOUD_ACCESS_TOKEN="EAAG..."
WHATSAPP_CLOUD_PHONE_NUMBER_ID="123456789012345"
WHATSAPP_CLOUD_TEMPLATE_LANG="en"
```

### ₹0 Studio 1-Tap Quick-Send (Zero API Setup Required)
Even before Meta Cloud API credentials are added, **Admin → Payments** and **Admin → Orders → [Order Detail]** provide pre-filled `wa.me` links for Payment Reminder, Order Confirmation, Shipping/AWB, and Cancellation updates using verified `/track?order=...` links (no raw capability tokens).

---

## 3. India TRAI DLT SMS Setup & Exact Templates (<160 chars)

Under TRAI regulations in India, promotional or transactional SMS requires Principal Entity (PE) & Template registration on Jio TrueConnect / Airtel DLT / Vilpower / BSNL.

### Environment Variables (`MSG91` / `FAST2SMS` / `GENERIC_DLT`)
```env
SMS_PROVIDER="MSG91"
SMS_API_KEY="your_provider_authkey"
SMS_SENDER_ID="NAVACR"
SMS_DLT_ENTITY_ID="1701xxxxxxxxxxxxxxxx"
```

Submit these exact concise **Utility / Service Explicit** templates on your DLT portal (each under 160 characters), then set each returned DLT Template ID into the matching variable:

1. `SMS_DLT_TEMPLATE_ID_ORDER_CREATED_UPI_PENDING`
   > `NAVA CREATIONS: Order {#var#} (Rs.{#var#}) awaits UPI payment & 12-digit UTR. Track: {#var#}`
2. `SMS_DLT_TEMPLATE_ID_ORDER_CREATED_COD_CONFIRMED`
   > `NAVA CREATIONS: COD Order {#var#} (Rs.{#var#}) confirmed. Handcrafting begins shortly. Track: {#var#}`
3. `SMS_DLT_TEMPLATE_ID_PAYMENT_UTR_SUBMITTED`
   > `NAVA CREATIONS: UTR {#var#} received for {#var#}. Verification takes 2-4 business hours. Track: {#var#}`
4. `SMS_DLT_TEMPLATE_ID_PAYMENT_VERIFIED_CONFIRMED`
   > `NAVA CREATIONS: Payment verified for {#var#} (Rs.{#var#}). Order confirmed & being crafted! {#var#}`
5. `SMS_DLT_TEMPLATE_ID_PAYMENT_REJECTED`
   > `NAVA CREATIONS: Payment ref on {#var#} not verified. Message studio WhatsApp if debited. Info: {#var#}`
6. `SMS_DLT_TEMPLATE_ID_ORDER_DISPATCHED`
   > `NAVA CREATIONS: Order {#var#} dispatched via {#var#} AWB {#var#}. Track: {#var#}`
7. `SMS_DLT_TEMPLATE_ID_ORDER_DELIVERED`
   > `NAVA CREATIONS: Order {#var#} delivered! Care tips & order details: {#var#}`
8. `SMS_DLT_TEMPLATE_ID_CANCELLATION_REQUESTED`
   > `NAVA CREATIONS: Cancellation request logged for {#var#}. Studio will update after bank review. {#var#}`
9. `SMS_DLT_TEMPLATE_ID_ORDER_CANCELLED`
   > `NAVA CREATIONS: Order {#var#} cancelled. Refunds (if paid) take 3-5 working days. {#var#}`

---

## 4. Notification Security Guarantees

- Customer emails, WhatsApp copy, and SMS **never** contain `guestAccessToken`, raw capability cookie values, `?token=` query params, or unmasked 12-digit UTRs (UTR values are masked as `••••••••1234`).
- External links route buyers to `/track?order=<ORDER_NUMBER>`, which enforces OTP ownership verification before showing order status.
