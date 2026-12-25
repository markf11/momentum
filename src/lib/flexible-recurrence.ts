import { formatInTimeZone, fromZonedTime, newDate } from "@/lib/date-utils";

export type FlexibleCadenceUnit = "week" | "month";

export interface CadencePeriod {
  start: Date;
  end: Date;
  startKey: string;
  endKey: string;
}

function pad(value: number): string {
  return value.toString().padStart(2, "0");
}

function addCalendarDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number);
  const result = newDate(Date.UTC(year, month - 1, day + days));
  return `${result.getUTCFullYear()}-${pad(result.getUTCMonth() + 1)}-${pad(result.getUTCDate())}`;
}

function addCalendarMonths(dateKey: string, months: number): string {
  const [year, month] = dateKey.split("-").map(Number);
  const result = newDate(Date.UTC(year, month - 1 + months, 1));
  return `${result.getUTCFullYear()}-${pad(result.getUTCMonth() + 1)}-01`;
}

function zonedMidnight(dateKey: string, timeZone: string): Date {
  return fromZonedTime(`${dateKey}T00:00:00`, timeZone);
}

/** Returns true when the value is a supported flexible cadence period. */
export function isFlexibleCadenceUnit(
  value: unknown
): value is FlexibleCadenceUnit {
  return value === "week" || value === "month";
}

/** Returns the maximum cadence count because each instance needs a distinct day. */
export function maxFlexibleCadenceCount(unit: FlexibleCadenceUnit): number {
  return unit === "week" ? 7 : 31;
}

/** Validates a flexible cadence count and unit pair, returning an error message when invalid. */
export function flexibleCadenceError(
  count: unknown,
  unit: unknown
): string | null {
  if (!isFlexibleCadenceUnit(unit)) {
    return "Flexible recurrence must use a week or month cadence";
  }
  if (
    typeof count !== "number" ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > maxFlexibleCadenceCount(unit)
  ) {
    return `Flexible recurrence count must be a whole number from 1 to ${maxFlexibleCadenceCount(unit)}`;
  }
  return null;
}

/**
 * Returns the local flexible-cadence period containing an instant. Weeks start
 * on Monday and months start on the first day in the user's timezone.
 */
export function cadencePeriodFor(
  date: Date,
  unit: FlexibleCadenceUnit,
  timeZone: string
): CadencePeriod {
  const dateKey = formatInTimeZone(date, timeZone, "yyyy-MM-dd");
  let startKey: string;
  let endKey: string;
  if (unit === "week") {
    const weekday = newDate(`${dateKey}T00:00:00Z`).getUTCDay();
    startKey = addCalendarDays(dateKey, -((weekday + 6) % 7));
    endKey = addCalendarDays(startKey, 7);
  } else {
    startKey = `${dateKey.slice(0, 7)}-01`;
    endKey = addCalendarMonths(startKey, 1);
  }
  return {
    start: zonedMidnight(startKey, timeZone),
    end: zonedMidnight(endKey, timeZone),
    startKey,
    endKey,
  };
}
