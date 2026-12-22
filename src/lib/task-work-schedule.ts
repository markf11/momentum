import { prisma } from "@/lib/prisma";

/** Returns true when the referenced named schedule belongs to this user. */
export async function userOwnsWorkSchedule(
  userId: string,
  workScheduleId: string
): Promise<boolean> {
  const schedule = await prisma.workSchedule.findFirst({
    where: { id: workScheduleId, userId },
    select: { id: true },
  });
  return Boolean(schedule);
}
