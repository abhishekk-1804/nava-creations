-- V5 Finish Step 6: Add explicit is_test isolation markers to users, enquiries, and coupons.

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "is_test" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "users_is_test_idx" ON "users"("is_test");

ALTER TABLE "enquiries"
  ADD COLUMN IF NOT EXISTS "is_test" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "enquiries_is_test_idx" ON "enquiries"("is_test");

ALTER TABLE "coupons"
  ADD COLUMN IF NOT EXISTS "is_test" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "coupons_is_test_idx" ON "coupons"("is_test");
