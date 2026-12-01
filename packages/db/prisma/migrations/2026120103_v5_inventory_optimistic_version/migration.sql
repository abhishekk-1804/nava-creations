-- Add optimistic concurrency version column to inventory_items
ALTER TABLE "inventory_items" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 0;
