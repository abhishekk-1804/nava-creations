-- Stage 7: Marketing Campaigns, Extended Coupons & Coupon Redemptions Ledger
CREATE TABLE IF NOT EXISTS "campaigns" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "description" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "objective" TEXT NOT NULL DEFAULT 'CONVERSIONS',
  "channel_tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "utm_source" TEXT,
  "utm_medium" TEXT,
  "utm_campaign" TEXT,
  "landing_url" TEXT,
  "banner_title" TEXT,
  "banner_subtitle" TEXT,
  "banner_desktop_image_url" TEXT,
  "banner_mobile_image_url" TEXT,
  "banner_cta_label" TEXT,
  "banner_cta_href" TEXT,
  "budget_paise" INTEGER,
  "is_test" BOOLEAN NOT NULL DEFAULT false,
  "starts_at" TIMESTAMP(3),
  "ends_at" TIMESTAMP(3),
  "created_by_user_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "campaigns_slug_key" ON "campaigns"("slug");
CREATE INDEX IF NOT EXISTS "campaigns_status_idx" ON "campaigns"("status");
CREATE INDEX IF NOT EXISTS "campaigns_is_test_idx" ON "campaigns"("is_test");

ALTER TABLE "campaigns" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "campaigns";
CREATE POLICY "nava_app_all" ON "campaigns" FOR ALL TO nava_app USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "campaigns" TO nava_app;

ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "campaign_id" TEXT;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "title" TEXT;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "promo_kind" TEXT NOT NULL DEFAULT 'PERCENTAGE';
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "per_customer_limit" INTEGER;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "stacking_mode" TEXT NOT NULL DEFAULT 'EXCLUSIVE';
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "priority" INTEGER NOT NULL DEFAULT 100;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "auto_apply" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "first_order_only" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "eligible_payment_methods" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "eligible_category_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "eligible_collection_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "eligible_product_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "rules_config" JSONB;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "margin_floor_pct" INTEGER NOT NULL DEFAULT 15;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "margin_override_approved_by" TEXT;
ALTER TABLE "coupons" ADD COLUMN IF NOT EXISTS "margin_override_reason" TEXT;

CREATE INDEX IF NOT EXISTS "coupons_campaign_id_idx" ON "coupons"("campaign_id");
CREATE INDEX IF NOT EXISTS "coupons_auto_apply_is_active_idx" ON "coupons"("auto_apply", "is_active");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'coupons_campaign_id_fkey'
  ) THEN
    ALTER TABLE "coupons" ADD CONSTRAINT "coupons_campaign_id_fkey"
      FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "campaign_id" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "promotion_snapshot" JSONB;
CREATE INDEX IF NOT EXISTS "orders_campaign_id_idx" ON "orders"("campaign_id");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'orders_campaign_id_fkey'
  ) THEN
    ALTER TABLE "orders" ADD CONSTRAINT "orders_campaign_id_fkey"
      FOREIGN KEY ("campaign_id") REFERENCES "campaigns"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "coupon_redemptions" (
  "id" TEXT NOT NULL,
  "coupon_id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "user_id" TEXT,
  "customer_phone" TEXT,
  "customer_email" TEXT,
  "discount_paise" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'APPLIED',
  "is_test" BOOLEAN NOT NULL DEFAULT false,
  "applied_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "released_at" TIMESTAMP(3),
  "release_reason" TEXT,
  CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupon_redemptions_coupon_id_fkey" FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "coupon_redemptions_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "coupon_redemptions_coupon_id_order_id_key" ON "coupon_redemptions"("coupon_id", "order_id");
CREATE INDEX IF NOT EXISTS "coupon_redemptions_coupon_id_status_idx" ON "coupon_redemptions"("coupon_id", "status");
CREATE INDEX IF NOT EXISTS "coupon_redemptions_user_id_status_idx" ON "coupon_redemptions"("user_id", "status");
CREATE INDEX IF NOT EXISTS "coupon_redemptions_customer_phone_status_idx" ON "coupon_redemptions"("customer_phone", "status");
CREATE INDEX IF NOT EXISTS "coupon_redemptions_order_id_idx" ON "coupon_redemptions"("order_id");

ALTER TABLE "coupon_redemptions" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "coupon_redemptions";
CREATE POLICY "nava_app_all" ON "coupon_redemptions" FOR ALL TO nava_app USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "coupon_redemptions" TO nava_app;
