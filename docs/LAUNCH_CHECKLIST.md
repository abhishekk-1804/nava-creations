# NAVA CREATIONS — Production Launch Checklist

- [ ] **Database & Migrations:** Apply all Prisma migrations through `2026112704_v5_part5_owner_alerts` (`docs/APPLY_TO_REAL_DB.md`) and verify 36 RLS-protected tables.
- [ ] **Secrets & Environment:** Set `NODE_ENV=production`, `JWT_SECRET`, `ADMIN_TOTP_ENCRYPTION_KEY`, `CRON_SECRET`, `RESEND_API_KEY`, and R2/S3 env vars (`S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `MEDIA_PUBLIC_BASE_URL`).
- [ ] **Image Storage:** Verify `/admin/system` shows `S3 (Configured)` and zero mock fallback.
- [ ] **Payment & Merchant Confirmation:** Set real merchant `upiVpa` + `merchantName`, confirm live ₹1 test, verify `isMerchantConfirmed = true`, and delete/archive the ₹1 trial product (`docs/GO_LIVE_DATA_CLEANUP.md`).
- [ ] **Owner Security:** Enable TOTP 2FA for all `SUPER_ADMIN` accounts (`/admin/security`), set `ownerAlertEmail` & `dailySummaryHourIst` (`09:00`), and verify `/admin/readiness` score is 100%.
- [ ] **Test Data Hygiene:** Run `node scripts/list-test-data.js` and confirm zero leftover test orders/accounts.
- [ ] **Store Open:** Confirm `storeStatus` is `OPEN` in `/admin/settings`.
