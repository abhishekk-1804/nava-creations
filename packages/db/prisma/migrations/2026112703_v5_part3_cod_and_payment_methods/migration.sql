-- V5 Part 3: COD Courier Remittance Lifecycle fields on payments
ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "cod_remittance_status" TEXT,
  ADD COLUMN IF NOT EXISTS "cod_remittance_ref" TEXT,
  ADD COLUMN IF NOT EXISTS "cod_remitted_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cod_remitted_paise" INTEGER,
  ADD COLUMN IF NOT EXISTS "cod_remitted_by_user_id" TEXT;
