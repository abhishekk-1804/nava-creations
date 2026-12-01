ALTER TABLE "payments" DROP COLUMN IF EXISTS "payment_config_version_id";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "payment_instruction_snapshot";
ALTER TABLE "orders" DROP COLUMN IF EXISTS "payment_config_version_id";
DROP POLICY IF EXISTS "nava_app_all" ON "payment_config_versions";
DROP INDEX IF EXISTS "payment_config_versions_verification_status_version_number_idx";
DROP INDEX IF EXISTS "payment_config_versions_version_number_key";
DROP TABLE IF EXISTS "payment_config_versions";
