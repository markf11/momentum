import { availabilityForBookingLink } from "@/lib/booking-availability";
import { newDate } from "@/lib/date-utils";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    autoScheduleSettings: { findUnique: jest.fn() },
    userSettings: { findUnique: jest.fn() },
    task: { findMany: jest.fn() },
    scheduledBlock: { findMany: jest.fn() },
    calendarEvent: { findMany: jest.fn() },
    booking: { findMany: jest.fn() },
    calendarFeed: { findMany: jest.fn() },
  },
}));

const mockAutoSettings = jest.mocked(prisma.autoScheduleSettings.findUnique);
const mockUserSettings = jest.mocked(prisma.userSettings.findUnique);
const mockTasks = jest.mocked(prisma.task.findMany);
const mockBlocks = jest.mocked(prisma.scheduledBlock.findMany);
const mockEvents = jest.mocked(prisma.calendarEvent.findMany);
const mockBookings = jest.mocked(prisma.booking.findMany);
const mockFeeds = jest.mocked(prisma.calendarFeed.findMany);

const link = {
  id: "link-1",
  userId: "user-1",
  durationMinutes: 30,
  horizonDays: 1,
  bufferBeforeMinutes: 15,
  bufferAfterMinutes: 10,
  workSchedule: null,
};

function eventRow(overrides: Record<string, unknown>) {
  return {
    id: "event-1",
    feedId: "feed-1",
    externalEventId: null,
    start: newDate("2027-03-08T14:00:00Z"),
    end: newDate("2027-03-08T14:30:00Z"),
    isRecurring: false,
    recurrenceRule: null,
    isMaster: false,
    masterEventId: null,
    status: "confirmed",
    transparency: "opaque",
    travelBeforeMinutes: 15,
    travelAfterMinutes: 10,
    allDay: false,
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAutoSettings.mockResolvedValue(null as never);
  mockUserSettings.mockResolvedValue({ timeZone: "UTC" } as never);
  mockTasks.mockResolvedValue([] as never);
  mockBlocks.mockResolvedValue([] as never);
  mockEvents.mockResolvedValue([] as never);
  mockBookings.mockResolvedValue([] as never);
  mockFeeds.mockResolvedValue([{ id: "feed-1" }] as never);
});

describe("availabilityForBookingLink", () => {
  it("excludes the rescheduled booking event from its own availability", async () => {
    mockEvents.mockResolvedValue([eventRow({ id: "event-current" })] as never);

    const slots = await availabilityForBookingLink(
      link as never,
      newDate("2027-03-08T13:00:00Z"),
      {
        excludeBookingId: "booking-current",
        excludeEventId: "event-current",
        durationMinutes: 30,
        bufferBeforeMinutes: 15,
        bufferAfterMinutes: 10,
      }
    );

    expect(
      slots.some(
        (slot) => slot.start.toISOString() === "2027-03-08T14:15:00.000Z"
      )
    ).toBe(true);
  });

  it("uses stored booking travel padding when spacing later bookings", async () => {
    mockEvents.mockResolvedValue([eventRow({ id: "event-existing" })] as never);

    const slots = await availabilityForBookingLink(
      link as never,
      newDate("2027-03-08T13:00:00Z")
    );

    expect(
      slots.some(
        (slot) => slot.start.toISOString() === "2027-03-08T14:45:00.000Z"
      )
    ).toBe(false);
    expect(
      slots.some(
        (slot) => slot.start.toISOString() === "2027-03-08T15:00:00.000Z"
      )
    ).toBe(true);
  });
});
