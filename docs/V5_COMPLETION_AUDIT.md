# NAVA CREATIONS — V5 Completion Audit (`Parts 1 to 8 + Patch`)

This audit records the exact implementation and test status of every V5 requirement prior to the Close-Out pass (Steps 2–8). Every `done` item cites both its implementation file and an E2E/unit test.

## Part 1 — Protect the Money & Accounts
| Requirement | Status | Implementation File(s) | Test Reference |
| :--- | :--- | :--- | :--- |
| High-risk settings restricted to `SUPER_ADMIN` + 5-min re-auth + typed VPA/bank confirm | **done** | `apps/web/app/api/admin/settings/route.ts`, `apps/web/app/api/admin/reauth/route.ts` | `v5-part1-security-and-accounts.spec.ts` #1, `v5-catchup-fixes.spec.ts` #2 |
| Auto-clear `isMerchantConfirmed` + 72h red banner + owner alert on VPA/bank change | **done** | `apps/web/app/api/admin/settings/route.ts`, `apps/web/app/admin/page.tsx`, `apps/web/lib/owner-alerts-service.ts` | `v5-part1-security-and-accounts.spec.ts` #1 |
| Admin 2FA (`otpauth` + `qrcode`, encrypted TOTP at rest, hashed recovery codes) | **done** | `apps/web/lib/totp-service.ts`, `apps/web/app/api/admin/2fa/route.ts` | `v5-part1-security-and-accounts.spec.ts` #3 |
| Enforce `require2faForApprovers` at payment approval & login when enabled | **partial** | `apps/web/app/api/admin/orders/[id]/verify-payment/route.ts` (needs login + cod-remittance + manual-mark-paid check) | `v5-part1-security-and-accounts.spec.ts` #3 (API only) |
| Idle timeout, max session lifetime, active session list & revoke | **done** | `apps/web/lib/auth.ts`, `apps/web/app/api/admin/sessions/route.ts`, `apps/web/app/admin/security/page.tsx` | `v5-part1-security-and-accounts.spec.ts` #3 |
| New-device login owner alert | **partial** | `apps/web/app/api/admin/auth/route.ts` (needs explicit new-device fingerprint check + alert) | Missing dedicated E2E |
| Staff management (`/admin/staff`): temp password, forced change, disable kills sessions, last `SUPER_ADMIN` guard | **done** | `apps/web/app/admin/staff/page.tsx`, `apps/web/app/api/admin/staff/route.ts` | `v5-part1-security-and-accounts.spec.ts` #2 |
| Customer erasure moved to `/admin/danger-zone` with re-auth + typed `ANONYMIZE` + reason | **done** | `apps/web/app/admin/danger-zone/page.tsx`, `apps/web/app/api/admin/customers/[id]/anonymize/route.ts` | `v5-part1-security-and-accounts.spec.ts` #2 |

## Part 2 — Product Management, R2/S3 Media & `sharp` Pipeline
| Requirement | Status | Implementation File(s) | Test Reference |
| :--- | :--- | :--- | :--- |
| S3/R2 adapter + `sharp` pipeline (EXIF strip, WebP variants, >8MB/SVG/animated rejected, prod refuses mock) | **done** | `apps/web/lib/image-storage.ts`, `apps/web/app/api/admin/media/upload/route.ts`, `apps/web/lib/env-validator.ts` | `v5-part2-products-and-media.spec.ts` #1 |
| Product photo uploader UI (drag/upload, reorder, set primary, alt text, `Photos x/y` checklist) | **partial** | `apps/web/components/admin/admin-edit-product-client.tsx` (basic upload; missing reorder, primary toggle, alt text editor, `Photos x/y` checklist) | Needs Step 2 UI + E2E |
| Products list filters, bulk actions, quick edit & Duplicate | **partial** | `apps/web/app/admin/products/page.tsx`, `apps/web/app/api/admin/catalog/products/bulk/route.ts` (bulk API exists; list UI missing filters, quick edit, Duplicate button) | `v5-part2-products-and-media.spec.ts` #3 (bulk API) |
| Full product form fields (made-to-order, cost price, tags, SEO, weight, COD eligibility) | **partial** | `apps/web/components/admin/admin-edit-product-client.tsx`, `apps/web/app/admin/products/new/page.tsx` (tags/weight & `new` page parity missing) | Needs Step 2 + E2E |
| Scheduled `publishAt`, `slug_redirects` 301/308, archived 404/sitemap exclusion, Danger Zone 409 guard | **done** | `apps/web/lib/catalog-service.ts`, `apps/web/app/products/[slug]/page.tsx`, `apps/web/app/api/admin/catalog/products/[id]/permanent-delete/route.ts` | `v5-part2-products-and-media.spec.ts` #2, #3, `v5-catchup-fixes.spec.ts` #3 |

## Part 3 — Payment Methods, Server-Side COD & Remittance
| Requirement | Status | Implementation File(s) | Test Reference |
| :--- | :--- | :--- | :--- |
| Payment method toggles + last-method guard + `SUPER_ADMIN` re-auth | **done** | `apps/web/lib/settings-service.ts`, `apps/web/app/api/admin/settings/route.ts` | `v5-part3-payments-and-cod.spec.ts` #1 |
| Server-side COD engine + checkout UI (`/api/checkout/cod-eligibility`) | **done** | `apps/web/lib/cod-eligibility.ts`, `apps/web/app/api/checkout/cod-eligibility/route.ts`, `apps/web/app/checkout/page.tsx` | `v5-part3-payments-and-cod.spec.ts` #2, `v5-catchup-fixes.spec.ts` #1 |
| Per-product & per-category COD flags in UI + pincode allow/deny lists with CSV upload | **partial** | `apps/web/components/admin/admin-edit-product-client.tsx` (product COD exists; category COD flag, pincode allowlist, and CSV upload missing) | `v5-part3-payments-and-cod.spec.ts` #2 (product/blocked pincode) |
| COD courier remittance lifecycle (`COLLECTED_BY_COURIER`, `REMITTED_TO_BANK`, `RTO_UNCOLLECTED`) | **done** | `apps/web/app/api/admin/orders/[id]/cod-remittance/route.ts` | `v5-part3-payments-and-cod.spec.ts` #3 |

## Part 4 — Orders, Fulfilment Matrix, Bulk Slips/Labels & CSV
| Requirement | Status | Implementation File(s) | Test Reference |
| :--- | :--- | :--- | :--- |
| Action-state matrix, guarded manual mark-as-paid, RBAC | **done** | `apps/web/lib/orders/fulfilment-rules.ts`, `apps/web/app/api/admin/orders/[id]/route.ts` | `v5-part4-orders-and-fulfilment.spec.ts` #1 |
| Bulk packing slips, 4x6 shipping labels, audited CSV export, Word export removed | **done** | `apps/web/app/admin/orders/bulk-packing-slips/page.tsx`, `apps/web/app/admin/orders/bulk-labels/page.tsx`, `apps/web/app/api/admin/orders/export/route.ts` | `v5-part4-orders-and-fulfilment.spec.ts` #2 |
| Order status labels with filter tabs + counts, courier list with tracking URL templates, bulk mark-as-packed | **partial** | `apps/web/components/admin/admin-orders-client.tsx` (missing filter tabs with counts, courier tracking URL templates, bulk mark-as-packed) | Needs Step 2 + E2E |

## Part 5 — Owner Alerts, Daily Summary & Bank Matcher
| Requirement | Status | Implementation File(s) | Test Reference |
| :--- | :--- | :--- | :--- |
| `admin_notifications` table + Bell, IST quiet hours, `/api/cron/daily-summary` (09:00 IST), 30s auto-refresh, Bank Statement CSV Matcher | **done** | `apps/web/lib/owner-alerts-service.ts`, `apps/web/lib/bank-statement-matcher.ts`, `apps/web/app/api/cron/daily-summary/route.ts`, `apps/web/app/api/admin/payments/bank-match/route.ts` | `v5-part5-owner-alerts.spec.ts` #1, #2 |

## Part 6 — Honest Numbers, Settings Single Sources, Store Switch & ₹1 Product
| Requirement | Status | Implementation File(s) | Test Reference |
| :--- | :--- | :--- | :--- |
| Honest `AnalyticsService` & `ExecutiveAnalytics` (`ANALYTICS_AUDIT.md`) | **done** | `apps/web/lib/analytics-service.ts`, `apps/web/components/admin/executive-analytics.tsx`, `docs/ANALYTICS_AUDIT.md` | `v5-part6-honest-numbers-and-store-switch.spec.ts` #2 |
| Single source for second WhatsApp number & bulk-tier margin warning using real cost prices | **missing** | `apps/web/lib/config.ts`, `apps/web/components/announcement-bar.tsx` (second number not in `StudioSettingsDto`; bulk-tier margin warning missing) | Needs Step 2 + E2E |
| Hidden ₹1 test product via visibility flag + admin test link (no hardcoded slug exclusion) | **partial** | `apps/web/lib/catalog-service.ts` (currently uses hardcoded slug/SKU exclusion; needs `UNLISTED`/flag + admin test link) | `v5-part6-honest-numbers-and-store-switch.spec.ts` #1 |
| Store Switch (`PAUSED` blocks checkout/quotes 503; enquiries/saree-match keep working with delayed-reply note) | **partial** | `apps/web/app/api/enquiries/route.ts` (currently blocks enquiries with 503; needs to allow enquiries with delayed-reply note while keeping checkout/quotes 503) | `v5-part6-honest-numbers-and-store-switch.spec.ts` #3 |

## Part 7 — Admin Back-Office UX Overhaul
| Requirement | Status | Implementation File(s) | Test Reference |
| :--- | :--- | :--- | :--- |
| Grouped `AdminShell` nav + badges + global search, tabbed Settings + sticky bar + reset, human `/admin/audit` + CSV, live `/admin/system`, Inventory & Reviews | **done** | `apps/web/components/admin/admin-shell.tsx`, `apps/web/components/admin/admin-settings-client.tsx`, `apps/web/components/admin/admin-audit-client.tsx`, `apps/web/app/admin/system/page.tsx` | `v5-part7-admin-ux.spec.ts` #1, #2 |
| Collections (cover image, product ordering, scheduling), Categories (archive, merge, near-duplicate warning), Promotions (computed status, search, paging, edit), Enquiries pipeline (New/Contacted/Quoted/Accepted/Converted/Lost, 1 primary action, no Convert on New) | **partial** | `apps/web/components/admin/admin-collections-client.tsx`, `apps/web/components/admin/admin-categories-client.tsx`, `apps/web/components/admin/admin-promotions-client.tsx`, `apps/web/components/admin/admin-enquiries-client.tsx` | Needs Step 2 + E2E |

## Part 8 — Go-Live Readiness & Data Hygiene
| Requirement | Status | Implementation File(s) | Test Reference |
| :--- | :--- | :--- | :--- |
| `/admin/readiness`, `scripts/list-test-data.js`, `docs/GO_LIVE_DATA_CLEANUP.md`, XSS restore check | **done** | `apps/web/app/admin/readiness/page.tsx`, `scripts/list-test-data.js`, `docs/GO_LIVE_DATA_CLEANUP.md` | `v5-part8-readiness-and-hygiene.spec.ts` #1, #2, #3 |

## Mutation Checks & Back-to-Back `--no-seed` Certification
| Requirement | Status | Notes |
| :--- | :--- | :--- |
| `docs/MUTATION_CHECK_V5.md` covering Parts 1–6 guards | **missing** | To be executed and recorded in Step 5 |
| `--no-seed` flag on `scripts/run-e2e-suite.js` + 2x back-to-back pass | **missing** | To be implemented and verified in Step 6 |
