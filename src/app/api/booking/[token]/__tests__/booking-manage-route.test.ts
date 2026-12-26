import { availabilityForBookingLink } from "@/lib/booking-availability";
import { newDate } from "@/lib/date-utils";
import {
  sendBookingCancellationEmail,
  sendBookingRescheduledEmail,
  sendHostBookingCancellationEmail,
  sendHostBookingRescheduledEmail,
} from "@/lib/email/booking-confirmation";
import { prisma } from "@/lib/prisma";
import { enforcePublicBookingRateLimit } from "@/lib/rate-limit";
import { requestReplan } from "@/lib/replan-coordinator";

jest.mock("@/lib/booking-availability", () => ({
  availabilityForBookingLink: jest.fn(),
}));
jest.mock("@/lib/email/booking-confirmation", () => ({
  sendBookingCancellationEmail: jest.fn(),
  sendBookingRescheduledEmail: jest.fn(),
  sendHostBookingCancellationEmail: jest.fn(),
  sendHostBookingRescheduledEmail: jest.fn(),
}));
jest.mock("@/lib/rate-limit", () => ({
  enforcePublicBookingRateLimit: jest.fn(),
}));
jest.mock("@/lib/replan-coordinator", () => ({ requestReplan: jest.fn() }));

const tx = {
  $executeRaw: jest.fn(),
  booking: {
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
  },
  calendarEvent: {
    update: jest.fn(),
    deleteMany: jest.fn(),
  },
};

jest.mock("@/lib/prisma", () => ({
  prisma: {
    booking: { findUnique: jest.fn() },
    userSettings: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    notificationSettings: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const mockFindBooking = jest.mocked(prisma.booking.findUnique);
const mockFindUserSettings = jest.mocked(prisma.userSettings.findUnique);
const mockFindUser = jest.mocked(prisma.user.findUnique);
const mockFindNotificationSettings = jest.mocked(
  prisma.notificationSettings.findUnique
);
const mockTransaction = jest.mocked(prisma.$transaction);
const mockAvailability = jest.mocked(availabilityForBookingLink);
const mockRateLimit = jest.mocked(enforcePublicBookingRateLimit);
const mockRequestReplan = jest.mocked(requestReplan);
const mockRescheduledEmail = jest.mocked(sendBookingRescheduledEmail);
const mockCancellationEmail = jest.mocked(sendBookingCancellationEmail);
const mockHostRescheduledEmail = jest.mocked(sendHostBookingRescheduledEmail);
const mockHostCancellationEmail = jest.mocked(sendHostBookingCancellationEmail);

const booking = {
  id: "booking-1",
  linkId: "link-1",
  eventId: "event-1",
  guestName: "Guest",
  guestEmail: "guest@example.com",
  note: "Guest note",
  start: newDate("2027-03-08T14:00:00Z"),
  end: newDate("2027-03-08T14:30:00Z"),
  event: {
    id: "event-1",
    travelBeforeMinutes: 15,
    travelAfterMinutes: 10,
  },
  link: {
    id: "link-1",
    userId: "user-1",
    title: "Intro call",
    durationMinutes: 30,
    horizonDays: 14,
    bufferBeforeMinutes: 0,
    bufferAfterMinutes: 0,
    active: true,
    workSchedule: null,
  },
};

const replacementSlot = {
  start: newDate("2027-03-08T15:00:00Z"),
  end: newDate("2027-03-08T15:30:00Z"),
};

function jsonRequest(body: unknown) {
  return {
    json: async () => body,
    url: "http://localhost/api/booking/token-1",
  } as never;
}

function request() {
  return { url: "http://localhost/api/booking/token-1" } as never;
}

function assertResponse<T>(response: T | undefined): T {
  if (response == null) throw new Error("expected a route response");
  return response;
}

const params = { params: Promise.resolve({ token: "token-1" }) };

beforeEach(() => {
  jest.clearAllMocks();
  mockRateLimit.mockResolvedValue(null as never);
  mockFindBooking.mockResolvedValue(booking as never);
  mockAvailability.mockResolvedValue([replacementSlot] as never);
  mockFindUserSettings.mockResolvedValue({
    timeZone: "America/New_York",
  } as never);
  mockRescheduledEmail.mockResolvedValue(true as never);
  mockCancellationEmail.mockResolvedValue(true as never);
  mockHostRescheduledEmail.mockResolvedValue(true as never);
  mockHostCancellationEmail.mockResolvedValue(true as never);
  mockFindUser.mockResolvedValue({ email: "host@example.com" } as never);
  mockFindNotificationSettings.mockResolvedValue({
    emailNotifications: true,
    eventInvites: true,
    eventUpdates: true,
    eventCancellations: true,
  } as never);
  tx.$executeRaw.mockResolvedValue(1 as never);
  tx.booking.findUnique.mockResolvedValue({
    eventId: "event-1",
    start: booking.start,
    end: booking.end,
  } as never);
  tx.booking.findMany.mockResolvedValue([] as never);
  tx.booking.update.mockResolvedValue({
    ...booking,
    start: replacementSlot.start,
    end: replacementSlot.end,
  } as never);
  tx.calendarEvent.update.mockResolvedValue({ id: "event-1" } as never);
  tx.calendarEvent.deleteMany.mockResolvedValue({ count: 1 } as never);
  mockTransaction.mockImplementation((async (callback: unknown) =>
    (callback as (transaction: typeof tx) => unknown)(tx)) as never);
});

describe("booking management route", () => {
  it("returns booking details and rescheduling slots excluding the current booking", async () => {
    const { GET } = await import("../route");

    const response = assertResponse(await GET(request(), params));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.booking).toEqual(
      expect.objectContaining({
        id: "booking-1",
        title: "Intro call",
        active: true,
      })
    );
    expect(mockAvailability).toHaveBeenCalledWith(
      booking.link,
      expect.any(Date),
      {
        excludeBookingId: "booking-1",
        excludeEventId: "event-1",
        durationMinutes: 30,
        bufferBeforeMinutes: 15,
        bufferAfterMinutes: 10,
      }
    );
  });

  it("rejects rate-limited management reads before loading the booking", async () => {
    mockRateLimit.mockResolvedValueOnce({ status: 429 } as never);
    const { GET } = await import("../route");

    const response = assertResponse(await GET(request(), params));

    expect(response.status).toBe(429);
    expect(mockRateLimit).toHaveBeenCalledWith(expect.anything(), "manageRead");
    expect(mockFindBooking).not.toHaveBeenCalled();
  });

  it("does not offer the booking's current time as a rescheduling slot", async () => {
    mockAvailability.mockResolvedValueOnce([
      { start: booking.start, end: booking.end },
      replacementSlot,
    ] as never);
    const { GET } = await import("../route");

    const response = assertResponse(await GET(request(), params));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.slots).toHaveLength(1);
    expect(body.slots[0].start).toBe(replacementSlot.start.toISOString());
  });

  it("reschedules the event and booking transactionally", async () => {
    const { PATCH } = await import("../route");

    const response = assertResponse(
      await PATCH(jsonRequest({ start: "2027-03-08T15:00:00.000Z" }), params)
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.emailSent).toBe(true);
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.booking.findMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: { not: "booking-1" },
        eventId: { not: null },
      }),
      select: expect.objectContaining({
        start: true,
        end: true,
      }),
    });
    expect(tx.calendarEvent.update).toHaveBeenCalledWith({
      where: { id: "event-1" },
      data: {
        start: replacementSlot.start,
        end: replacementSlot.end,
      },
    });
    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "booking-1" },
      data: {
        start: replacementSlot.start,
        end: replacementSlot.end,
      },
    });
    expect(mockRequestReplan).toHaveBeenCalledWith("user-1");
    expect(mockRescheduledEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        guestEmail: "guest@example.com",
        start: replacementSlot.start,
        timeZone: "America/New_York",
        manageUrl: "http://localhost/booking/token-1",
      })
    );
    expect(mockHostRescheduledEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        hostEmail: "host@example.com",
        guestEmail: "guest@example.com",
        start: replacementSlot.start,
        previousStart: booking.start,
        timeZone: "America/New_York",
        note: "Guest note",
      })
    );
  });

  it("does not send the host reschedule email when event updates are disabled", async () => {
    mockFindNotificationSettings.mockResolvedValueOnce({
      emailNotifications: true,
      eventInvites: true,
      eventUpdates: false,
      eventCancellations: true,
    } as never);
    const { PATCH } = await import("../route");

    const response = assertResponse(
      await PATCH(jsonRequest({ start: "2027-03-08T15:00:00.000Z" }), params)
    );

    expect(response.status).toBe(200);
    expect(mockHostRescheduledEmail).not.toHaveBeenCalled();
    expect(mockRescheduledEmail).toHaveBeenCalled();
  });

  it("rejects rescheduling to the current time without sending email", async () => {
    const { PATCH } = await import("../route");

    const response = assertResponse(
      await PATCH(jsonRequest({ start: booking.start.toISOString() }), params)
    );

    expect(response.status).toBe(400);
    expect(mockAvailability).not.toHaveBeenCalled();
    expect(mockRescheduledEmail).not.toHaveBeenCalled();
  });

  it("rejects a stale concurrent reschedule without sending email", async () => {
    tx.booking.findUnique.mockResolvedValueOnce({
      eventId: "event-1",
      start: replacementSlot.start,
      end: replacementSlot.end,
    } as never);
    const { PATCH } = await import("../route");

    const response = assertResponse(
      await PATCH(jsonRequest({ start: "2027-03-08T15:00:00.000Z" }), params)
    );

    expect(response.status).toBe(409);
    expect(tx.calendarEvent.update).not.toHaveBeenCalled();
    expect(mockRescheduledEmail).not.toHaveBeenCalled();
    expect(mockHostRescheduledEmail).not.toHaveBeenCalled();
  });

  it("rejects rescheduling into a concurrently overlapping booking", async () => {
    tx.booking.findMany.mockResolvedValueOnce([
      {
        start: newDate("2027-03-08T15:30:00Z"),
        end: newDate("2027-03-08T16:00:00Z"),
        event: { travelBeforeMinutes: 0, travelAfterMinutes: 0 },
      },
    ] as never);
    const { PATCH } = await import("../route");

    const response = assertResponse(
      await PATCH(jsonRequest({ start: "2027-03-08T15:00:00.000Z" }), params)
    );

    expect(response.status).toBe(409);
    expect(tx.calendarEvent.update).not.toHaveBeenCalled();
    expect(tx.booking.update).not.toHaveBeenCalled();
  });

  it("rejects rescheduling a cancelled booking", async () => {
    mockFindBooking.mockResolvedValueOnce({
      ...booking,
      eventId: null,
    } as never);
    const { PATCH } = await import("../route");

    const response = assertResponse(
      await PATCH(jsonRequest({ start: "2027-03-08T15:00:00.000Z" }), params)
    );

    expect(response.status).toBe(409);
    expect(mockAvailability).not.toHaveBeenCalled();
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("cancels the booking by deleting its event and clearing the relation", async () => {
    const { DELETE } = await import("../route");

    const response = assertResponse(await DELETE(request(), params));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.emailSent).toBe(true);
    expect(tx.calendarEvent.deleteMany).toHaveBeenCalledWith({
      where: { id: "event-1" },
    });
    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "booking-1" },
      data: { eventId: null },
    });
    expect(mockRequestReplan).toHaveBeenCalledWith("user-1");
    expect(mockCancellationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        guestEmail: "guest@example.com",
        start: booking.start,
        timeZone: "America/New_York",
      })
    );
    expect(mockHostCancellationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        hostEmail: "host@example.com",
        guestEmail: "guest@example.com",
        start: booking.start,
        timeZone: "America/New_York",
        note: "Guest note",
      })
    );
  });

  it("does not send duplicate cancellation email when another cancellation wins the race", async () => {
    tx.booking.findUnique.mockResolvedValueOnce({ eventId: null } as never);
    const { DELETE } = await import("../route");

    const response = assertResponse(await DELETE(request(), params));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.alreadyCancelled).toBe(true);
    expect(tx.calendarEvent.deleteMany).not.toHaveBeenCalled();
    expect(mockCancellationEmail).not.toHaveBeenCalled();
    expect(mockHostCancellationEmail).not.toHaveBeenCalled();
  });

  it("treats repeated cancellation as idempotent", async () => {
    mockFindBooking.mockResolvedValueOnce({
      ...booking,
      eventId: null,
    } as never);
    const { DELETE } = await import("../route");

    const response = assertResponse(await DELETE(request(), params));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.alreadyCancelled).toBe(true);
    expect(mockTransaction).not.toHaveBeenCalled();
    expect(mockCancellationEmail).not.toHaveBeenCalled();
    expect(mockHostCancellationEmail).not.toHaveBeenCalled();
  });
});
