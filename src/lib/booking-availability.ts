import {
  mergeEventsById,
  toBusyEvents,
  withoutPushedEventEchoes,
} from "@/services/scheduling/busy-events";
import { filterEventsBySelectedCalendars } from "@/services/scheduling/calendar-selection";
import type { Prisma } from "@prisma/client";

import { parseWorkHours } from "@/lib/autoSchedule";
import { newDate } from "@/lib/date-utils";
import { prisma } from "@/lib/prisma";
import { availableIntervals } from "@/lib/scheduler";
import type { WorkWeek } from "@/lib/scheduler/types";
import { parseAutoScheduleWorkWeek } from "@/lib/work-week";

import { BOOKING_SLOT_STEP_MINUTES } from "./booking-links";

const MINUTE = 60_000;

export interface BookingSlot {
  start: Date;
  end: Date;
}

type BookingLinkWithSchedule = Prisma.BookingLinkGetPayload<{
  include: { workSchedule: true };
}>;

/** Splits free intervals into fixed-start booking slots on 15-minute boundaries. */
export function slotsFromIntervals(
  intervals: readonly { start: Date; end: Date }[],
  durationMinutes: number,
  options: { bufferBeforeMinutes?: number; bufferAfterMinutes?: number } = {}
): BookingSlot[] {
  const durationMs = durationMinutes * MINUTE;
  const beforeMs = (options.bufferBeforeMinutes ?? 0) * MINUTE;
  const afterMs = (options.bufferAfterMinutes ?? 0) * MINUTE;
  const stepMs = BOOKING_SLOT_STEP_MINUTES * MINUTE;
  const slots: BookingSlot[] = [];
  for (const interval of intervals) {
    for (
      let startMs = Math.ceil(interval.start.getTime() / stepMs) * stepMs;
      startMs + durationMs <= interval.end.getTime();
      startMs += stepMs
    ) {
      if (
        startMs - beforeMs < interval.start.getTime() ||
        startMs + durationMs + afterMs > interval.end.getTime()
      ) {
        continue;
      }
      slots.push({
        start: newDate(startMs),
        end: newDate(startMs + durationMs),
      });
    }
  }
  return slots;
}

function defaultWorkWeek() {
  return parseAutoScheduleWorkWeek({
    workDays: JSON.stringify([1, 2, 3, 4, 5]),
    workHourStart: 9,
    workHourEnd: 17,
  });
}

/**
 * Computes bookable slots for a link. Availability follows the scheduler's
 * busy-event semantics: enabled selected calendars only, recurring events,
 * travel time, opaque/free transparency, no all-day blocking, and no echo from
 * externally pushed task blocks. Movable task blocks do not block booking time,
 * but locked task blocks do. New bookings become fixed busy events and tasks
 * re-plan around them.
 */
export async function availabilityForBookingLink(
  link: BookingLinkWithSchedule,
  now = newDate(),
  options: {
    excludeBookingId?: string;
    excludeEventId?: string;
    durationMinutes?: number;
    bufferBeforeMinutes?: number;
    bufferAfterMinutes?: number;
  } = {}
): Promise<BookingSlot[]> {
  const userId = link.userId;
  const bookingExclusion = options.excludeBookingId
    ? { id: { not: options.excludeBookingId } }
    : {};
  const [
    autoSettings,
    userSettings,
    pushedTasks,
    pushedBlocks,
    lockedBlocks,
    events,
    bookedEventRows,
    existingBookings,
    feeds,
  ] = await Promise.all([
    prisma.autoScheduleSettings.findUnique({ where: { userId } }),
    prisma.userSettings.findUnique({ where: { userId } }),
    prisma.task.findMany({
      where: { userId, blockEventId: { not: null } },
      select: { blockEventId: true },
    }),
    prisma.scheduledBlock.findMany({
      where: { userId, externalEventId: { not: null } },
      select: { externalEventId: true },
    }),
    prisma.scheduledBlock.findMany({
      where: { userId, locked: true, end: { gt: now } },
      select: { id: true, start: true, end: true },
    }),
    prisma.calendarEvent.findMany({
      where: { feed: { userId, enabled: true } },
    }),
    prisma.booking.findMany({
      where: {
        link: { userId },
        eventId: { not: null },
        ...bookingExclusion,
      },
      select: { event: true },
    }),
    prisma.booking.findMany({
      where: {
        linkId: link.id,
        eventId: { not: null },
        ...bookingExclusion,
      },
      select: { start: true },
    }),
    prisma.calendarFeed.findMany({
      where: { userId },
      select: { id: true },
    }),
  ]);

  const pushedEventIds = new Set(
    [
      ...pushedTasks.map((task) => task.blockEventId),
      ...pushedBlocks.map((block) => block.externalEventId),
    ].filter((eventId): eventId is string => Boolean(eventId))
  );
  const bookingEvents = bookedEventRows
    .flatMap((row) => (row.event ? [row.event] : []))
    .filter((event) => event.id !== options.excludeEventId);
  const bookingEventIds = new Set(bookingEvents.map((event) => event.id));
  const eventsWithoutExcluded = options.excludeEventId
    ? events.filter((event) => event.id !== options.excludeEventId)
    : events;
  const eventsWithBookings = mergeEventsById(
    eventsWithoutExcluded,
    bookingEvents
  );
  const independentEvents = withoutPushedEventEchoes(
    eventsWithBookings,
    pushedEventIds
  );
  const selectedEvents = filterEventsBySelectedCalendars(
    independentEvents,
    autoSettings?.selectedCalendars,
    feeds.map((feed) => feed.id)
  );
  const busyEvents = mergeEventsById(
    selectedEvents,
    independentEvents.filter((event) => bookingEventIds.has(event.id))
  );
  const workWeek: WorkWeek = link.workSchedule
    ? (parseWorkHours(link.workSchedule.workHours) as WorkWeek)
    : autoSettings
      ? parseAutoScheduleWorkWeek(autoSettings)
      : defaultWorkWeek();

  const bookedStarts = new Set(
    existingBookings.map((booking) => booking.start.getTime())
  );
  return slotsFromIntervals(
    availableIntervals({
      busyEvents: [
        ...toBusyEvents(busyEvents),
        ...lockedBlocks.map((block) => ({
          id: block.id,
          start: block.start,
          end: block.end,
        })),
      ],
      workWeek,
      now,
      timeZone: userSettings?.timeZone || "UTC",
      horizonDays: link.horizonDays,
    }),
    options.durationMinutes ?? link.durationMinutes,
    {
      bufferBeforeMinutes:
        options.bufferBeforeMinutes ?? link.bufferBeforeMinutes,
      bufferAfterMinutes: options.bufferAfterMinutes ?? link.bufferAfterMinutes,
    }
  ).filter((slot) => !bookedStarts.has(slot.start.getTime()));
}
