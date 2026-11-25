-- Section 5: Authoritative Wallet Ledger Table + Idempotent AuditLog Backfill + RLS

CREATE TABLE IF NOT EXISTS "wallet_ledger" (
  "id" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "user_id" TEXT,
  "amount_paise" INTEGER NOT NULL,
  "direction" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "order_reference" TEXT,
  "idempotency_key" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "wallet_ledger_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "wallet_ledger_amount_positive_chk" CHECK ("amount_paise" > 0),
  CONSTRAINT "wallet_ledger_direction_chk" CHECK ("direction" IN ('CREDIT', 'DEBIT'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "wallet_ledger_idempotency_key_key" ON "wallet_ledger"("idempotency_key");
CREATE INDEX IF NOT EXISTS "wallet_ledger_customer_id_created_at_idx" ON "wallet_ledger"("customer_id", "created_at");
CREATE INDEX IF NOT EXISTS "wallet_ledger_order_reference_idx" ON "wallet_ledger"("order_reference");

-- Idempotent migration of legacy audit_logs wallet rows into wallet_ledger (safe to re-run)
INSERT INTO "wallet_ledger" (
  "id",
  "customer_id",
  "user_id",
  "amount_paise",
  "direction",
  "reason",
  "description",
  "order_reference",
  "idempotency_key",
  "created_at"
)
SELECT
  a."id",
  a."entity_id",
  a."user_id",
  GREATEST(1, COALESCE((a."new_values"->>'amountPaise')::INTEGER, 0)),
  CASE WHEN a."action" = 'DEBIT' THEN 'DEBIT' ELSE 'CREDIT' END,
  COALESCE(a."new_values"->>'reason', 'TRANSACTION'),
  COALESCE(
    a."new_values"->>'description',
    CASE WHEN a."action" = 'DEBIT' THEN 'Order Redemption' ELSE 'Wallet Credit' END
  ),
  NULLIF(a."new_values"->>'orderNumber', ''),
  COALESCE(NULLIF(a."new_values"->>'idempotencyKey', ''), 'migrated_audit_' || a."id"),
  a."created_at"
FROM "audit_logs" a
WHERE a."entity" = 'WALLET_LEDGER'
  AND a."entity_id" IS NOT NULL
  AND COALESCE((a."new_values"->>'amountPaise')::INTEGER, 0) > 0
ON CONFLICT ("idempotency_key") DO NOTHING;

-- Configure PostgreSQL Row Level Security & role privileges for nava_app / nava_migrator
ALTER TABLE "wallet_ledger" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nava_migrator') THEN
    ALTER TABLE "wallet_ledger" OWNER TO nava_migrator;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nava_app') THEN
    REVOKE ALL ON TABLE "wallet_ledger" FROM PUBLIC;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "wallet_ledger" TO nava_app;
    DROP POLICY IF EXISTS nava_app_all ON "wallet_ledger";
    CREATE POLICY nava_app_all ON "wallet_ledger" FOR ALL TO nava_app USING (true) WITH CHECK (true);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "wallet_ledger" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "wallet_ledger" FROM authenticated;
  END IF;
END $$;
