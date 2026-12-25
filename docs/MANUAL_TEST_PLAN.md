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

---

## 4. Owner Real-VPA UPI Acceptance Checklist (Phase 1 — C10)
*(Must be performed manually by the Studio Owner with a live bank-verified VPA before go-live. Automated Playwright tests never claim third-party UPI app compatibility without physical device verification.)*

9. **Admin UPI Configuration (No Code Edits):** In `/admin/settings?tab=payments`, confirm `UPI Account Mode` (`Standard UPI VPA` vs `Verified Merchant / Acquirer QR`), Beneficiary Display Name, live Studio VPA, optional Payment Instructions, and WhatsApp Concierge number. Verify with the issuer bank/provider that the account is approved for commercial D2C collections, then activate using step-up 5-minute password re-authentication + 2FA + typed VPA confirmation.
10. **Customer Payment Controls on Phone (`390px` / `430px`) & Desktop (`1440px`):** Place an order (`/checkout`), land on `/orders/[orderNumber]`, and verify:
    - Desktop hides `Open UPI App`, makes the Scannable QR primary (`Scan with GPay, PhonePe, Paytm, or BHIM on your phone`), and shows `UPI ID`, `Exact Amount`, and canonical single-prefix `Payment Note` (`NAV-...`, never `NAVA-NAV-...`) with inline Copy controls and expanded `12-digit UPI Reference / RRN` input.
    - Mobile shows `Open UPI App to Pay` + 1-tap app launchers AND keeps Scannable QR + inline Copy controls visible below without horizontal scroll.
    - Header shows `Complete Payment to Confirm Order` + `Awaiting your payment` while unpaid (never "Order Confirmed"), transitioning to `Payment Under Verification` once RRN is submitted.
    - Public `/track` requires 2-step 6-digit OTP verification and displays milestone/courier progress without full street address, phone, email, UTR/RRN, or invoice access.
11. **Live ₹1 End-to-End Physical Device Compatibility Checklist (Real Studio VPA — Required Before Go-Live):**
    *(Automated Playwright checks verify canonical RFC 3986 QR payload + deep-link structure; actual Indian UPI app acceptance MUST be signed off manually on physical phones with the real bank-approved VPA before public launch.)*
    - [ ] **Google Pay (GPay):** Scan desktop QR from a second phone AND tap `Open UPI App` on mobile; confirm recipient name, exact `₹` amount, and `Payment Note` (`NAV-...`) render cleanly without errors; record 12-digit RRN.
    - [ ] **PhonePe:** Scan desktop QR AND test `Open UPI App` + manual `UPI ID` / `Exact Amount` / `Payment Note` copy fallback; verify amount and recipient name match.
    - [ ] **Paytm:** Scan desktop QR AND test `Open UPI App` + manual copy fallback; verify amount (`%20` spaces, no URI failure) and recipient name match.
    - [ ] **BHIM UPI:** Scan desktop QR AND test `Open UPI App` + manual copy fallback; verify clean `upi://pay` parsing and payment note match.
12. **Expanded UTR Submission, Cancellation Lock & Bank Reconciliation:** On `/orders/[orderNumber]`, enter the real 12-digit RRN into the already-expanded UTR field -> submit -> verify `Payment Under Verification` badge appears and one-click `Cancel Order` is replaced by `Request Order Cancellation`. In `/admin/payments`, confirm no Bulk Approve button exists, inspect any `DUPLICATE_RRN_COLLISION` warnings if tested, match against the real bank statement, and approve manually by entering the exact bank RRN.
13. **Mobile UPI App Redirect Pills (`<768px`) & Balanced Desktop Layout (`1440px`):** Open `/orders/[orderNumber]` on a mobile browser (`390px`), confirm `Pay with UPI App (₹X)` + 1-tap `GPay`, `PhonePe`, `Paytm`, `BHIM` buttons open the respective UPI app with exact amount and `NAV-...` note; confirm on `1440px` desktop those mobile redirect buttons and fallback sentence are hidden and `Shipping Destination` sits cleanly under `Order Breakdown`.
14. **Multi-Channel Transactional Notifications & Admin Resend:** Verify `/admin/settings?tab=alerts` shows accurate Email, WhatsApp Automation, and India TRAI DLT SMS status (`Configured` vs `Not Configured`). Place a test order, submit UTR, approve payment, dispatch with AWB, and inspect **Admin → Orders → [Order Detail] → Customer Notifications**: verify honest delivery statuses, test **Resend Email** and ₹0 **1-Tap Studio WhatsApp Quick-Send** buttons (`Payment Reminder`, `Order Confirmed`, `Shipping / AWB`, `Cancellation`), and confirm customer `/track?order=<ORDER_NUMBER>` opens with prefilled Order Number + OTP verification.


---

## 5. Customer Account Hub, Saved Bangle Size Profiles & Mobile Storefront (Phases 2–4)
15. **Auth Security, Redirects & Session Revocation:**
    - Visit `/login?redirect=//evil.com` and `/login?redirect=/\evil.com` -> verify Sign In lands on `/account`, never an off-origin URL.
    - Toggle Show/Hide password on Login and Create Account tabs (`>=44px` target).
    - Trigger `/api/auth/forgot-password` and complete reset via `/login?resetToken=...` -> confirm older signed-in sessions are immediately revoked (`401`).
    - On `/account/profile`, click **Sign Out of All Devices** -> verify all other active devices lose access immediately.
16. **Saved Bangle Size Profiles & Strict Variant Matching (`/account/size-profiles` + PDP):**
    - Add a profile (`"Mother Gift"`, `Size 2.10`, `Folded Hand`, `Comfortable`) -> confirm `Size 2.10` (`66.7 mm`) is stored and displayed verbatim as `2.10` (never `2.1`).
    - Open a product lacking `2.10` and tap **Mother Gift (2.10)** under **Use My Saved Size** -> confirm the explicit unavailable warning appears and the selected variant does NOT silently switch to another size.
    - Tap a matching saved size (`2.6`) -> confirm Size `2.6` selects cleanly, add to bag, and check Cart Drawer + Checkout preserve `Size 2.6`.
17. **Orders, Receipt Gating, Reorder & Wishlist (`/account/orders`, `/account/wishlist`):**
    - Save an item to wishlist while logged out, then sign in and visit `/account` -> confirm local guest wishlist merges automatically to your account and header heart count updates.
    - Verify **View Receipt** remains hidden for unpaid/unshipped orders and unlocks once payment is verified or delivered/collected; click **Reorder in Same Size** and verify your bag keeps the original bangle size.
18. **Mobile Storefront Polish (`390px` & `412px`):**
    - On `/shop`, tap **Filters** -> confirm slide-up bottom sheet opens cleanly with sizes `2.2`–`2.14` and Apply/Reset controls.
    - On Cart Drawer -> confirm dynamic free-shipping progress bar updates from `/api/settings` and coupon validation previews savings.
    - On `/checkout` -> confirm collapsible bag summary sits cleanly at the top, `"+ Add New Address"` saves to `/api/addresses`, form inputs are `>=16px` without zoom, and zero horizontal scrolling occurs across `390px`, `412px`, `768px`, `1280px`, and `1440px`.

---

## 6. Owner Telegram Alerts, Delivery Health & Test-Alert Controls (Part C)
19. **Telegram Bot Setup & 1-Click Test Alert (Throwaway Bot for Local Checks):**
    - Create a separate throwaway bot via `@BotFather` (never commit tokens or place them in `.env.test`), set `TELEGRAM_BOT_TOKEN` and comma-separated `TELEGRAM_CHAT_ID` on your staging/prod server, and restart.
    - Open `/admin/settings?tab=alerts` -> confirm **Owner Telegram Push** displays `Configured (N chat(s))` with zero raw token or chat ID visible, then click **Send Test Telegram Alert** and **Send Test Email Alert** -> confirm real alerts arrive on your lock screen / inbox.
    - Verify zero-PII content: lock-screen message shows only `[URGENT]`, action label, `₹` INR amount, `NAV-...`, city/state, optional exception flag, and an `/admin/...` link (no customer full name, phone, street address, raw UTR, or `wa.me` link). Tap the link while signed out -> confirm `/admin/login` redirects back safely to `/admin/payments` or `/admin/orders/[id]`.
20. **Dashboard Delivery Health & RBAC:**
    - Log in as `SUPER_ADMIN` or `STORE_MANAGER` -> open `/admin` -> confirm **Message & Email Health** card shows today's live sent/failed/bounced counts, 15-minute background delivery worker health, and Email / Telegram Alerts / WhatsApp badges, with zero horizontal scrolling on `1440px` and `390px`.
    - Log in as `CATALOG_EDITOR` -> confirm **Message & Email Health** card is hidden on `/admin` and `POST /api/admin/settings/test-alert` returns `403`.
