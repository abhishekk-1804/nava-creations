-- Phase 1 & Phase 2 Security Hardening + Explicit Payment State Machine

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "legacy_order_number" TEXT,
  ADD COLUMN IF NOT EXISTS "idempotency_key" TEXT,
  ADD COLUMN IF NOT EXISTS "payment_state" TEXT NOT NULL DEFAULT 'created',
  ADD COLUMN IF NOT EXISTS "timer_paused_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "verification_deadline_at" TIMESTAMP(3);

CREATE UNIQUE INDEX IF NOT EXISTS "orders_legacy_order_number_key" ON "orders"("legacy_order_number");
CREATE UNIQUE INDEX IF NOT EXISTS "orders_idempotency_key_key" ON "orders"("idempotency_key");
CREATE INDEX IF NOT EXISTS "orders_payment_state_idx" ON "orders"("payment_state");

CREATE TABLE IF NOT EXISTS "otp_verifications" (
  "id" TEXT NOT NULL,
  "identifier" TEXT NOT NULL,
  "order_id" TEXT,
  "purpose" TEXT NOT NULL,
  "code_hash" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "max_attempts" INTEGER NOT NULL DEFAULT 5,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "used_at" TIMESTAMP(3),
  "ip_address" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "otp_verifications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "otp_verifications_identifier_purpose_created_at_idx"
  ON "otp_verifications"("identifier", "purpose", "created_at");
CREATE INDEX IF NOT EXISTS "otp_verifications_order_id_purpose_idx"
  ON "otp_verifications"("order_id", "purpose");
