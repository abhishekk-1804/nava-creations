-- Rollback for 2026120105_v5_campaigns_and_promotions
DROP TABLE IF EXISTS "coupon_redemptions" CASCADE;
ALTER TABLE "orders" DROP CONSTRAINT IF EXISTS "orders_campaign_id_fkey";
DROP INDEX IF EXISTS "orders_campaign_id_idx";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "promotion_snapshot";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "campaign_id";

ALTER TABLE "coupons" DROP CONSTRAINT IF EXISTS "coupons_campaign_id_fkey";
DROP INDEX IF EXISTS "coupons_auto_apply_is_active_idx";
DROP INDEX IF EXISTS "coupons_campaign_id_idx";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "margin_override_reason";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "margin_override_approved_by";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "margin_floor_pct";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "rules_config";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "eligible_product_ids";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "eligible_collection_ids";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "eligible_category_ids";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "eligible_payment_methods";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "first_order_only";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "auto_apply";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "priority";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "stacking_mode";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "per_customer_limit";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "promo_kind";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "title";
ALTER TABLE "coupons" DROP COLUMN IF EXISTS "campaign_id";

DROP TABLE IF EXISTS "campaigns" CASCADE;
