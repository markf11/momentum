import { availabilityForBookingLink } from "@/lib/booking-availability";
import { newDate } from "@/lib/date-utils";
import { prisma } from "@/lib/prisma";
import { requestReplan } from "@/lib/replan-coordinator";

jest.mock("@/lib/booking-availability", () => ({
  availabilityForBookingLink: jest.fn(),
}));
jest.mock("@/lib/replan-coordinator", () => ({ requestReplan: jest.fn() }));

const tx = {
  $executeRaw: jest.fn(),
  booking: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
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
    $transaction: jest.fn(),
  },
}));

const mockFindBooking = jest.mocked(prisma.booking.findUnique);
const mockTransaction = jest.mocked(prisma.$transaction);
const mockAvailability = jest.mocked(availabilityForBookingLink);
const mockRequestReplan = jest.mocked(requestReplan);

const booking = {
  id: "booking-1",
  linkId: "link-1",
  eventId: "event-1",
  guestName: "Guest",
  guestEmail: "guest@example.com",
  start: newDate("2027-03-08T14:00:00Z"),
  end: newDate("2027-03-08T14:30:00Z"),
  link: {
    id: "link-1",
    userId: "user-1",
    title: "Intro call",
    durationMinutes: 30,
    horizonDays: 14,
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
  mockFindBooking.mockResolvedValue(booking as never);
  mockAvailability.mockResolvedValue([replacementSlot] as never);
  tx.$executeRaw.mockResolvedValue(1 as never);
  tx.booking.findUnique.mockResolvedValue({ eventId: "event-1" } as never);
  tx.booking.findFirst.mockResolvedValue(null as never);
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
      { excludeBookingId: "booking-1", durationMinutes: 30 }
    );
  });

  it("reschedules the event and booking transactionally", async () => {
    const { PATCH } = await import("../route");

    const response = assertResponse(
      await PATCH(jsonRequest({ start: "2027-03-08T15:00:00.000Z" }), params)
    );

    expect(response.status).toBe(200);
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.booking.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        id: { not: "booking-1" },
        eventId: { not: null },
      }),
      select: { id: true },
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
  });

  it("rejects rescheduling into a concurrently overlapping booking", async () => {
    tx.booking.findFirst.mockResolvedValueOnce({
      id: "other-booking",
    } as never);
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

    expect(response.status).toBe(200);
    expect(tx.calendarEvent.deleteMany).toHaveBeenCalledWith({
      where: { id: "event-1" },
    });
    expect(tx.booking.update).toHaveBeenCalledWith({
      where: { id: "booking-1" },
      data: { eventId: null },
    });
    expect(mockRequestReplan).toHaveBeenCalledWith("user-1");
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
  });
});
