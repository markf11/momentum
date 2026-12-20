ALTER TABLE "ScheduledBlock"
ADD COLUMN "externalEventId" TEXT,
ADD COLUMN "externalFeedId" TEXT,
ADD COLUMN "pushDirty" BOOLEAN NOT NULL DEFAULT false;
