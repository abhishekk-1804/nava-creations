-- V5 Phase 2 Customer Portal: Address Details, Bangle Size Profiles, Persistent Wishlist & Enquiry Ownership

ALTER TABLE "customer_addresses"
  ADD COLUMN IF NOT EXISTS "recipient_name" TEXT,
  ADD COLUMN IF NOT EXISTS "phone" TEXT,
  ADD COLUMN IF NOT EXISTS "label" TEXT NOT NULL DEFAULT 'Home';

ALTER TABLE "enquiries"
  ADD COLUMN IF NOT EXISTS "user_id" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'enquiries_user_id_fkey'
  ) THEN
    ALTER TABLE "enquiries"
      ADD CONSTRAINT "enquiries_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS "enquiries_user_id_idx" ON "enquiries"("user_id");

CREATE TABLE IF NOT EXISTS "bangle_size_profiles" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "profile_name" TEXT NOT NULL,
  "bangle_size" TEXT NOT NULL,
  "inner_diameter_mm" DOUBLE PRECISION,
  "folded_hand_circumference_cm" DOUBLE PRECISION,
  "measurement_method" TEXT NOT NULL DEFAULT 'EXISTING_BANGLE',
  "fit_preference" TEXT NOT NULL DEFAULT 'COMFORTABLE',
  "notes" TEXT,
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "bangle_size_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "bangle_size_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "bangle_size_profiles_user_id_is_default_idx"
  ON "bangle_size_profiles"("user_id", "is_default");

ALTER TABLE "bangle_size_profiles" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "bangle_size_profiles";
CREATE POLICY "nava_app_all" ON "bangle_size_profiles" FOR ALL TO nava_app USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "bangle_size_profiles" TO nava_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "bangle_size_profiles" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "bangle_size_profiles" FROM authenticated';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "wishlist_items" (
  "id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "product_id" TEXT NOT NULL,
  "variant_id" TEXT,
  "preferred_size" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "wishlist_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "wishlist_items_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "wishlist_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "wishlist_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "wishlist_items_user_id_product_id_key"
  ON "wishlist_items"("user_id", "product_id");
CREATE INDEX IF NOT EXISTS "wishlist_items_user_id_created_at_idx"
  ON "wishlist_items"("user_id", "created_at");

ALTER TABLE "wishlist_items" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "wishlist_items";
CREATE POLICY "nava_app_all" ON "wishlist_items" FOR ALL TO nava_app USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "wishlist_items" TO nava_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "wishlist_items" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "wishlist_items" FROM authenticated';
  END IF;
END
$$;
