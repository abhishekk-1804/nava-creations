-- V3 Section 5: Remove hardcoded demo VPA default from store_configurations
ALTER TABLE "store_configurations" ALTER COLUMN "upi_vpa" SET DEFAULT '';
