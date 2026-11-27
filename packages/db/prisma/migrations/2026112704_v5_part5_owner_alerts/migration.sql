-- V5 Part 5: AdminNotification table for in-app notification bell, alerts & daily summary
CREATE TABLE IF NOT EXISTS "admin_notifications" (
  "id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'INFO',
  "link_url" TEXT,
  "is_read" BOOLEAN NOT NULL DEFAULT false,
  "channel" TEXT NOT NULL DEFAULT 'IN_APP',
  "delivery_status" TEXT NOT NULL DEFAULT 'DELIVERED',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "admin_notifications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "admin_notifications_is_read_created_at_idx" ON "admin_notifications"("is_read", "created_at");

ALTER TABLE "admin_notifications" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'admin_notifications' AND policyname = 'nava_app_all'
  ) THEN
    CREATE POLICY nava_app_all ON "admin_notifications" FOR ALL TO nava_app USING (true) WITH CHECK (true);
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "admin_notifications" TO nava_app;
