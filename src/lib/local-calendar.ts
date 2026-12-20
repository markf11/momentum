import { prisma } from "@/lib/prisma";

export const LOCAL_CALENDAR_NAME = "Momentum";
export const LOCAL_CALENDAR_COLOR = "#3b82f6";

/**
 * Returns the user's first local calendar, creating the default one when needed.
 * Local calendars hold events that exist only inside Momentum.
 */
export async function ensureLocalCalendar(userId: string) {
  const existing = await prisma.calendarFeed.findFirst({
    where: { userId, type: "LOCAL" },
    orderBy: { createdAt: "asc" },
  });
  if (existing) return existing;

  return prisma.calendarFeed.create({
    data: {
      name: LOCAL_CALENDAR_NAME,
      type: "LOCAL",
      color: LOCAL_CALENDAR_COLOR,
      enabled: true,
      userId,
    },
  });
}
