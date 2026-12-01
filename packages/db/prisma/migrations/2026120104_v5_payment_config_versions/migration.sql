-- Add PaymentConfigVersion table and immutable payment snapshots on Orders and Payments
CREATE TABLE IF NOT EXISTS "payment_config_versions" (
  "id" TEXT NOT NULL,
  "version_number" INTEGER NOT NULL,
  "upi_vpa" TEXT NOT NULL,
  "merchant_name" TEXT NOT NULL,
  "merchant_qr_url" TEXT,
  "verification_status" TEXT NOT NULL DEFAULT 'DRAFT',
  "qr_payload_verified" BOOLEAN NOT NULL DEFAULT false,
  "decoded_qr_payload" TEXT,
  "bank_name" TEXT,
  "bank_account_name" TEXT,
  "bank_account_number" TEXT,
  "bank_ifsc" TEXT,
  "upi_enabled" BOOLEAN NOT NULL DEFAULT true,
  "upi_min_paise" INTEGER NOT NULL DEFAULT 100,
  "upi_max_paise" INTEGER NOT NULL DEFAULT 10000000,
  "upi_display_order" INTEGER NOT NULL DEFAULT 1,
  "upi_surcharge_paise" INTEGER NOT NULL DEFAULT 0,
  "upi_maintenance" BOOLEAN NOT NULL DEFAULT false,
  "bank_transfer_enabled" BOOLEAN NOT NULL DEFAULT false,
  "bank_min_paise" INTEGER NOT NULL DEFAULT 2500000,
  "bank_max_paise" INTEGER,
  "bank_display_order" INTEGER NOT NULL DEFAULT 2,
  "bank_surcharge_paise" INTEGER NOT NULL DEFAULT 0,
  "bank_maintenance" BOOLEAN NOT NULL DEFAULT false,
  "cod_enabled" BOOLEAN NOT NULL DEFAULT true,
  "cod_min_paise" INTEGER NOT NULL DEFAULT 0,
  "cod_max_paise" INTEGER NOT NULL DEFAULT 1500000,
  "cod_display_order" INTEGER NOT NULL DEFAULT 3,
  "cod_surcharge_paise" INTEGER NOT NULL DEFAULT 4900,
  "cod_maintenance" BOOLEAN NOT NULL DEFAULT false,
  "reason" TEXT NOT NULL,
  "created_by_user_id" TEXT,
  "verified_by_user_id" TEXT,
  "activated_at" TIMESTAMP(3),
  "retired_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "payment_config_versions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "payment_config_versions_version_number_key" ON "payment_config_versions"("version_number");
CREATE INDEX IF NOT EXISTS "payment_config_versions_verification_status_version_number_idx" ON "payment_config_versions"("verification_status", "version_number");

ALTER TABLE "payment_config_versions" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "payment_config_versions";
CREATE POLICY "nava_app_all" ON "payment_config_versions" FOR ALL TO nava_app USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "payment_config_versions" TO nava_app;

ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "payment_config_version_id" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "payment_instruction_snapshot" JSONB;
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "payment_config_version_id" TEXT;
