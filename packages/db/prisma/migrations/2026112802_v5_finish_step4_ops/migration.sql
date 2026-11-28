-- V5 Finish Step 4: EnquiryStatus pipeline cleanup (WON -> ACCEPTED unless converted, CLOSED -> LOST),
-- Enquiry CRM fields, Category image/order, and Collection scheduling.

ALTER TABLE "categories"
  ADD COLUMN IF NOT EXISTS "image_url" TEXT,
  ADD COLUMN IF NOT EXISTS "display_order" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "collections"
  ADD COLUMN IF NOT EXISTS "publish_at" TIMESTAMP(3);

ALTER TABLE "enquiries"
  ADD COLUMN IF NOT EXISTS "assigned_to_user_id" TEXT,
  ADD COLUMN IF NOT EXISTS "follow_up_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "internal_notes" TEXT;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON e.enumtypid = t.oid
    WHERE t.typname = 'EnquiryStatus' AND e.enumlabel IN ('WON', 'CLOSED')
  ) THEN
    -- First promote any WON enquiries that already have a converted order to CONVERTED
    UPDATE "enquiries" e
    SET "status" = 'CONVERTED'::"EnquiryStatus"
    WHERE e."status"::text = 'WON'
      AND EXISTS (
        SELECT 1 FROM "quotes" q
        WHERE q."enquiry_id" = e."id"
          AND q."accepted_order_id" IS NOT NULL
      );

    CREATE TYPE "EnquiryStatus_v5" AS ENUM ('NEW', 'CONTACTED', 'QUOTED', 'ACCEPTED', 'CONVERTED', 'LOST');
    ALTER TABLE "enquiries" ALTER COLUMN "status" DROP DEFAULT;
    ALTER TABLE "enquiries"
      ALTER COLUMN "status" TYPE "EnquiryStatus_v5"
      USING (
        CASE "status"::text
          WHEN 'WON' THEN 'ACCEPTED'::"EnquiryStatus_v5"
          WHEN 'CLOSED' THEN 'LOST'::"EnquiryStatus_v5"
          ELSE ("status"::text)::"EnquiryStatus_v5"
        END
      );
    DROP TYPE "EnquiryStatus";
    ALTER TYPE "EnquiryStatus_v5" RENAME TO "EnquiryStatus";
    ALTER TABLE "enquiries" ALTER COLUMN "status" SET DEFAULT 'NEW'::"EnquiryStatus";
  END IF;
END $$;
