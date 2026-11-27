# NAVA Creations V5 — Admin Gap Report & Baseline Inventory

**Branch:** `feat/nava-v2`  
**Target Test DB:** `nava_gateb_test`  
**Baseline E2E Suite:** Recorded on `1fb100e` (`362 passed, 0 failed, 0 skipped` — re-verified in Part 0).

---

## 1. Specific Part 0 Audit Findings (Verified Against Code)

| Item | Status | Current Implementation & Exact File References |
| --- | --- | --- |
| Per-product COD flag | **Missing** | `Product` (`packages/db/prisma/schema.prisma:167-192`) has no COD eligibility column; `OrderService` (`apps/web/lib/order-service.ts`) only checks global `codEnabled` and `codMaxPaise`. |
| Staff & role management page | **Missing** | `UserRole` enum has `SUPER_ADMIN`, `STORE_MANAGER`, `ORDER_OPERATOR`, `CATALOG_EDITOR`, `SUPPORT_AGENT`, `CUSTOMER` (`packages/db/prisma/schema.prisma:18-25`), and `scripts/create-admin.js` creates/updates admins in CLI, but there is no `/admin/staff` UI or `/api/admin/staff` API. |
| Admin 2FA (TOTP) | **Missing** | `User` (`packages/db/prisma/schema.prisma:27-48`) has no TOTP secret, `totpEnabled`, or recovery-code fields; `apps/web/app/api/admin/auth/route.ts` verifies email + password only (`otpauth` / `qrcode` not installed). |
| Session list & idle timeout | **Partial** | `AdminSession` (`packages/db/prisma/schema.prisma:69-83`) stores `userAgent`, `ipAddress`, `isRevoked`, `expiresAt` (`12h` via `CONFIG.auth.sessionDurationSeconds` in `apps/web/lib/config.ts`). Missing: `lastSeenAt`, configurable idle timeout (`30 min`), active sessions UI/API, sign-out-device / sign-out-everywhere, and new-device login alert. |
| Owner alerts (email + WhatsApp) | **Missing** | `StudioSettingsDto` (`apps/web/lib/settings-service.ts:13-61`) has no `ownerAlertEmail` or `ownerAlertWhatsapp` fields; no VPA-change alert, new-device alert, or daily `09:00 IST` summary exists. |
| Product archive / delete / duplicate | **Partial** | `ProductStatus` (`packages/db/prisma/schema.prisma:137-141`) has `ARCHIVED`, and `DELETE /api/admin/catalog/products/[id]` exists, but `/admin/products` (`apps/web/app/admin/products/page.tsx`) shows only published products with Edit/View actions—no Archive/Restore UI, no Duplicate action, no Danger Zone typed-confirmation permanent delete, and no 409 reference guard across orders/quotes/carts/reviews/collections. |
| Image storage adapter | **Missing (Mocked)** | `apps/web/app/admin/system/page.tsx:100-102` displays `MockImageStorageAdapter Active (Cloudinary ready)`. No S3/R2 storage adapter exists for product images (`apps/web/lib/saree-upload-service.ts` only writes local files under `data/saree-uploads/` for B2B saree uploads). |
| Made-to-order fields | **Missing** | `Product` (`packages/db/prisma/schema.prisma:167-192`) has no `isMadeToOrder`, `leadTimeDays`, or `isCustomisable` columns; storefront uses global `standardLeadTimeDays` (`apps/web/lib/settings-service.ts:87`). |
| Cost price field | **Missing** | `Product` and `ProductVariant` (`packages/db/prisma/schema.prisma:167-264`) store `pricePaise` and `compareAtPricePaise` / `mrpPaise` only; no `costPricePaise` field exists. |
| Cashback % & milestone amount | **Code Constants** | Hardcoded in `apps/web/lib/wallet-service.ts:657,669` (`Math.round(order.totalPaise * 0.05)` = `5%` cashback, and `order.totalPaise >= 349900` = `₹3,499` milestone threshold for `₹250` bonus). Not configurable in `StudioSettingsDto`. |
| Second WhatsApp number in announcement bar | **Code & Config Constant** | `apps/web/lib/config.ts:19-22` (`NEXT_PUBLIC_STUDIO_PHONE_DISPLAY` defaulting to `+91 63612 00493`) and hardcoded default prop `whatsappDisplay = '+91 72046 28513 | +91 63612 00493'` in `apps/web/components/announcement-bar.tsx:17`. |
| UPI VPA single source of truth | **Split (Needs Consolidation)** | `UpiIntentService` (`apps/web/lib/upi-intent-service.ts:35`) reads `settings.upiVpa` (`SettingsService.getSettings()`), which merges `StoreConfiguration` -> `StoreSettings` -> `CONFIG.payment.upiVpa` (`process.env.MERCHANT_UPI_VPA`). Meanwhile `PaymentService.isUpiConfigured()` & `PaymentService.generateUpiInstructions()` (`apps/web/lib/payment-service.ts:141,167`) read `process.env.MERCHANT_UPI_VPA` / `CONFIG.payment.upiVpa` directly, bypassing DB settings. |

---

## 2. Parts 1–7 Readiness Matrix

### Part 1: Protect the Money and the Accounts
- **High-risk settings re-auth & typed confirmation:** Missing (`PATCH /api/admin/settings` in `apps/web/app/api/admin/settings/route.ts` checks role only; no 5-min password re-auth, no typed VPA/bank confirmation, no side-by-side diff modal).
- **VPA/bank change 72h banner, owner alert & confirmation auto-clear:** Missing.
- **VPA single source of truth + test/placeholder rejection:** Partial (`env-validator.ts` checks format on boot; `PaymentService` vs `SettingsService` split).
- **Fallback QR URL warning / removal:** Partial (`merchantQrUrl` exists in `StudioSettingsDto` and `/admin/settings`; no file-existence check or loud static-QR warning).
- **Admin 2FA (TOTP + encrypted secret + hashed recovery codes):** Missing.
- **Sessions (idle timeout, active list, sign-out-device/everywhere, new-device alert):** Partial (`AdminSession` table exists; missing `lastSeenAt`, idle timeout, UI, and alerts).
- **Staff & roles (`/admin/staff` + last-admin guard + `docs/ADMIN_ROLES.md`):** Missing.
- **Danger Zone for destructive actions (anonymise customer, delete):** Partial (`POST /api/admin/customers/[id]/anonymize` exists; no re-auth + typed confirmation Danger Zone UI).

### Part 2: Product Management
- **Products list (search, filters, inline price/stock edit, bulk actions, CSV export, mobile cards):** Partial (`/admin/products` is a basic static table of published products only).
- **Archive & permanent delete guard + slug redirects + cart cleanup:** Missing (`ProductStatus.ARCHIVED` exists in enum; no slug redirect table, no 409 reference guard, no cart auto-removal, no S3 image cleanup).
- **Add/Edit form (highlights, materials/finish, occasion/colour tags, cost price, variants empty stock, made-to-order, SEO preview, scheduled publish, readiness check, draft preview):** Partial (`admin-edit-product-client.tsx` edits name/description/price/MRP/status/featured only; missing most fields & readiness check).
- **Product Photos & S3/R2 storage adapter:** Missing (`MockImageStorageAdapter` label in `/admin/system`; no S3/R2 adapter, no `sharp` EXIF/resize pipeline, no 8-image gallery/checklist UI).

### Part 3: Payment Methods & COD Control
- **Payment methods toggle card + last-method guard:** Partial (`codEnabled` exists; UPI/bank-transfer enable toggles & last-method guard missing).
- **Server-side COD rules (min/max, per-product/category, pincode allow/deny CSV, risk list / auto-disable, made-to-order exclusion, calm checkout reason):** Partial (`codMaxPaise`, `codCourierChargePaise`, `codOtpThresholdPaise` exist; per-product/category, pincodes, risk list, and MTO exclusion missing).
- **COD lifecycle & courier remittance totals:** Missing (no courier remittance tracking / cash collected / RTO restock workflow).

### Part 4: Orders & Fulfilment
- **Humanized status labels, tabs with counts, saved views, IST date presets, paging, mobile cards:** Partial (`/admin/orders` has search, `paymentState`, `dateFrom`/`dateTo`, and mobile cards; missing tabs with counts, saved views, and full humanization).
- **Order detail (timeline, photos, masked refs, B2B GSTIN/PO, notes, audit trail):** Partial (`/admin/orders/[id]/packing-slip` and order modal/view exist; missing dedicated drawer/page with per-order audit trail).
- **Action-state matrix + manual "Mark as paid" guard:** Partial (`verify-payment` exists; `Awaiting your payment` vs `Review late payment` & guarded `Mark as paid` missing).
- **Fulfilment (Pack -> Ship with courier list/AWB -> Delivered):** Partial (`OrderStatus` has `PROCESSING`/`SHIPPED`/`DELIVERED`; courier list + AWB tracking URL template missing).
- **Bulk packing slips (gift hides prices), PDF shipping labels, bulk packed, role-limited audited CSV, remove Word export:** Partial (single packing slip & Word/PDF/Excel exports exist in `export-reports.ts`; bulk PDF labels & Word removal missing).

### Parts 5–7 (Future Batches — Noted for Reference)
- **Part 5 (Alerts & Daily 09:00 IST Summary):** Missing (will reuse `ownerAlertEmail` and `ownerAlertWhatsapp` added in Part 1).
- **Part 6 (Cashback / Milestone Settings & Storefront Config):** Partial (`wallet-service.ts` constants `5%` / `₹3,499` / `₹250` need promotion to `StudioSettingsDto`).
- **Part 7 (Coupons, Analytics & Customer CRM Enhancements):** Partial (`Coupon` model and `/admin/promotions` exist; CRM/analytics extensions pending future batch).
