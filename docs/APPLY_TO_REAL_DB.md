# Applying NAVA v2 Changes to the Real / Development Database

> **Database Discovery Summary (verified from repository `.env*` files):**
> - **Isolated Test DB (`.env.test`):** `nava_gateb_test` on `127.0.0.1:5432` (used by `build-with-test-db.js` and `run-e2e-suite.js`). All automated migrations and E2E tests in this branch ran ONLY on `nava_gateb_test`.
> - **Dev Server DB (`apps/web/.env.local` & `apps/web/.env.development.local`):** `nava_prototype_dev` on `127.0.0.1:5432` (application role `nava_app`, DDL owner `nava_migrator`).
> - **Rule:** Never run unverified schema changes directly on production or `nava_prototype_dev` without taking an external `pg_dump` first.

---

## Step 1: Take a Mandatory Pre-Migration Backup (Outside the Repo)

```bash
mkdir -p ../nava-db-backup
pg_dump -Fc -h 127.0.0.1 -U postgres -d nava_prototype_dev -f ../nava-db-backup/nava_prototype_dev_pre_v2.dump
```

(For production hosted PostgreSQL, pass `$DIRECT_URL` with `pg_dump -Fc "$DIRECT_URL" -f ../nava-db-backup/nava_prod_pre_v2.dump`.)

---

## Step 2: Apply Schema Migration (`nava_migrator` / `DIRECT_URL`)

The schema migration `packages/db/prisma/migrations/2026112501_v2_security_and_payment_state/migration.sql` is additive (`ALTER TABLE orders ADD COLUMN ...`, `CREATE TABLE otp_verifications ...`).

```bash
# Using DIRECT_URL (nava_migrator / owner credentials)
npx prisma migrate deploy --schema=packages/db/prisma/schema.prisma
```

---

## Step 3: Apply & Verify RLS Policies for `nava_app`

Every new table (`otp_verifications`) must have RLS enabled and an explicit `nava_app_all` policy so the restricted runtime role `nava_app` can read/write application rows while `anon` and `authenticated` remain denied:

```bash
# Review scripts/apply-gateb-rls-roles.js before executing against your target DB
psql "$DIRECT_URL" -c "ALTER TABLE otp_verifications ENABLE ROW LEVEL SECURITY;"
psql "$DIRECT_URL" -c "CREATE POLICY nava_app_all ON otp_verifications FOR ALL TO nava_app USING (true) WITH CHECK (true);"
psql "$DIRECT_URL" -c "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE otp_verifications TO nava_app;"
```

Verify RLS enforcement:
- `nava_app` cannot run `DROP TABLE` / `ALTER TABLE` / `TRUNCATE`.
- `anon` and `authenticated` cannot query `orders`, `payments`, `users`, or `otp_verifications`.

---

## Step 4: Backfill Sequential Order Numbers (Non-Guessable Public IDs)

Migrate any existing sequential `NAV-YYYY-XXXX` rows so `legacy_order_number` stores the old code and `order_number` receives a random non-guessable 12-character `NAV-*` identifier (and re-run `scripts/apply-gateb-rls-roles.js` on `nava_gateb_test` / target DB if needed):

```sql
UPDATE orders
SET
  legacy_order_number = order_number,
  order_number = 'NAV-' || UPPER(SUBSTRING(MD5(RANDOM()::text || id::text) FROM 1 FOR 12))
WHERE legacy_order_number IS NULL
  AND order_number ~ '^NAV-[0-9]{4}-[0-9]{4}$';
```

---

## Step 5: Purge Synthetic Test Artifacts (If Present in Target DB)

Inspect first (READ-ONLY) before deleting any test rows:

```sql
SELECT id, name, slug FROM categories
WHERE name LIKE 'Test Category%'
   OR name LIKE 'Variants Cat %'
   OR name LIKE 'Inv Cat %'
   OR name LIKE 'Integration Test%'
   OR slug LIKE 'test-cat-%';
```

Only delete confirmed test fixtures after inspecting the output.

---

## Reversible Rollback Procedure

If rollback is required after migration:

```bash
pg_restore -c -h 127.0.0.1 -U postgres -d nava_prototype_dev ../nava-db-backup/nava_prototype_dev_pre_v2.dump
```
