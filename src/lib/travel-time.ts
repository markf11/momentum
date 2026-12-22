export const MAX_TRAVEL_MINUTES = 24 * 60;
export const TRAVEL_TIME_VALIDATION_ERROR = `Travel time must be a whole number of minutes between 0 and ${MAX_TRAVEL_MINUTES}`;

/** Returns true when a travel-time value is a whole minute count of at most 24 hours. */
export function isValidTravelMinutes(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_TRAVEL_MINUTES
  );
}
