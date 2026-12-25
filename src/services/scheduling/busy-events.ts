import type { CalendarEvent } from "@prisma/client";

import { isTransparentEvent } from "@/lib/event-transparency";
import type { BusyEvent } from "@/lib/scheduler";

export type BusyEventRow = Pick<
  CalendarEvent,
  | "id"
  | "start"
  | "end"
  | "isRecurring"
  | "recurrenceRule"
  | "isMaster"
  | "masterEventId"
  | "status"
  | "transparency"
  | "travelBeforeMinutes"
  | "travelAfterMinutes"
  | "allDay"
>;

function isCancelled(row: BusyEventRow): boolean {
  return row.status?.toLowerCase() === "cancelled";
}

function isSeries(row: BusyEventRow): boolean {
  return Boolean(row.recurrenceRule) && (row.isRecurring || row.isMaster);
}

/** Merges event rows by id, preserving the first occurrence. */
export function mergeEventsById<T extends { id: string }>(
  primary: readonly T[],
  additional: readonly T[]
): T[] {
  const seen = new Set(primary.map((row) => row.id));
  return [
    ...primary,
    ...additional.filter((row) => {
      if (seen.has(row.id)) return false;
      seen.add(row.id);
      return true;
    }),
  ];
}

/** Removes synced copies of Momentum-pushed task blocks from busy time. */
export function withoutPushedEventEchoes<
  T extends { externalEventId: string | null },
>(rows: readonly T[], pushedExternalEventIds: ReadonlySet<string>): T[] {
  return rows.filter(
    (row) =>
      !row.externalEventId || !pushedExternalEventIds.has(row.externalEventId)
  );
}

/**
 * Maps stored calendar rows to engine busy events.
 *
 * - A recurring series row (local events are stored as one row with
 *   `isRecurring` + `recurrenceRule`, not as a master) passes its rule to the
 *   engine, which blocks every occurrence in the window. EXDATE lines in the
 *   stored rule are honoured by the engine.
 * - If a provider sync stored the series' instances (rows whose
 *   `masterEventId` points at it), those rows are the authoritative expansion
 *   — moved, cancelled and edited occurrences included — so the master is
 *   not expanded again.
 * - Cancelled rows never block. All-day rows describe the day rather than a
 *   busy interval, so they do not block either. Free/transparent rows stay
 *   visible on the calendar but are passed through as non-blocking time.
 */
export function toBusyEvents(rows: readonly BusyEventRow[]): BusyEvent[] {
  const expandedMasters = new Set(
    rows.flatMap((row) => (row.masterEventId ? [row.masterEventId] : []))
  );
  const events: BusyEvent[] = [];
  for (const row of rows) {
    if (isCancelled(row) || row.allDay) continue;
    const series = isSeries(row) && !row.masterEventId;
    if (series && expandedMasters.has(row.id)) continue;
    events.push({
      id: row.id,
      start: row.start,
      end: row.end,
      recurrenceRule: series ? row.recurrenceRule : null,
      ...(row.travelBeforeMinutes > 0
        ? { travelBeforeMinutes: row.travelBeforeMinutes }
        : {}),
      ...(row.travelAfterMinutes > 0
        ? { travelAfterMinutes: row.travelAfterMinutes }
        : {}),
      ...(isTransparentEvent(row) ? { busy: false } : {}),
    });
  }
  return events;
}
