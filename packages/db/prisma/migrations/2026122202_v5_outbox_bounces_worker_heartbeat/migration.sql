-- V5 Part B: Transactional Outbox Columns, Email Bounce Suppressions & Worker Heartbeats

ALTER TABLE "notification_deliveries"
  ADD COLUMN IF NOT EXISTS "recipient_type" TEXT NOT NULL DEFAULT 'CUSTOMER',
  ADD COLUMN IF NOT EXISTS "suppressed_reason" TEXT,
  ADD COLUMN IF NOT EXISTS "has_pdf_attachment" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "max_attempts" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN IF NOT EXISTS "next_retry_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "last_attempt_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "notification_deliveries_status_next_retry_at_idx"
  ON "notification_deliveries"("status", "next_retry_at");

CREATE TABLE IF NOT EXISTS "email_suppressions" (
  "email" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "event_id" TEXT,
  "suppressed" BOOLEAN NOT NULL DEFAULT true,
  "last_event_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "email_suppressions_pkey" PRIMARY KEY ("email")
);

CREATE INDEX IF NOT EXISTS "email_suppressions_suppressed_idx"
  ON "email_suppressions"("suppressed");

ALTER TABLE "email_suppressions" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "email_suppressions";
CREATE POLICY "nava_app_all" ON "email_suppressions" FOR ALL TO nava_app USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "email_suppressions" TO nava_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "email_suppressions" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "email_suppressions" FROM authenticated';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS "system_heartbeats" (
  "job_name" TEXT NOT NULL,
  "last_run_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_status" TEXT NOT NULL DEFAULT 'OK',
  "processed_count" INTEGER NOT NULL DEFAULT 0,
  "meta" JSONB,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "system_heartbeats_pkey" PRIMARY KEY ("job_name")
);

ALTER TABLE "system_heartbeats" ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "nava_app_all" ON "system_heartbeats";
CREATE POLICY "nava_app_all" ON "system_heartbeats" FOR ALL TO nava_app USING (true) WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "system_heartbeats" TO nava_app;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON TABLE "system_heartbeats" FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON TABLE "system_heartbeats" FROM authenticated';
  END IF;
END
$$;
