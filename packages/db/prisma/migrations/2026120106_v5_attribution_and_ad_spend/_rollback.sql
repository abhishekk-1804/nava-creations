-- Rollback for 2026120106_v5_attribution_and_ad_spend
ALTER TABLE "orders" DROP COLUMN IF EXISTS "last_touch_utm";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "first_touch_utm";
DROP TABLE IF EXISTS "ad_spend_entries" CASCADE;
