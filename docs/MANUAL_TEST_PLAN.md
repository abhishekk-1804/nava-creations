# NAVA CREATIONS — V5 Manual Test Plan

## 1. Storefront & Checkout
1. **Store Switch (`PAUSED`):** In `/admin/settings`, set Store Status to `PAUSED`, save, and visit `/shop`. Verify the calm pause banner appears while browsing works, `POST /api/orders` + `POST /api/quotes/[token]/accept` return `503`, and `POST /api/enquiries` stays `201` with `storePausedNote`. Restore to `OPEN`.
2. **COD Eligibility:** On `/checkout`, enter a pincode in `codBlockedPincodes` -> verify calm explanation and UPI suggestion.
3. **Hidden ₹1 Product:** Search `Rupee` on `/shop` and check `/sitemap.xml` -> verify `nava-1-rupee-upi-trial-bangle` (`NAV-DEMO-UPI-001`) is absent.

## 2. Admin Security & Money Controls
4. **High-Risk Settings:** Log in as `STORE_MANAGER` -> verify `PATCH /api/admin/settings` for `upiVpa` returns `403`. Log in as `SUPER_ADMIN` -> verify 5-minute re-auth + typed VPA confirmation are required, `isMerchantConfirmed` clears automatically, and the 72h alert banner appears.
5. **2FA & Staff:** Enable TOTP 2FA on `/admin/security`, verify recovery codes, and test `/admin/staff` temp password + disable session revocation.
6. **Payment Queue & Bank Matcher:** Open `/admin/payments`, verify 30s auto-refresh toggle, upload a bank CSV, verify `"Statement match"` badge appears without auto-approving, and approve manually with a mandatory UTR reference.

## 3. Back-Office UX & Readiness
7. **Admin UX:** Verify grouped nav (`Sell`, `Catalogue`, `Marketing`, `Settings & Safety`), global search (`NAV-...`), tabbed `/admin/settings` with `Unsaved changes` + `Reset to saved`, human-readable `/admin/audit` + CSV export (`SUPER_ADMIN`), and live `/admin/system` probes.
8. **Go-Live Readiness:** Open `/admin/readiness`, inspect readiness score and Top 3 Recommended Fixes, and run `node scripts/list-test-data.js`.
