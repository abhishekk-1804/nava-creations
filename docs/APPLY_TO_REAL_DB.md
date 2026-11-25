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

## Step 2: Apply Additive Schema Migration (`nava_migrator` / `DIRECT_URL`)

Migration `packages/db/prisma/migrations/2026112501_v2_security_and_payment_state/migration.sql` is additive (`ALTER TABLE orders ADD COLUMN ...`, `CREATE TABLE otp_verifications ...`).

**Note for Phases 3–10:** All Phases 3–10 features (verified photo reviews & moderation status, WhatsApp opt-out preferences, analytics consent settings, cron health telemetry, pincode checks, and audit viewer) store state inside existing schema models (`AuditLog`, `StoreSetting`, `InventoryItem`) with zero extra Prisma schema changes required beyond the Phase 1–2 migration.

```bash
# Using DIRECT_URL (nava_migrator / owner credentials)
npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma
```

---

## Step 3: Apply & Verify RLS Policies for `nava_app`

Ensure `otp_verifications` has RLS enabled and a permissive `nava_app_all` policy so runtime `nava_app` succeeds while `anon` and `authenticated` remain locked out:

```bash
psql "$DIRECT_URL" -c "ALTER TABLE otp_verifications ENABLE ROW LEVEL SECURITY;"
psql "$DIRECT_URL" -c "CREATE POLICY nava_app_all ON otp_verifications FOR ALL TO nava_app USING (true) WITH CHECK (true);"
psql "$DIRECT_URL" -c "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE otp_verifications TO nava_app;"
```

Verify RLS boundaries (`scripts/verify-gateb-roles-and-rls.js` validates this against `nava_gateb_test`):
- `nava_app` cannot execute DDL (`DROP TABLE` / `ALTER TABLE` / `TRUNCATE`).
- `anon` and `authenticated` cannot query `orders`, `payments`, `users`, or `otp_verifications`.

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

## Step 6: Ensure Variant Inventory & Real Admin Password Hashes

1. Confirm every active `ProductVariant` has an `InventoryItem` row populated so `/admin/inventory` displays accurate live quantities.
2. Confirm no active `ADMIN` / `STAFF` user has a `null` `passwordHash` (`apps/web/lib/auth.ts` rejects all password logins when `passwordHash` is null).

---

## Reversible Rollback Procedure

```bash
pg_restore -c -h 127.0.0.1 -U postgres -d nava_prototype_dev ../nava-db-backup/nava_prototype_dev_pre_v2.dump
```
