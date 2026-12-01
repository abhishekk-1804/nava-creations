-- V5 Stage 2: Versioned Bridal Lookbook PDF metadata + RLS

CREATE TABLE IF NOT EXISTS "lookbook_versions" (
  "id" TEXT NOT NULL,
  "version_number" INTEGER NOT NULL,
  "title" TEXT NOT NULL,
  "file_name" TEXT NOT NULL,
  "storage_key" TEXT NOT NULL,
  "public_url" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "uploaded_by_user_id" TEXT,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "lookbook_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "lookbook_versions_size_positive_chk" CHECK ("size_bytes" > 0 AND "size_bytes" <= 15728640)
);

CREATE UNIQUE INDEX IF NOT EXISTS "lookbook_versions_version_number_key" ON "lookbook_versions"("version_number");
CREATE UNIQUE INDEX IF NOT EXISTS "lookbook_versions_storage_key_key" ON "lookbook_versions"("storage_key");
CREATE INDEX IF NOT EXISTS "lookbook_versions_is_active_version_number_idx" ON "lookbook_versions"("is_active", "version_number");

ALTER TABLE "lookbook_versions" ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nava_migrator') THEN
    ALTER TABLE "lookbook_versions" OWNER TO nava_migrator;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nava_app') THEN
    REVOKE ALL ON TABLE "lookbook_versions" FROM PUBLIC;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "lookbook_versions" TO nava_app;
    DROP POLICY IF EXISTS nava_app_all ON "lookbook_versions";
    CREATE POLICY nava_app_all ON "lookbook_versions" FOR ALL TO nava_app USING (true) WITH CHECK (true);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON TABLE "lookbook_versions" FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON TABLE "lookbook_versions" FROM authenticated;
  END IF;
END $$;
