-- V5 Phase 1: UPI Payment Hardening, Cross-Order Collision Preservation, Verified Bank-Credit Lock & Cancellation Safeguards

ALTER TABLE "payment_config_versions"
  ADD COLUMN IF NOT EXISTS "upi_mode" TEXT NOT NULL DEFAULT 'STANDARD_VPA',
  ADD COLUMN IF NOT EXISTS "merchant_category_code" TEXT,
  ADD COLUMN IF NOT EXISTS "upi_instructions" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsapp_concierge_number" TEXT;

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "cancellation_requested_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancellation_request_reason" TEXT;

-- Preserve colliding unverified RRN/UTR evidence across orders while keeping strict verified bank-credit uniqueness
DROP INDEX IF EXISTS "payments_claimed_utr_active_unique";
DROP INDEX IF EXISTS "payments_claimed_utr_verified_unique";

ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "claim_submitted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verified_credit_key" TEXT,
  ADD COLUMN IF NOT EXISTS "collision_flag" TEXT,
  ADD COLUMN IF NOT EXISTS "collision_resolution_status" TEXT,
  ADD COLUMN IF NOT EXISTS "collision_resolved_by_user_id" TEXT,
  ADD COLUMN IF NOT EXISTS "collision_resolved_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "collision_resolution_reason" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "payments_verified_credit_key_key" ON "payments"("verified_credit_key");
CREATE INDEX IF NOT EXISTS "payments_collision_flag_idx" ON "payments"("collision_flag");
