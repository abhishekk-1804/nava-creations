-- Rollback for V5 Part A: Immutable Order Receipts, GST-Only Sequential Invoice Counter & Credit Notes

DROP TABLE IF EXISTS "order_documents";
DROP TABLE IF EXISTS "invoice_sequences";
DROP TYPE IF EXISTS "OrderDocumentStatus";
DROP TYPE IF EXISTS "OrderDocumentType";
