import type { WorkWeek } from "@/lib/scheduler/types";

type AutoScheduleWorkSettings = {
  workHours?: string | null;
  workDays: string;
  workHourStart: number;
  workHourEnd: number;
};

/**
 * Parses the user's default auto-schedule availability, falling back to the
 * legacy whole-hour weekday settings when the detailed week is absent.
 */
export function parseAutoScheduleWorkWeek(
  settings: AutoScheduleWorkSettings
): WorkWeek {
  try {
    const parsed = JSON.parse(settings.workHours ?? "") as WorkWeek;
    if (parsed.length === 7) return parsed;
  } catch {
    // Fall through to the legacy whole-hour settings.
  }

  let workDays: number[] = [];
  try {
    workDays = JSON.parse(settings.workDays) as number[];
  } catch {
    workDays = [];
  }
  const start = `${settings.workHourStart.toString().padStart(2, "0")}:00`;
  const end = `${settings.workHourEnd.toString().padStart(2, "0")}:00`;
  return Array.from({ length: 7 }, (_, day) =>
    workDays.includes(day) ? { start, end } : null
  );
}
