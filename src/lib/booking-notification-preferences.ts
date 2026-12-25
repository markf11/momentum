export interface HostBookingNotificationSettings {
  emailNotifications: boolean;
  eventInvites: boolean;
  eventUpdates: boolean;
  eventCancellations: boolean;
}

export type HostBookingNotificationType =
  | "created"
  | "rescheduled"
  | "cancelled";

/**
 * Returns whether the host's notification preferences allow one booking
 * lifecycle email. Missing settings use the database defaults (enabled).
 */
export function hostBookingNotificationEnabled(
  settings: HostBookingNotificationSettings | null | undefined,
  type: HostBookingNotificationType
): boolean {
  if (settings && !settings.emailNotifications) return false;
  if (!settings) return true;
  if (type === "created") return settings.eventInvites;
  if (type === "rescheduled") return settings.eventUpdates;
  return settings.eventCancellations;
}
