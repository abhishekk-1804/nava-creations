-- Rollback for 2026120101_v5_lookbook_versions
DROP POLICY IF EXISTS nava_app_all ON "lookbook_versions";
DROP TABLE IF EXISTS "lookbook_versions";
