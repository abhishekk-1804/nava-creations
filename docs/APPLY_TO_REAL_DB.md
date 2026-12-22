# Applying NAVA v2 Changes to the Real / Development Database

> **Database Discovery Summary (verified from repository `.env*` files):**
> - **Isolated Test DB (`.env.test`):** `nava_gateb_test` on `127.0.0.1:5432` (used by `scripts/build-with-test-db.js` and `scripts/run-e2e-suite.js`). All automated migrations and E2E suites in `feat/nava-v2` ran strictly against `nava_gateb_test`.
> - **Dev Server DB (`apps/web/.env.local` & `apps/web/.env.development.local`):** `nava_prototype_dev` on `127.0.0.1:5432` (runtime role `nava_app`, DDL owner `nava_migrator`).
> - **Rule:** Never run unverified schema changes directly on production or `nava_prototype_dev` without taking an external `pg_dump` backup outside the repository first.

---

## Step 1: Take a Mandatory Pre-Migration Backup (Outside the Repo)

```bash
mkdir -p ../nava-db-backup
pg_dump -Fc -h 127.0.0.1 -U postgres -d nava_prototype_dev -f ../nava-db-backup/nava_prototype_dev_pre_v2.dump
```

(For hosted production PostgreSQL, run `pg_dump -Fc "$DIRECT_URL" -f ../nava-db-backup/nava_prod_pre_v2.dump`.)

---

## Step 2: Test on a Scratch Copy & Apply Schema Migrations (`nava_migrator` / `DIRECT_URL`)

Always restore your backup into a disposable scratch database and run migrations twice (to verify idempotency) before touching the real database:

```bash
createdb -h 127.0.0.1 -U postgres nava_migration_scratch
pg_restore -c -h 127.0.0.1 -U postgres -d nava_migration_scratch ../nava-db-backup/nava_prototype_dev_pre_v2.dump
DIRECT_URL="postgresql://nava_migrator:<password>@127.0.0.1:5432/nava_migration_scratch" npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma
DIRECT_URL="postgresql://nava_migrator:<password>@127.0.0.1:5432/nava_migration_scratch" npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma
dropdb -h 127.0.0.1 -U postgres nava_migration_scratch
```

Migrations included on `feat/nava-v2`:
1. `packages/db/prisma/migrations/2026112501_v2_security_and_payment_state/migration.sql` — additive `orders` columns (`payment_state`, `timer_paused_at`, `verification_deadline_at`, `legacy_order_number`, `idempotency_key`), `payments_verified_transaction_id_key` unique index on `payments(verified_transaction_id)`, and `otp_verifications` table.
2. `packages/db/prisma/migrations/2026112502_wallet_ledger_table/migration.sql` — normalized `wallet_ledger` table with positive-amount & direction checks, unique `idempotency_key`, idempotent backfill from legacy `audit_logs` (`entity = 'WALLET_LEDGER'`), and `nava_app` RLS policies.
3. `packages/db/prisma/migrations/2026112601_v3_product_genuine_mrp/migration.sql` — additive `products.is_genuine_mrp BOOLEAN NOT NULL DEFAULT false` column for V3 honest MRP strike-through & discount gating.
4. `packages/db/prisma/migrations/2026112701_v5_part1_security_and_staff/migration.sql` — V5 Part 1 additive columns on `users` (`totp_secret_encrypted`, `totp_enabled`, `totp_recovery_hashes`, `must_change_password`, `last_login_at`) and `admin_sessions` (`last_seen_at`, `totp_verified_at`, `reauth_at`).
5. `packages/db/prisma/migrations/2026112702_v5_part2_products_and_media/migration.sql` — V5 Part 2 additive columns on `products` & `product_variants` plus `slug_redirects` table with `nava_app_all` RLS policy.
6. `packages/db/prisma/migrations/2026112703_v5_part3_cod_and_payment_methods/migration.sql` — V5 Part 3 additive COD courier remittance columns on `payments` (`cod_remittance_status`, `cod_remittance_ref`, `cod_remitted_at`, `cod_remitted_paise`, `cod_remitted_by_user_id`).
7. `packages/db/prisma/migrations/2026112704_v5_part5_owner_alerts/migration.sql` — V5 Part 5 `admin_notifications` table with `nava_app_all` RLS policy.
8. `packages/db/prisma/migrations/2026112801_v5_finish_notifications/migration.sql` — V5 Finish Step 2 additive columns on `admin_notifications` (`event_key`, `occurrence_count`, `read_at`, `is_test`, `updated_at`) plus deduplication & test-suppression indexes.
9. `packages/db/prisma/migrations/2026112802_v5_finish_step4_ops/migration.sql` — V5 Finish Step 4 enquiry enum transition (`WON` → `ACCEPTED` unless already converted via quote order → `CONVERTED`; `CLOSED` → `LOST`), enquiry CRM columns (`assigned_to_user_id`, `follow_up_at`, `internal_notes`), `categories` (`image_url`, `display_order`), and `collections` (`publish_at`).
10. `packages/db/prisma/migrations/2026112901_v5_finish_step6_test_markers/migration.sql` — V5 Finish Step 6 additive `is_test BOOLEAN NOT NULL DEFAULT false` isolation markers and indexes on `users`, `enquiries`, and `coupons`.
11. `packages/db/prisma/migrations/2026120101_v5_lookbook_versions/migration.sql` — Versioned `lookbook_versions` PDF studio table with SHA-256 checksum & `nava_app_all` RLS.
12. `packages/db/prisma/migrations/2026120102_v5_product_test_flag/migration.sql` — Additive `products.is_test` test-catalog isolation column and index.
13. `packages/db/prisma/migrations/2026120103_v5_inventory_optimistic_version/migration.sql` — Additive `inventory_items.version` optimistic lock column for transactional stock adjustments.
14. `packages/db/prisma/migrations/2026120104_v5_payment_config_versions/migration.sql` — `payment_config_versions` table (`nava_app_all` RLS) + immutable `orders.payment_config_version_id`, `orders.payment_instruction_snapshot`, `payments.payment_config_version_id`.
15. `packages/db/prisma/migrations/2026120105_v5_campaigns_and_promotions/migration.sql` — `campaigns` & `coupon_redemptions` tables (`nava_app_all` RLS) + extended `coupons` rules/margin/campaign columns + `orders.campaign_id` & `orders.promotion_snapshot`.
16. `packages/db/prisma/migrations/2026120106_v5_attribution_and_ad_spend/migration.sql` — `ad_spend_entries` table (`nava_app_all` RLS) + `orders.first_touch_utm` & `orders.last_touch_utm`.

```bash
# Apply to target real database using DIRECT_URL (nava_migrator / table owner)
npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma
```

---

## Step 3: Apply & Verify RLS Policies for `nava_app`

Ensure `otp_verifications` and `wallet_ledger` both have RLS enabled, `nava_app_all` policy active, and `anon` / `authenticated` revoked:

```bash
psql "$DIRECT_URL" -c "ALTER TABLE otp_verifications ENABLE ROW LEVEL SECURITY; ALTER TABLE wallet_ledger ENABLE ROW LEVEL SECURITY;"
psql "$DIRECT_URL" -c "REVOKE ALL ON TABLE otp_verifications, wallet_ledger FROM anon, authenticated;"
psql "$DIRECT_URL" -c "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE otp_verifications, wallet_ledger TO nava_app;"
```

Verify RLS boundaries (`scripts/verify-gateb-roles-and-rls.js` validates this against `nava_gateb_test`):
- `nava_app` cannot execute DDL (`DROP TABLE` / `ALTER TABLE` / `TRUNCATE`) or read `_prisma_migrations`.
- `anon` and `authenticated` cannot query `orders`, `payments`, `users`, `otp_verifications`, or `wallet_ledger`.

---

## Step 4: Backfill Sequential Order Numbers (Non-Guessable Public IDs)

Migrate any historical `NAV-YYYY-XXXX` rows so `legacy_order_number` retains the legacy reference and `order_number` uses a non-guessable 12-character `NAV-*` identifier:

```sql
UPDATE orders
SET
  legacy_order_number = order_number,
  order_number = 'NAV-' || UPPER(SUBSTRING(MD5(RANDOM()::text || id::text) FROM 1 FOR 12))
WHERE legacy_order_number IS NULL
  AND order_number ~ '^NAV-[0-9]{4}-[0-9]{4}$';
```

---

## Step 5: Inspect & Clean Synthetic Test Fixtures (If Present)

Always inspect read-only before removing any test rows:

```sql
SELECT id, name, slug FROM categories
WHERE name LIKE 'Test Category%'
   OR name LIKE 'Variants Cat %'
   OR name LIKE 'Inv Cat %'
   OR name LIKE 'Integration Test%'
   OR name LIKE 'Conc Cat%'
   OR slug LIKE 'test-cat-%';
```

---

## Step 6: Ensure Variant Inventory & Bootstrap Real Admin Accounts

1. Confirm every active `ProductVariant` has an `InventoryItem` row populated so `/admin/inventory` displays accurate live quantities.
2. Confirm no active `ADMIN` / `STAFF` user has a `null` `passwordHash` (`apps/web/lib/auth.ts` rejects all password logins when `passwordHash` is null).
3. Bootstrap production `SUPER_ADMIN` / `STORE_MANAGER` / `ORDER_OPERATOR` accounts cleanly via `scripts/create-admin.js` (never logs passwords and refuses `nava_gateb_test` without explicit `--allow-test-db`):

```bash
DIRECT_URL="$DIRECT_URL" node scripts/create-admin.js \
  --email "owner@navacreations.com" \
  --name "Studio Owner" \
  --role SUPER_ADMIN \
  --password "<min-12-char-secret-password>"
```

---

## Step 7: V3 Real UPI Default & B2B / Analytics Migrations

Additional V3 migrations (all idempotent, applied via `npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma` using `DIRECT_URL` / `nava_migrator`):
- `2026112601_v3_product_genuine_mrp`: Adds `products.is_genuine_mrp BOOLEAN NOT NULL DEFAULT false` so MRP strike-through and discount sorting only show on verified genuine MRPs.
- `2026112602_v3_store_settings_no_default_vpa`: Drops the demo default `nava.creations@bharatpe` from `store_configurations.upi_vpa` (`SET DEFAULT ''`). Before go-live, verify `store_settings` / `store_configurations` and `MERCHANT_UPI_VPA` carry your real merchant handle.
- `2026112603_v3_b2b_corporate_gifting`: Adds `QUOTED`/`WON` to `EnquiryStatus`, extends `enquiries` and `orders` with B2B/gift fields (`enquiry_category`, `company_name`, `gstin`, `quantity_estimate`, `budget_range`, `city`, `saree_match_requested`, `gift_wrap`, `gift_message`, `hide_price_on_packing_slip`, `quote_id`), and creates `saree_uploads`, `quotes`, and `quote_items` with RLS (`nava_app_all`) and `anon`/`authenticated` access revoked.
- `2026112604_v3_order_test_flag`: Adds `orders.is_test_order BOOLEAN NOT NULL DEFAULT false` (`orders_is_test_order_idx`) so studio executive analytics exclude marked test/smoke orders by default unless explicitly toggled.
- `2026112701_v5_part1_security_and_staff`: Adds `totp_secret_encrypted`, `totp_enabled`, `totp_recovery_hashes`, `must_change_password`, and `last_login_at` to `users`, plus `last_seen_at`, `totp_verified_at`, and `reauth_at` to `admin_sessions`. Run `npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma` using `DIRECT_URL` (`nava_migrator`) after backing up to an external directory.
- `2026121301_v5_phase1_upi_hardening`: Extends `payment_config_versions` (`upi_mode`, `merchant_category_code`, `upi_instructions`, `whatsapp_concierge_number`), `orders` (`cancellation_requested_at`, `cancellation_request_reason`), and `payments` (`claim_submitted_at`, `verified_credit_key` unique, `collision_flag`, `collision_resolution_status`, `collision_resolved_by_user_id`, `collision_resolved_at`, `collision_resolution_reason`) while replacing strict active `claimed_utr` uniqueness with C6 evidence preservation and single bank-credit allocation uniqueness (`verified_transaction_id` + `verified_credit_key`). Rollback SQL is stored alongside the migration at `packages/db/prisma/migrations/2026121301_v5_phase1_upi_hardening/rollback.sql`.

---

## Reversible Rollback Procedure & Staging Rehearsal

Before deploying to any production database:
1. Restore an encrypted `pg_dump -Fc` snapshot into an isolated scratch/staging DB (`nava_staging_rehearsal`).
2. Run `DIRECT_URL="..." npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma` cleanly and confirm all **41 PostgreSQL RLS policies (`nava_app_all`)** are active.
3. Verify `verify-no-test-bypass-in-build.js` exits 0 against the production build before flipping traffic.

```bash
pg_restore -c -h 127.0.0.1 -U postgres -d nava_prototype_dev ../nava-db-backup/nava_prototype_dev_pre_v2.dump
```


---

## Step 8: V5 Guest Capability & Session Reservation Migration

Apply the latest migration (`2026121401_v5_guest_capabilities_and_reservation_session`) after external backup (`pg_dump -Fc`):

```bash
DIRECT_URL="$DIRECT_URL" pnpm --filter @nava/db exec prisma migrate deploy --schema=prisma/schema.prisma
```

- Creates `guest_order_capabilities` (`id`, `order_id` FK `CASCADE`, `token_hash` unique SHA-256, `scope` `'FULL' | 'TRACK_READ'`, `expires_at`, `revoked_at`, `created_at`) with Row-Level Security (`nava_app_all`) and explicit denial on `anon` and `authenticated` roles (42 total RLS policies).
- Adds `inventory_reservations.checkout_session_key` (`TEXT`) indexed via `inv_res_checkout_sid_status_exp_idx` for session-first unpaid reservation limits.
- Rehearsal & rollback: tested forward + rollback twice against isolated `nava_scratch_test` restored from `D:\nava-db-backup\nava_gateb_test_pre_2026121401.dump`. Emergency rollback SQL lives at `packages/db/prisma/migrations/2026121401_v5_guest_capabilities_and_reservation_session/rollback.sql`.

---

## Migration 2026121402: Multi-Channel Transactional Notifications (`notification_deliveries`)

Migration folder: `packages/db/prisma/migrations/2026121402_v5_notification_deliveries`

Apply safely with `DIRECT_URL` (non-superuser `nava_migrator` or owner role):

```bash
DIRECT_URL="$DIRECT_URL" pnpm --filter @nava/db exec prisma migrate deploy --schema=prisma/schema.prisma
```

- Creates `notification_deliveries` (`id`, `order_id` optional FK `CASCADE`, `order_number`, `channel` `'EMAIL' | 'WHATSAPP' | 'SMS'`, `event_type`, `recipient`, `status` `'SENT' | 'FAILED' | 'SKIPPED_UNCONFIGURED' | 'TEST_CAPTURED'`, `provider`, `provider_message_id`, `idempotency_key` UNIQUE, `payload_preview`, `error_message`, `attempt_count`, `sent_at`, `created_at`, `updated_at`) with Row-Level Security (`nava_app_all`) and explicit denial on `anon` and `authenticated` roles (43 total RLS policies).
- Rehearsal & rollback: tested forward + rollback twice against isolated `nava_scratch_test` restored from `D:\nava-db-backup\nava_gateb_test_pre_2026121402.dump`. Emergency rollback SQL lives at `packages/db/prisma/migrations/2026121402_v5_notification_deliveries/rollback.sql`.

---

## Migration 2026121403: Customer Portal, Saved Bangle Size Profiles & Persistent Wishlist

Migration folder: `packages/db/prisma/migrations/2026121403_v5_customer_portal_wishlist_size_profiles`

Apply safely with `DIRECT_URL`:

```bash
DIRECT_URL="$DIRECT_URL" pnpm --filter @nava/db exec prisma migrate deploy --schema=prisma/schema.prisma
```

- Adds nullable `recipient_name`, `phone`, and `label` (`'Home'`) onto `customer_addresses` plus nullable `user_id` FK (`ON DELETE SET NULL`) onto `enquiries`.
- Creates `bangle_size_profiles` (strict `TEXT` `bangle_size`, `inner_diameter_mm`, `folded_hand_circumference_cm`, `measurement_method`, `fit_preference`, `is_default`) and `wishlist_items` (unique `[user_id, product_id]`), both protected with Row-Level Security (`nava_app_all`) and strict `anon` / `authenticated` denial (45 total RLS policies).
- Rehearsal & rollback: tested forward + rollback twice against isolated `nava_scratch_test` restored from `D:\nava-db-backup\nava_gateb_test_pre_2026121403.dump`. Emergency rollback SQL lives at `packages/db/prisma/migrations/2026121403_v5_customer_portal_wishlist_size_profiles/rollback.sql`.

---

## Migration 2026122201: Immutable Order Receipts, GST-Only Sequential Invoice Counter & Credit Notes

Migration folder: `packages/db/prisma/migrations/2026122201_v5_order_documents_and_invoice_sequences`

Apply safely with `DIRECT_URL`:

```bash
DIRECT_URL="$DIRECT_URL" pnpm --filter @nava/db exec prisma migrate deploy --schema=prisma/schema.prisma
```

- Creates enums `OrderDocumentType` (`ORDER_RECEIPT`, `TAX_INVOICE`, `CREDIT_NOTE`) and `OrderDocumentStatus` (`ISSUED`, `VOIDED`, `CREDITED`).
- Creates `invoice_sequences` (`financial_year` PK e.g. `'2026-27'`, `last_number` integer) for race-free atomic GST-only sequential numbering (`NV2627/00001`, `<= 16` chars).
- Creates `order_documents` (`id`, `order_id` FK `ON DELETE RESTRICT`, `order_number`, `document_type`, `document_number` UNIQUE, `financial_year`, `status`, `parent_document_id` self-FK `ON DELETE RESTRICT`, `idempotency_key` UNIQUE, `snapshot_json` immutable frozen JSONB, `reason`, `issued_by_user_id`, `issued_at`, `created_at`).
- Enables PostgreSQL Row-Level Security (`nava_app_all`) and revokes `anon` / `authenticated` access on both tables (**47 total RLS policies**).
- Rehearsal & rollback: backed up `nava_gateb_test` to `D:\nava-db-backup\nava_gateb_test_pre_2026122201.dump` (`9,571,264` bytes, `473` TOC lines), verified forward + rollback **twice** against isolated `nava_scratch_test`, dropped `nava_scratch_test`, and deployed cleanly via `prisma migrate deploy`. Emergency rollback SQL lives at `packages/db/prisma/migrations/2026122201_v5_order_documents_and_invoice_sequences/rollback.sql`.

---

## Migration 2026122202: Transactional Outbox, Email Bounce Suppressions & Worker Heartbeat

Migration folder: `packages/db/prisma/migrations/2026122202_v5_outbox_bounces_worker_heartbeat`

Apply safely with `DIRECT_URL`:

```bash
DIRECT_URL="$DIRECT_URL" pnpm --filter @nava/db exec prisma migrate deploy --schema=prisma/schema.prisma
```

- Extends `notification_deliveries` with `recipient_type`, `suppressed_reason`, `has_pdf_attachment`, `attempts`, `max_attempts`, `next_retry_at`, and `last_attempt_at` plus index `(status, next_retry_at)` for `FOR UPDATE SKIP LOCKED` polling and exponential backoff (`2m -> 10m -> 30m`).
- Creates `email_suppressions` (normalized lowercase `email`, `reason` `'BOUNCE' | 'COMPLAINT'`, `provider`, `last_event_at`, `suppressed`) and `system_heartbeats` (`job_name` PK, `last_run_at`, `last_status`, `summary_json`).
- Enables PostgreSQL Row-Level Security (`nava_app_all`) and revokes `anon` / `authenticated` access on both new tables (**49 total RLS policies**).
- Rehearsal & rollback: backed up `nava_gateb_test` to `D:\nava-db-backup\nava_gateb_test_pre_2026122202.dump` (`10,191,019` bytes, `495` TOC lines), verified forward + RLS + rollback **twice** against isolated `nava_scratch_test`, dropped `nava_scratch_test`, and deployed cleanly via `prisma migrate deploy` (33 total migrations). Emergency rollback SQL lives at `packages/db/prisma/migrations/2026122202_v5_outbox_bounces_worker_heartbeat/rollback.sql`.
