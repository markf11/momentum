import type { WorkDayHours } from "@/lib/autoSchedule";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;

function minutesOf(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

/**
 * Validates the serialized weekly availability used by named schedules.
 * Days are Sunday-first; a working day must use 15-minute HH:mm steps and
 * end after it starts. 24:00 is valid only as an end time.
 */
export function isValidWorkWeekHours(value: unknown): value is WorkDayHours[] {
  if (!Array.isArray(value) || value.length !== 7) return false;
  return value.every((day) => {
    if (day === null) return true;
    if (typeof day !== "object" || Array.isArray(day)) return false;
    const { start, end } = day as { start?: unknown; end?: unknown };
    if (typeof start !== "string" || typeof end !== "string") return false;
    if (!TIME_PATTERN.test(start) || !TIME_PATTERN.test(end)) return false;
    const startMinutes = minutesOf(start);
    const endMinutes = minutesOf(end);
    return (
      startMinutes % 15 === 0 &&
      endMinutes % 15 === 0 &&
      startMinutes < 24 * 60 &&
      endMinutes > startMinutes
    );
  });
}

/** Serializes either a JSON string or parsed weekly-hours value for storage. */
export function serializeWorkWeekHours(value: unknown): string | null {
  let parsed = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  if (!isValidWorkWeekHours(parsed)) return null;
  const canonical = parsed.map((day) =>
    day ? { start: day.start, end: day.end } : null
  );
  return JSON.stringify(canonical);
}

/** Parses a stored work-hours JSON string, or null when malformed. */
export function parseStoredWorkWeekHours(value: string): WorkDayHours[] | null {
  try {
    const parsed = JSON.parse(value) as unknown;
    return isValidWorkWeekHours(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
