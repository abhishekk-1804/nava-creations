-- V5 Part 2: Extended Product Catalog fields, Variant cost/low-stock fields, and SlugRedirect table

ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "short_description" TEXT,
  ADD COLUMN IF NOT EXISTS "highlights" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "materials_finish" TEXT,
  ADD COLUMN IF NOT EXISTS "occasion_tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "colour_tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "care_instructions" TEXT,
  ADD COLUMN IF NOT EXISTS "box_contents" TEXT,
  ADD COLUMN IF NOT EXISTS "cost_price_paise" INTEGER,
  ADD COLUMN IF NOT EXISTS "is_made_to_order" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "lead_time_days" INTEGER,
  ADD COLUMN IF NOT EXISTS "is_customisable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "weight_grams" INTEGER,
  ADD COLUMN IF NOT EXISTS "package_size" TEXT,
  ADD COLUMN IF NOT EXISTS "gift_eligible" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "bulk_eligible" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "cod_eligibility" TEXT NOT NULL DEFAULT 'INHERIT',
  ADD COLUMN IF NOT EXISTS "seo_title" TEXT,
  ADD COLUMN IF NOT EXISTS "seo_description" TEXT,
  ADD COLUMN IF NOT EXISTS "publish_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "hide_sold_out_sizes" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "archived_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "products_publish_at_idx" ON "products"("publish_at");

ALTER TABLE "product_variants"
  ADD COLUMN IF NOT EXISTS "cost_price_paise" INTEGER,
  ADD COLUMN IF NOT EXISTS "low_stock_threshold" INTEGER;

CREATE TABLE IF NOT EXISTS "slug_redirects" (
  "id" TEXT NOT NULL,
  "old_slug" TEXT NOT NULL,
  "new_slug" TEXT NOT NULL,
  "product_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "slug_redirects_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "slug_redirects_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "slug_redirects_old_slug_key" ON "slug_redirects"("old_slug");
CREATE INDEX IF NOT EXISTS "slug_redirects_product_id_idx" ON "slug_redirects"("product_id");

ALTER TABLE "slug_redirects" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'slug_redirects' AND policyname = 'nava_app_all'
  ) THEN
    CREATE POLICY nava_app_all ON "slug_redirects" FOR ALL TO nava_app USING (true) WITH CHECK (true);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "slug_redirects" TO nava_app;
