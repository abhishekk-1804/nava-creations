-- Rollback V5 Part 2 Notifications: Multi-Channel Notification Delivery Log & Idempotency

DROP POLICY IF EXISTS "nava_app_all" ON "notification_deliveries";
DROP TABLE IF EXISTS "notification_deliveries";
