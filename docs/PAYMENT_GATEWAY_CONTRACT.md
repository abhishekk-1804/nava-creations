# NAVA CREATIONS V5 — Payment Gateway Readiness Contract

This document defines the architectural boundary for integrating any future third-party payment gateway (e.g., Razorpay, Cashfree, or PhonePe PG) via `packages/domain/src/payment/gateway-contract.ts`.

> **Current Release Status:** Direct UPI + Manual Bank Reconciliation remains the sole active digital payment flow in V5. Zero third-party gateway toggles, credentials, or simulated auto-confirmations exist in shipped runtime code.

---

## Mandatory Security & Reconciliation Rules

1. **Server-Authoritative Order Creation (`assertServerAuthoritativeOrderInput`)**:
   - All gateway provider orders MUST be created strictly server-side using `Order.totalPaise` (positive integer paise) and `currency: 'INR'`.
   - Client-supplied totals, amounts, or currency codes MUST NEVER be forwarded to a gateway API.
   - Every creation call requires an explicit idempotency key.

2. **Zero Trust in Browser Redirects (`trustFrontendRedirect: false`)**:
   - Browser return URLs, URL query fragments (`payment_status=success`), and client JS callbacks NEVER mark an order paid, NEVER trigger confirmation emails, and NEVER confirm stock reservations.
   - Redirect landing only triggers a read-only server status poll (`GET /api/orders/[orderNumber]/payment-status`).

3. **Raw-Body Webhook HMAC Verification (`verifyGatewayWebhookContract`)**:
   - Signature verification MUST read the raw unparsed HTTP request body buffer/text directly (`request.text()`), compute the provider HMAC using the server webhook secret, and compare digests in constant time (`crypto.timingSafeEqual` / `constantTimeHexEqual`).

4. **Timestamp & Replay Protection (`verifyWebhookTimestamp`)**:
   - Reject webhook payloads missing a timestamp or falling outside the allowed clock-skew window (default 300 seconds / 5 minutes).

5. **Idempotent Event Processing (`buildGatewayWebhookIdempotencyKey`)**:
   - Persist `GW:<PROVIDER>:<EVENT_ID>` in `webhook_events` inside the database transaction before mutating order/payment state so duplicate deliveries return `200 OK (already processed)` without double-crediting loyalty/wallet rewards or emitting duplicate notifications.

6. **Exact Order & Integer-Paise Reconciliation (`reconcileGatewayPaidEvent`)**:
   - Before transitioning `Payment.status` -> `VERIFIED` and `Order.status` -> `PAYMENT_CONFIRMED`, verify exact `orderNumber`, `currency === 'INR'`, `status === 'CAPTURED'`, and `event.amountPaise === Order.totalPaise`.
   - Underpaid or mismatched amounts transition to `amount_mismatch` exception handling for manual studio resolution, never to `PAYMENT_CONFIRMED`.

7. **Immutable Payment & Audit History**:
   - Preserve all `PaymentAttempt`, `WebhookEvent`, and `AuditLog` entries with raw secrets/account numbers redacted.
