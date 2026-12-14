-- V5 Part 2 Notifications: Multi-Channel Notification Delivery Log & Idempotency

CREATE TABLE IF NOT EXISTS "notification_deliveries" (
  "id" TEXT NOT NULL,
  "order_id" TEXT,
  "order_number" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "recipient" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "provider" TEXT,
  "provider_message_id" TEXT,
  "idempotency_key" TEXT NOT NULL,
  "payload_preview" TEXT,
  "error_message" TEXT,
  "attempt_count" INTEGER NOT NULL DEFAULT 1,
  "sent_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_deliveries_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "notification_deliveries_idempotency_key_key" ON "notification_deliveries"("idempotency_key");
CREATE INDEX IF NOT EXISTS "notification_deliveries_order_id_idx" ON "notification_deliveries"("order_id");
CREATE INDEX IF NOT EXISTS "notification_deliveries_order_number_created_at_idx" ON "notification_deliveries"("order_number", "created_at");
CREATE INDEX IF NOT EXISTS "notification_deliveries_event_type_channel_idx" ON "notification_deliveries"("event_type", "channel");
CREATE INDEX IF NOT EXISTS "notification_deliveries_status_idx" ON "notification_deliveries"("status");

ALTER TABLE "notification_deliveries" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "notification_deliveries";
CREATE POLICY "nava_app_all" ON "notification_deliveries" FOR ALL TO nava_app USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "notification_deliveries" TO nava_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "notification_deliveries" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "notification_deliveries" FROM authenticated';
  END IF;
END
$$;
