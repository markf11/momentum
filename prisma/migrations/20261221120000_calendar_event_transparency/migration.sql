ALTER TABLE "CalendarEvent"
ADD COLUMN "transparency" TEXT;

-- Existing Outlook rows stored showAs in status before transparency existed.
UPDATE "CalendarEvent"
SET "transparency" = 'transparent'
WHERE lower(COALESCE("status", '')) = 'free';
