-- V5 Part 2: CSPRNG SHA-256 Guest Order Capabilities & Session-First Inventory Reservation Keys

CREATE TABLE IF NOT EXISTS "guest_order_capabilities" (
  "id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "token_hash" TEXT NOT NULL,
  "scope" TEXT NOT NULL DEFAULT 'FULL',
  "expires_at" TIMESTAMP(3) NOT NULL,
  "revoked_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "guest_order_capabilities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "guest_order_capabilities_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "guest_order_capabilities_token_hash_key" ON "guest_order_capabilities"("token_hash");
CREATE INDEX IF NOT EXISTS "guest_order_capabilities_order_id_scope_idx" ON "guest_order_capabilities"("order_id", "scope");
CREATE INDEX IF NOT EXISTS "guest_order_capabilities_expires_at_idx" ON "guest_order_capabilities"("expires_at");

ALTER TABLE "guest_order_capabilities" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "guest_order_capabilities";
CREATE POLICY "nava_app_all" ON "guest_order_capabilities" FOR ALL TO nava_app USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "guest_order_capabilities" TO nava_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "guest_order_capabilities" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "guest_order_capabilities" FROM authenticated';
  END IF;
END
$$;

ALTER TABLE "inventory_reservations"
  ADD COLUMN IF NOT EXISTS "checkout_session_key" TEXT;

CREATE INDEX IF NOT EXISTS "inv_res_checkout_sid_status_exp_idx"
  ON "inventory_reservations"("checkout_session_key", "status", "expires_at");
