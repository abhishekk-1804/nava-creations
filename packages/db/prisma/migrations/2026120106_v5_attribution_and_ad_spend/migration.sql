-- Stage 8: Manual Ad Spend Ledger & First/Last-Touch UTM Attribution on Orders
CREATE TABLE IF NOT EXISTS "ad_spend_entries" (
  "id" TEXT NOT NULL,
  "spend_date" TIMESTAMP(3) NOT NULL,
  "channel" TEXT NOT NULL,
  "campaign_name" TEXT,
  "amount_paise" INTEGER NOT NULL,
  "notes" TEXT,
  "is_test" BOOLEAN NOT NULL DEFAULT false,
  "created_by_user_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ad_spend_entries_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ad_spend_entries_spend_date_idx" ON "ad_spend_entries"("spend_date");
CREATE INDEX IF NOT EXISTS "ad_spend_entries_channel_idx" ON "ad_spend_entries"("channel");
CREATE INDEX IF NOT EXISTS "ad_spend_entries_is_test_idx" ON "ad_spend_entries"("is_test");

ALTER TABLE "ad_spend_entries" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "ad_spend_entries";
CREATE POLICY "nava_app_all" ON "ad_spend_entries" FOR ALL TO nava_app USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "ad_spend_entries" TO nava_app;

ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "first_touch_utm" JSONB;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "last_touch_utm" JSONB;
