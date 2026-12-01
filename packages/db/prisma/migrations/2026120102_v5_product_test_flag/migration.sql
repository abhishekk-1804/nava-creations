-- Add Product.is_test flag for clean separation of studio test items from production catalog/analytics
ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "is_test" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "products_is_test_idx" ON "products"("is_test");
