-- V5 Part A: Immutable Order Receipts, GST-Only Sequential Invoice Counter & Credit Notes

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderDocumentType') THEN
    CREATE TYPE "OrderDocumentType" AS ENUM ('ORDER_RECEIPT', 'TAX_INVOICE', 'CREDIT_NOTE');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'OrderDocumentStatus') THEN
    CREATE TYPE "OrderDocumentStatus" AS ENUM ('ISSUED', 'VOIDED', 'CREDITED');
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "invoice_sequences" (
  "financial_year" TEXT NOT NULL,
  "last_number" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invoice_sequences_pkey" PRIMARY KEY ("financial_year")
);

ALTER TABLE "invoice_sequences" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "invoice_sequences";
CREATE POLICY "nava_app_all" ON "invoice_sequences" FOR ALL TO nava_app USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "invoice_sequences" TO nava_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "invoice_sequences" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "invoice_sequences" FROM authenticated';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "order_documents" (
  "id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "order_number" TEXT NOT NULL,
  "document_type" "OrderDocumentType" NOT NULL,
  "document_number" TEXT NOT NULL,
  "financial_year" TEXT,
  "status" "OrderDocumentStatus" NOT NULL DEFAULT 'ISSUED',
  "parent_document_id" TEXT,
  "idempotency_key" TEXT NOT NULL,
  "snapshot_json" JSONB NOT NULL,
  "reason" TEXT,
  "issued_by_user_id" TEXT,
  "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "order_documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_documents_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "order_documents_parent_document_id_fkey" FOREIGN KEY ("parent_document_id") REFERENCES "order_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "order_documents_document_number_key"
  ON "order_documents"("document_number");
CREATE UNIQUE INDEX IF NOT EXISTS "order_documents_idempotency_key_key"
  ON "order_documents"("idempotency_key");
CREATE INDEX IF NOT EXISTS "order_documents_order_id_idx"
  ON "order_documents"("order_id");
CREATE INDEX IF NOT EXISTS "order_documents_order_number_idx"
  ON "order_documents"("order_number");
CREATE INDEX IF NOT EXISTS "order_documents_document_type_status_idx"
  ON "order_documents"("document_type", "status");
CREATE INDEX IF NOT EXISTS "order_documents_parent_document_id_idx"
  ON "order_documents"("parent_document_id");

ALTER TABLE "order_documents" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "order_documents";
CREATE POLICY "nava_app_all" ON "order_documents" FOR ALL TO nava_app USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "order_documents" TO nava_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "order_documents" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "order_documents" FROM authenticated';
  END IF;
END
$$;
