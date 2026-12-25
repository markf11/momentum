import { randomBytes } from "crypto";

export const BOOKING_SLOT_STEP_MINUTES = 15;
export const MIN_BOOKING_DURATION_MINUTES = 15;
export const MAX_BOOKING_DURATION_MINUTES = 8 * 60;
export const MAX_BOOKING_HORIZON_DAYS = 31;
export const MAX_BOOKING_BUFFER_MINUTES = 240;

/** Generates a URL-safe, unguessable public booking-link slug. */
export function generateBookingSlug(): string {
  return randomBytes(9).toString("base64url");
}

/** Generates a high-entropy guest capability token for managing one booking. */
export function generateBookingManageToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Validates a booking-link title. */
export function validBookingTitle(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= 120
  );
}

/** Validates a booking duration in whole minutes. */
export function validBookingDuration(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_BOOKING_DURATION_MINUTES &&
    value <= MAX_BOOKING_DURATION_MINUTES
  );
}

/** Validates how far ahead a link accepts bookings. */
export function validBookingHorizonDays(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_BOOKING_HORIZON_DAYS
  );
}

/** Validates the preparation or cleanup buffer around a booking. */
export function validBookingBufferMinutes(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_BOOKING_BUFFER_MINUTES
  );
}

/** Validates the guest email needed for a booking confirmation record. */
export function validBookingEmail(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
  );
}

/** Validates a guest display name. */
export function validGuestName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= 120
  );
}

/** Normalizes an optional guest note, rejecting values over 1000 characters. */
export function normalizeGuestNote(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > 1000) return undefined;
  const trimmed = value.trim();
  return trimmed || null;
}
