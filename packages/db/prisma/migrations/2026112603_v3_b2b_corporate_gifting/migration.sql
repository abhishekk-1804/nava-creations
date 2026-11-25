-- V3 Section 6: B2B & Event Gifting Hub (Enquiries, Quotes, Saree Uploads, Order Gift/GSTIN Fields + RLS)

-- 1. Extend EnquiryStatus enum safely
ALTER TYPE "EnquiryStatus" ADD VALUE IF NOT EXISTS 'QUOTED';
ALTER TYPE "EnquiryStatus" ADD VALUE IF NOT EXISTS 'WON';

-- 2. Extend enquiries table with B2B / Event Gifting fields
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "enquiry_category" TEXT NOT NULL DEFAULT 'INDIVIDUAL';
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "company_name" TEXT;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "gstin" TEXT;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "quantity_estimate" INTEGER;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "budget_range" TEXT;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "city" TEXT;
ALTER TABLE "enquiries" ADD COLUMN IF NOT EXISTS "saree_match_requested" BOOLEAN NOT NULL DEFAULT false;

-- 3. Extend orders table with gift wrap, gift note, packing slip price hide, company/GSTIN & quote linkage
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "gift_wrap" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "gift_message" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "hide_price_on_packing_slip" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "company_name" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "gstin" TEXT;
ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "quote_id" TEXT;
CREATE INDEX IF NOT EXISTS "orders_quote_id_idx" ON "orders"("quote_id");

-- 4. Private Saree Uploads table (files stored outside public webroot; served via authenticated admin API)
CREATE TABLE IF NOT EXISTS "saree_uploads" (
  "id" TEXT NOT NULL,
  "enquiry_id" TEXT,
  "storage_key" TEXT NOT NULL,
  "mime_type" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "width" INTEGER,
  "height" INTEGER,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "saree_uploads_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "saree_uploads_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "enquiries"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "saree_uploads_storage_key_key" ON "saree_uploads"("storage_key");
CREATE INDEX IF NOT EXISTS "saree_uploads_enquiry_id_idx" ON "saree_uploads"("enquiry_id");

-- 5. B2B & Event Quotes table
CREATE TABLE IF NOT EXISTS "quotes" (
  "id" TEXT NOT NULL,
  "quote_number" TEXT NOT NULL,
  "access_token" TEXT NOT NULL,
  "enquiry_id" TEXT,
  "customer_name" TEXT NOT NULL,
  "customer_phone" TEXT NOT NULL,
  "customer_email" TEXT,
  "company_name" TEXT,
  "gstin" TEXT,
  "city" TEXT,
  "status" TEXT NOT NULL DEFAULT 'SENT',
  "notes" TEXT,
  "subtotal_paise" INTEGER NOT NULL,
  "discount_paise" INTEGER NOT NULL DEFAULT 0,
  "shipping_paise" INTEGER NOT NULL DEFAULT 0,
  "total_paise" INTEGER NOT NULL,
  "valid_until" TIMESTAMP(3) NOT NULL,
  "accepted_at" TIMESTAMP(3),
  "accepted_order_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "quotes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "quotes_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "enquiries"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "quotes_quote_number_key" ON "quotes"("quote_number");
CREATE UNIQUE INDEX IF NOT EXISTS "quotes_access_token_key" ON "quotes"("access_token");
CREATE INDEX IF NOT EXISTS "quotes_enquiry_id_idx" ON "quotes"("enquiry_id");
CREATE INDEX IF NOT EXISTS "quotes_status_idx" ON "quotes"("status");

-- 6. Quote Line Items table
CREATE TABLE IF NOT EXISTS "quote_items" (
  "id" TEXT NOT NULL,
  "quote_id" TEXT NOT NULL,
  "product_id" TEXT,
  "variant_id" TEXT,
  "title" TEXT NOT NULL,
  "size" TEXT,
  "quantity" INTEGER NOT NULL,
  "unit_price_paise" INTEGER NOT NULL,
  "total_paise" INTEGER NOT NULL,

  CONSTRAINT "quote_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "quote_items_quote_id_fkey" FOREIGN KEY ("quote_id") REFERENCES "quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX IF NOT EXISTS "quote_items_quote_id_idx" ON "quote_items"("quote_id");

-- 7. Configure PostgreSQL Row Level Security & strict role isolation for all new tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['saree_uploads', 'quotes', 'quote_items']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nava_migrator') THEN
      EXECUTE format('ALTER TABLE %I OWNER TO nava_migrator', tbl);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nava_app') THEN
      EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC', tbl);
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I TO nava_app', tbl);
      EXECUTE format('DROP POLICY IF EXISTS nava_app_all ON %I', tbl);
      EXECUTE format('CREATE POLICY nava_app_all ON %I FOR ALL TO nava_app USING (true) WITH CHECK (true)', tbl);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON TABLE %I FROM anon', tbl);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON TABLE %I FROM authenticated', tbl);
    END IF;
  END LOOP;
END $$;
