-- Add non-breaking is_test_order flag on orders to exclude synthetic/smoke orders from studio analytics by default
ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "is_test_order" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "orders_is_test_order_idx" ON "orders"("is_test_order");
