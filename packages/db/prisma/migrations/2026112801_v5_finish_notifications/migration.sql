-- V5 Finish Step 2: AdminNotification deduplication key, occurrence counter, read timestamp, updated timestamp & test suppression flag

ALTER TABLE "admin_notifications"
  ADD COLUMN IF NOT EXISTS "event_key" TEXT,
  ADD COLUMN IF NOT EXISTS "occurrence_count" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "read_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "is_test" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "admin_notifications_event_key_is_read_created_at_idx"
  ON "admin_notifications"("event_key", "is_read", "created_at");

CREATE INDEX IF NOT EXISTS "admin_notifications_is_test_is_read_created_at_idx"
  ON "admin_notifications"("is_test", "is_read", "created_at");
