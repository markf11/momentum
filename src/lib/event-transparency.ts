/**
 * Normalizes provider-specific free/busy values to the iCalendar transparency
 * values stored on CalendarEvent. Missing or unrecognized values stay null and
 * are treated conservatively as busy by the scheduler.
 */
export function normalizeTransparency(
  value?: string | null
): "opaque" | "transparent" | null {
  const normalized = value?.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === "transparent" || normalized === "free") {
    return "transparent";
  }
  return "opaque";
}

/** Returns true when a stored event was explicitly marked free/transparent. */
export function isTransparentEvent(event: {
  transparency?: string | null;
  status?: string | null;
}): boolean {
  const transparency = event.transparency?.trim().toLowerCase();
  if (transparency) return transparency === "transparent";

  // Existing Outlook rows were synced before the transparency column existed;
  // their showAs value lives in status.
  return event.status?.trim().toLowerCase() === "free";
}
