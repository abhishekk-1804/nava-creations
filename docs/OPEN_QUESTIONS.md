# NAVA Creations v2 — Open Questions & Engineering Decisions Log

_Last updated: Phase 10 Final Audit (`feat/nava-v2`)_

## 1. Confirmed Engineering & Architecture Decisions

- **Dual database boundary (`nava_gateb_test` vs `nava_prototype_dev`):** `scripts/build-with-test-db.js` and `scripts/run-e2e-suite.js` strictly guard against touching `nava_prototype_dev` and operate exclusively on `nava_gateb_test` using `nava_app` (non-owner DML + RLS). Real/staging database rollout must follow `docs/APPLY_TO_REAL_DB.md`.
- **RBAC across admin portals:** `ORDER_OPERATOR` may inspect `/admin/payments`, `/admin/orders`, `/admin/inventory`, `/admin/reviews`, and `/admin/audit`, while mutations such as approving/rejecting UTR payments (default `paymentApproverRoles: ['SUPER_ADMIN', 'STORE_MANAGER']`), updating DB stock quantities, and moderating reviews return `403 Forbidden` for `ORDER_OPERATOR`.
- **12-digit UTR & payment state machine:** UPI manual confirmations enforce `^\d{12}$`, duplicate rejection (`409 Conflict`), empty-by-default admin bank-reference verification (`422` if blank), server-anchored 15-minute `reservationExpiresAt` stock holds, dedicated `under_review` / `expired` / `amount_mismatch` / `paid_late` / `refund_pending` / `refunded` states, and deferred wallet cashback (`DELIVERED` + `returnWindowDays`).
- **Honest reviews & claims posture:** All fabricated ratings/testimonials were stripped (`ReviewService` reads genuine persisted reviews only; JSON-LD omits `aggregateRating`/`review` when count is 0), unimplemented Cards/NetBanking radio was removed from `/checkout`, and vendor/dev jargon (`BharatPe`, `NPCI`, `Fast2SMS`, `Meta Cloud API`, `Resend`, `Sovereign`, `100% Insured`) was removed from customer UI and emails.

## 2. Open Owner Decisions Before General Launch

1. **GST Registration & Tax Invoice Formatting (`gstStatus`):** Currently set to `none` so documents render honestly as `ORDER RECEIPT` without synthetic tax invoices. Confirm GSTIN, HSN codes, CGST/SGST/IGST logic, and sequential GST invoice numbering with a Chartered Accountant before switching `gstStatus` in `/admin/settings`.
2. **Transit Insurance Claim Verification:** `"100% Insured Delivery"` was replaced with `"Protective keepsake box packaging"`. Provide courier transit insurance policy confirmation if insured shipping copy should be restored.
3. **Cards / Net Banking Payment Gateway Integration:** Choose and onboard a PCI-compliant gateway (Razorpay, Cashfree, or PayU) with verified webhook signatures before re-enabling card/netbanking payment methods at `/checkout`.
4. **Live Messaging Provider Keys & Meta Template Approval:** Provision `WHATSAPP_CLOUD_TOKEN` / `WHATSAPP_PHONE_NUMBER_ID` (and submit the 4 templates in `docs/whatsapp-templates.md` to Meta Business Manager) plus `RESEND_API_KEY` or `SMTP_*` credentials; until then, outbound dispatches stay safely recorded as `QUEUED`.
5. **GA4 & Meta Pixel Measurement IDs + Consent Mode:** Configure `NEXT_PUBLIC_GA4_ID` and `NEXT_PUBLIC_META_PIXEL_ID`, and decide whether `analyticsConsentRequired` in `/admin/settings` should be toggled `true` by default on launch (`docs/TRACKING_PLAN.md`).
6. **`xlsx` Client Export Package Policy:** `xlsx` (`apps/web/lib/export-reports.ts`) carries 2 npm high advisories with no upstream npm fix; it is used solely for admin outbound `.xlsx` creation alongside RFC 4180 CSV export (`/admin/orders`). Decide whether to keep admin `.xlsx` export or migrate to `exceljs`/CSV-only post-launch.
7. **Shop/PDP Streaming Metadata SEO Score (`92` vs `100`):** Next.js 15 streams dynamic `metadata` when `loading.tsx` Suspense boundaries wrap `force-dynamic` routes (`/shop`, `/products/[slug]`), causing Lighthouse's initial-HTML `meta-description` audit to report `92` even though `generateMetadata` / `metadata` emits `<meta name="description">`. Decide post-launch whether to convert `/shop` header/meta shell to avoid streaming metadata placement or accept streamed SSR metadata.
