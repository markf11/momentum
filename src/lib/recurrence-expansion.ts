import { RRule } from "rrule";

import { formatInTimeZone, fromZonedTime, newDate } from "@/lib/date-utils";

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function floatingDate(date: Date, timeZone: string): Date {
  return newDate(
    `${formatInTimeZone(date, timeZone, "yyyy-MM-dd'T'HH:mm:ss")}Z`
  );
}

function floatingString(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

function recurrenceRuleText(text: string): string {
  const lines = text
    .replace(/\r?\n[ \t]/g, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const ruleLine =
    lines.find((line) => line.toUpperCase().startsWith("RRULE:")) ??
    lines.find((line) => !line.includes(":"));
  return (ruleLine ?? text).trim().replace(/^RRULE:/i, "");
}

/**
 * Expands one recurrence rule as floating wall-clock occurrences in the
 * user's IANA timezone, then converts those occurrences back to real instants.
 * DTSTART in the stored text is ignored because the event row's start is the
 * series anchor. Returns an empty array for unsupported or malformed rules.
 */
export function expandRecurrenceOccurrences(
  recurrenceRule: string,
  anchor: Date,
  timeZone: string,
  rangeStart: Date,
  rangeEnd: Date
): Date[] {
  try {
    const options = RRule.parseString(recurrenceRuleText(recurrenceRule));
    if (options.freq === undefined) return [];
    const rule = new RRule({
      ...options,
      dtstart: floatingDate(anchor, timeZone),
      until: options.until ? floatingDate(options.until, timeZone) : null,
    });
    return rule
      .between(
        floatingDate(rangeStart, timeZone),
        floatingDate(rangeEnd, timeZone),
        true
      )
      .map((occurrence) => fromZonedTime(floatingString(occurrence), timeZone));
  } catch {
    return [];
  }
}
