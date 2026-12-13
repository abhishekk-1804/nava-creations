-- Rollback for 2026121301_v5_phase1_upi_hardening

DROP INDEX IF EXISTS "payments_collision_flag_idx";
DROP INDEX IF EXISTS "payments_verified_credit_key_key";

ALTER TABLE "payments"
  DROP COLUMN IF EXISTS "collision_resolution_reason",
  DROP COLUMN IF EXISTS "collision_resolved_at",
  DROP COLUMN IF EXISTS "collision_resolved_by_user_id",
  DROP COLUMN IF EXISTS "collision_resolution_status",
  DROP COLUMN IF EXISTS "collision_flag",
  DROP COLUMN IF EXISTS "verified_credit_key",
  DROP COLUMN IF EXISTS "claim_submitted_at";

ALTER TABLE "orders"
  DROP COLUMN IF EXISTS "cancellation_request_reason",
  DROP COLUMN IF EXISTS "cancellation_requested_at";

ALTER TABLE "payment_config_versions"
  DROP COLUMN IF EXISTS "whatsapp_concierge_number",
  DROP COLUMN IF EXISTS "upi_instructions",
  DROP COLUMN IF EXISTS "merchant_category_code",
  DROP COLUMN IF EXISTS "upi_mode";
