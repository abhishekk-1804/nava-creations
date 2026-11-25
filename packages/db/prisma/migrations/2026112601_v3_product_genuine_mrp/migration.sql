-- Additive v3 Section 1 migration: genuine comparison MRP guard on products (default false)
ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "is_genuine_mrp" BOOLEAN NOT NULL DEFAULT false;
