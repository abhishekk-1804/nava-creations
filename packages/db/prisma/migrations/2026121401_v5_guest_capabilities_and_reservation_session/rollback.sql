-- Rollback V5 Part 2: CSPRNG SHA-256 Guest Order Capabilities & Session-First Inventory Reservation Keys

DROP INDEX IF EXISTS "inv_res_checkout_sid_status_exp_idx";
ALTER TABLE "inventory_reservations" DROP COLUMN IF EXISTS "checkout_session_key";

DROP POLICY IF EXISTS "nava_app_all" ON "guest_order_capabilities";
DROP TABLE IF EXISTS "guest_order_capabilities";
