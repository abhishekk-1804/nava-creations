-- Rollback V5 Phase 2 Customer Portal: Address Details, Bangle Size Profiles, Persistent Wishlist & Enquiry Ownership

DROP POLICY IF EXISTS "nava_app_all" ON "wishlist_items";
DROP TABLE IF EXISTS "wishlist_items";

DROP POLICY IF EXISTS "nava_app_all" ON "bangle_size_profiles";
DROP TABLE IF EXISTS "bangle_size_profiles";

DROP INDEX IF EXISTS "enquiries_user_id_idx";
ALTER TABLE "enquiries" DROP CONSTRAINT IF EXISTS "enquiries_user_id_fkey";
ALTER TABLE "enquiries" DROP COLUMN IF EXISTS "user_id";

ALTER TABLE "customer_addresses" DROP COLUMN IF EXISTS "label";
ALTER TABLE "customer_addresses" DROP COLUMN IF EXISTS "phone";
ALTER TABLE "customer_addresses" DROP COLUMN IF EXISTS "recipient_name";
