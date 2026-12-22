-- Rollback for V5 Part B: Transactional Outbox Columns, Email Bounce Suppressions & Worker Heartbeats

DROP TABLE IF EXISTS "system_heartbeats";
DROP TABLE IF EXISTS "email_suppressions";
DROP INDEX IF EXISTS "notification_deliveries_status_next_retry_at_idx";

ALTER TABLE "notification_deliveries"
  DROP COLUMN IF EXISTS "last_attempt_at",
  DROP COLUMN IF EXISTS "next_retry_at",
  DROP COLUMN IF EXISTS "max_attempts",
  DROP COLUMN IF EXISTS "attempts",
  DROP COLUMN IF EXISTS "has_pdf_attachment",
  DROP COLUMN IF EXISTS "suppressed_reason",
  DROP COLUMN IF EXISTS "recipient_type";
