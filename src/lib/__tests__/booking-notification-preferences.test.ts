import { hostBookingNotificationEnabled } from "@/lib/booking-notification-preferences";

const enabledSettings = {
  emailNotifications: true,
  eventInvites: true,
  eventUpdates: true,
  eventCancellations: true,
};

describe("hostBookingNotificationEnabled", () => {
  it("defaults to enabled when settings are missing", () => {
    expect(hostBookingNotificationEnabled(null, "created")).toBe(true);
    expect(hostBookingNotificationEnabled(undefined, "cancelled")).toBe(true);
  });

  it("maps booking lifecycle types to notification preferences", () => {
    expect(
      hostBookingNotificationEnabled(
        { ...enabledSettings, eventInvites: false },
        "created"
      )
    ).toBe(false);
    expect(
      hostBookingNotificationEnabled(
        { ...enabledSettings, eventUpdates: false },
        "rescheduled"
      )
    ).toBe(false);
    expect(
      hostBookingNotificationEnabled(
        { ...enabledSettings, eventCancellations: false },
        "cancelled"
      )
    ).toBe(false);
  });

  it("master email notification setting disables all types", () => {
    const settings = { ...enabledSettings, emailNotifications: false };
    expect(hostBookingNotificationEnabled(settings, "created")).toBe(false);
    expect(hostBookingNotificationEnabled(settings, "rescheduled")).toBe(false);
    expect(hostBookingNotificationEnabled(settings, "cancelled")).toBe(false);
  });
});
