import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";
import { userOwnsWorkSchedule } from "@/lib/task-work-schedule";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/task-work-schedule", () => ({
  userOwnsWorkSchedule: jest.fn(),
}));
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
  },
}));

const mockAuthenticateRequest = jest.mocked(authenticateRequest);
const mockFindUnique = jest.mocked(prisma.bookingLink.findUnique);
const mockFindFirst = jest.mocked(prisma.bookingLink.findFirst);
const mockCreate = jest.mocked(prisma.bookingLink.create);
const mockUpdate = jest.mocked(prisma.bookingLink.update);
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
});
