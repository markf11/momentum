import { authenticateRequest } from "@/lib/auth/api-auth";
import { sendBookingCancellationEmail } from "@/lib/email/booking-confirmation";
import { prisma } from "@/lib/prisma";
import { requestReplan } from "@/lib/replan-coordinator";
import { userOwnsWorkSchedule } from "@/lib/task-work-schedule";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/email/booking-confirmation", () => ({
  sendBookingCancellationEmail: jest.fn(),
}));
jest.mock("@/lib/replan-coordinator", () => ({ requestReplan: jest.fn() }));
jest.mock("@/lib/task-work-schedule", () => ({
  userOwnsWorkSchedule: jest.fn(),
}));

const tx = {
  $executeRaw: jest.fn(),
  bookingLink: {
    findFirst: jest.fn(),
    delete: jest.fn(),
  },
  calendarEvent: {
    deleteMany: jest.fn(),
  },
};

jest.mock("@/lib/prisma", () => ({
  prisma: {
    bookingLink: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    userSettings: {
      findUnique: jest.fn(),
    },
    $transaction: jest.fn(),
  },
}));

const mockAuthenticateRequest = jest.mocked(authenticateRequest);
const mockFindUnique = jest.mocked(prisma.bookingLink.findUnique);
const mockFindFirst = jest.mocked(prisma.bookingLink.findFirst);
const mockCreate = jest.mocked(prisma.bookingLink.create);
const mockUpdate = jest.mocked(prisma.bookingLink.update);
const mockFindUserSettings = jest.mocked(prisma.userSettings.findUnique);
const mockTransaction = jest.mocked(prisma.$transaction);
const mockCancellationEmail = jest.mocked(sendBookingCancellationEmail);
const mockRequestReplan = jest.mocked(requestReplan);
const mockUserOwnsWorkSchedule = jest.mocked(userOwnsWorkSchedule);

function jsonRequest(
  body: unknown,
  url = "http://localhost/api/booking-links"
) {
  return { json: async () => body, url } as never;
}

function assertResponse<T>(response: T | undefined): T {
  if (response == null) throw new Error("expected a route response");
  return response;
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthenticateRequest.mockResolvedValue({ userId: "user-1" } as never);
  mockFindUnique.mockResolvedValue(null as never);
  mockUserOwnsWorkSchedule.mockResolvedValue(true as never);
  mockFindUserSettings.mockResolvedValue({ timeZone: "UTC" } as never);
  mockCancellationEmail.mockResolvedValue(true as never);
  tx.$executeRaw.mockReset().mockResolvedValue(1 as never);
  tx.bookingLink.findFirst.mockReset().mockResolvedValue(null as never);
  tx.bookingLink.delete
    .mockReset()
    .mockResolvedValue({ id: "link-1" } as never);
  tx.calendarEvent.deleteMany
    .mockReset()
    .mockResolvedValue({ count: 1 } as never);
  mockTransaction.mockImplementation((async (callback: unknown) =>
    (callback as (transaction: typeof tx) => unknown)(tx)) as never);
});

describe("booking link routes", () => {
  it("rejects an invalid duration", async () => {
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(jsonRequest({ title: "Intro", durationMinutes: 10 }))
    );

    expect(response.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("creates a link with a generated public slug", async () => {
    mockCreate.mockResolvedValue({ id: "link-1" } as never);
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(
        jsonRequest({
          title: " Intro call ",
          durationMinutes: 30,
          horizonDays: 14,
          workScheduleId: "schedule-1",
        })
      )
    );

    expect(response.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "user-1",
        title: "Intro call",
        durationMinutes: 30,
        horizonDays: 14,
        workScheduleId: "schedule-1",
        slug: expect.any(String),
      }),
      include: { workSchedule: true },
    });
  });

  it("rejects an invalid buffer", async () => {
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(
        jsonRequest({
          title: "Intro",
          durationMinutes: 30,
          bufferBeforeMinutes: 241,
        })
      )
    );

    expect(response.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("creates a link with booking buffers", async () => {
    mockCreate.mockResolvedValue({ id: "link-1" } as never);
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(
        jsonRequest({
          title: "Intro",
          durationMinutes: 30,
          bufferBeforeMinutes: 15,
          bufferAfterMinutes: 10,
        })
      )
    );

    expect(response.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        bufferBeforeMinutes: 15,
        bufferAfterMinutes: 10,
      }),
      include: { workSchedule: true },
    });
  });

  it("does not update another user's link", async () => {
    mockFindFirst.mockResolvedValue(null as never);
    const { PATCH } = await import("../[id]/route");

    const response = assertResponse(
      await PATCH(jsonRequest({ active: false }), params("link-1"))
    );

    expect(response.status).toBe(404);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("updates buffers for an owned link", async () => {
    mockFindFirst.mockResolvedValue({ id: "link-1" } as never);
    mockUpdate.mockResolvedValue({ id: "link-1" } as never);
    const { PATCH } = await import("../[id]/route");

    const response = assertResponse(
      await PATCH(
        jsonRequest({ bufferBeforeMinutes: 15, bufferAfterMinutes: 10 }),
        params("link-1")
      )
    );

    expect(response.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { bufferBeforeMinutes: 15, bufferAfterMinutes: 10 },
      include: { workSchedule: true },
    });
  });

  it("updates active state for an owned link", async () => {
    mockFindFirst.mockResolvedValue({ id: "link-1" } as never);
    mockUpdate.mockResolvedValue({ id: "link-1", active: false } as never);
    const { PATCH } = await import("../[id]/route");

    const response = assertResponse(
      await PATCH(jsonRequest({ active: false }), params("link-1"))
    );

    expect(response.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "link-1" },
      data: { active: false },
      include: { workSchedule: true },
    });
  });

  it("cancels active booking events when deleting a link", async () => {
    const start = new Date("2027-03-08T14:00:00.000Z");
    tx.bookingLink.findFirst.mockResolvedValue({
      id: "link-1",
      title: "Intro call",
      bookings: [
        {
          id: "booking-1",
          eventId: "event-1",
          guestName: "Guest",
          guestEmail: "guest@example.com",
          start,
        },
      ],
    } as never);
    const { DELETE } = await import("../[id]/route");

    const response = assertResponse(
      await DELETE(jsonRequest({}), params("link-1"))
    );

    expect(response.status).toBe(204);
    expect(tx.calendarEvent.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["event-1"] } },
    });
    expect(tx.bookingLink.delete).toHaveBeenCalledWith({
      where: { id: "link-1" },
    });
    expect(mockRequestReplan).toHaveBeenCalledWith("user-1");
    expect(mockCancellationEmail).toHaveBeenCalledWith({
      guestName: "Guest",
      guestEmail: "guest@example.com",
      title: "Intro call",
      start,
      timeZone: "UTC",
    });
  });

  it("does not delete events or email guests when a link has no active bookings", async () => {
    tx.bookingLink.findFirst.mockResolvedValue({
      id: "link-1",
      title: "Intro call",
      bookings: [],
    } as never);
    const { DELETE } = await import("../[id]/route");

    const response = assertResponse(
      await DELETE(jsonRequest({}), params("link-1"))
    );

    expect(response.status).toBe(204);
    expect(tx.calendarEvent.deleteMany).not.toHaveBeenCalled();
    expect(mockCancellationEmail).not.toHaveBeenCalled();
  });

  it("returns not found when deleting another user's link", async () => {
    const { DELETE } = await import("../[id]/route");

    const response = assertResponse(
      await DELETE(jsonRequest({}), params("link-1"))
    );

    expect(response.status).toBe(404);
    expect(tx.bookingLink.delete).not.toHaveBeenCalled();
    expect(tx.calendarEvent.deleteMany).not.toHaveBeenCalled();
  });
});
