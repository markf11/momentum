import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";
import { requestReplan } from "@/lib/replan-coordinator";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/replan-coordinator", () => ({ requestReplan: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  prisma: {
    workSchedule: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  },
}));

const mockAuthenticateRequest = jest.mocked(authenticateRequest);
const mockFindFirst = jest.mocked(prisma.workSchedule.findFirst);
const mockCreate = jest.mocked(prisma.workSchedule.create);
const mockUpdate = jest.mocked(prisma.workSchedule.update);
const mockDelete = jest.mocked(prisma.workSchedule.delete);
const mockRequestReplan = jest.mocked(requestReplan);

const WEEK = [
  null,
  { start: "18:00", end: "20:00" },
  { start: "18:00", end: "20:00" },
  { start: "18:00", end: "20:00" },
  { start: "18:00", end: "20:00" },
  { start: "18:00", end: "20:00" },
  null,
];

function jsonRequest(
  body: unknown,
  url = "http://localhost/api/work-schedules"
) {
  return {
    json: async () => body,
    url,
  } as never;
}

function assertResponse<T>(response: T | undefined): T {
  if (response == null) throw new Error("expected a route response");
  return response;
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthenticateRequest.mockResolvedValue({ userId: "user-1" } as never);
});

describe("work schedule routes", () => {
  it("rejects malformed weekly hours", async () => {
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(jsonRequest({ name: "Evenings", workHours: WEEK.slice(0, 6) }))
    );

    expect(response.status).toBe(400);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("creates a canonical user-owned schedule", async () => {
    const reversed = WEEK.map((day) =>
      day ? { end: day.end, start: day.start } : null
    );
    mockFindFirst.mockResolvedValue(null as never);
    mockCreate.mockResolvedValue({ id: "schedule-1" } as never);
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(jsonRequest({ name: " Evenings ", workHours: reversed }))
    );

    expect(response.status).toBe(201);
    expect(mockCreate).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        name: "Evenings",
        workHours: JSON.stringify(WEEK),
      },
    });
  });

  it("does not update another user's schedule", async () => {
    mockFindFirst.mockResolvedValue(null as never);
    const { PATCH } = await import("../[id]/route");

    const response = assertResponse(
      await PATCH(jsonRequest({ name: "Evenings" }), params("schedule-1"))
    );

    expect(response.status).toBe(404);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockRequestReplan).not.toHaveBeenCalled();
  });

  it("updates a valid schedule and requests a re-plan", async () => {
    mockFindFirst
      .mockResolvedValueOnce({ id: "schedule-1" } as never)
      .mockResolvedValueOnce(null as never);
    mockUpdate.mockResolvedValue({ id: "schedule-1" } as never);
    const { PATCH } = await import("../[id]/route");

    const response = assertResponse(
      await PATCH(
        jsonRequest({ name: "Evenings", workHours: WEEK }),
        params("schedule-1")
      )
    );

    expect(response.status).toBe(200);
    expect(mockUpdate).toHaveBeenCalledWith({
      where: { id: "schedule-1" },
      data: { name: "Evenings", workHours: JSON.stringify(WEEK) },
    });
    expect(mockRequestReplan).toHaveBeenCalledWith("user-1");
  });

  it("deletes a user-owned schedule and requests a re-plan", async () => {
    mockFindFirst.mockResolvedValue({ id: "schedule-1" } as never);
    mockDelete.mockResolvedValue({ id: "schedule-1" } as never);
    const { DELETE } = await import("../[id]/route");

    const response = assertResponse(
      await DELETE(jsonRequest({}), params("schedule-1"))
    );

    expect(response.status).toBe(204);
    expect(mockDelete).toHaveBeenCalledWith({ where: { id: "schedule-1" } });
    expect(mockRequestReplan).toHaveBeenCalledWith("user-1");
  });
});
