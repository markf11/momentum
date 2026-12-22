CREATE TABLE "WorkSchedule" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "workHours" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "WorkSchedule_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Task"
ADD COLUMN "workScheduleId" TEXT;

CREATE UNIQUE INDEX "WorkSchedule_userId_name_key" ON "WorkSchedule"("userId", "name");
CREATE INDEX "WorkSchedule_userId_idx" ON "WorkSchedule"("userId");
CREATE INDEX "Task_workScheduleId_idx" ON "Task"("workScheduleId");

ALTER TABLE "WorkSchedule"
ADD CONSTRAINT "WorkSchedule_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Task"
ADD CONSTRAINT "Task_workScheduleId_fkey"
FOREIGN KEY ("workScheduleId") REFERENCES "WorkSchedule"("id") ON DELETE SET NULL ON UPDATE CASCADE;
