ALTER TABLE "Task"
ADD COLUMN "recurrenceMode" TEXT,
ADD COLUMN "recurrenceCadenceCount" INTEGER,
ADD COLUMN "recurrenceCadenceUnit" TEXT;

CREATE TABLE "TaskRecurrenceCompletion" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskRecurrenceCompletion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TaskRecurrenceCompletion_taskId_periodStart_idx" ON "TaskRecurrenceCompletion"("taskId", "periodStart");

ALTER TABLE "TaskRecurrenceCompletion"
ADD CONSTRAINT "TaskRecurrenceCompletion_taskId_fkey"
FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
