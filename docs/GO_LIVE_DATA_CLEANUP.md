# NAVA CREATIONS — Go-Live Data Cleanup Guide

Before switching `storeStatus` to `OPEN` for public customers, clean up any verification or test records:

1. **Inspect remaining test data (read-only):**
   ```powershell
   node scripts/list-test-data.js
   ```
   This prints any `isTestOrder = true` orders, the `nava-1-rupee-upi-trial-bangle` (`NAV-DEMO-UPI-001`) verification product, sample enquiry `ENQ-2026-1001`, and internal/example test accounts without modifying the database.

2. **Delete the ₹1 verification product:**
   - Go to `/admin/products` -> open `1 Rupee UPI Trial Bangle` (`nava-1-rupee-upi-trial-bangle`).
   - Confirm the `"Test / Verification Product — Delete after test"` banner is shown.
   - If it has no real orders, delete it permanently in the Danger Zone section at the bottom of the edit page; otherwise set its status to `ARCHIVED`.

3. **Verify Go-Live Readiness:**
   - Open `/admin/readiness` and resolve all `FAIL` and `WARN` items (R2/S3 image storage, valid merchant UPI VPA + confirmation, owner 2FA, Resend email + owner alert email).
   - Ensure `storeStatus` is `OPEN` in `/admin/settings`.
