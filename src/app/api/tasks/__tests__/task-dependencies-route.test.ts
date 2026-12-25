import { authenticateRequest } from "@/lib/auth/api-auth";
import { prisma } from "@/lib/prisma";
import { requestReplan } from "@/lib/replan-coordinator";

jest.mock("@/lib/auth/api-auth", () => ({ authenticateRequest: jest.fn() }));
jest.mock("@/lib/replan-coordinator", () => ({ requestReplan: jest.fn() }));
jest.mock("@/lib/task-block-push", () => ({
  schedulePushTaskBlock: jest.fn(),
}));
jest.mock("@/lib/user-timezone", () => ({
  getUserTimeZone: jest.fn(async () => "UTC"),
}));

const mockTx = {
  task: {
    create: jest.fn(),
    findUniqueOrThrow: jest.fn(),
  },
  taskDependency: {
    createMany: jest.fn(),
  },
};

jest.mock("@/lib/prisma", () => ({
  prisma: {
    task: { findMany: jest.fn() },
    taskDependency: { findMany: jest.fn() },
    taskListMapping: { findFirst: jest.fn() },
    $transaction: jest.fn(
      async (callback: (transaction: typeof mockTx) => unknown) =>
        callback(mockTx)
    ),
  },
}));

const mockAuthenticateRequest = jest.mocked(authenticateRequest);
const mockTaskFindMany = jest.mocked(prisma.task.findMany);
const mockTaskListMappingFindFirst = jest.mocked(
  prisma.taskListMapping.findFirst
);
const mockTransaction = jest.mocked(prisma.$transaction);
const mockRequestReplan = jest.mocked(requestReplan);

function jsonRequest(body: unknown) {
  return {
    json: async () => body,
    url: "http://localhost/api/tasks",
  } as never;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAuthenticateRequest.mockResolvedValue({ userId: "user-1" } as never);
  mockTaskListMappingFindFirst.mockResolvedValue(null as never);
  mockTx.task.create.mockResolvedValue({ id: "dependent" } as never);
  mockTx.task.findUniqueOrThrow.mockResolvedValue({ id: "dependent" } as never);
  mockTx.taskDependency.createMany.mockResolvedValue({ count: 1 } as never);
});

describe("task dependency API", () => {
  it("creates dependency rows for user-owned blockers", async () => {
    mockTaskFindMany.mockResolvedValue([
      { id: "blocker", isRecurring: false },
    ] as never);
    const { POST } = await import("../route");

    const response = await POST(
      jsonRequest({
        title: "Dependent",
        status: "todo",
        duration: 30,
        dependsOnIds: ["blocker"],
      })
    );

    expect(response?.status).toBe(200);
    expect(mockTx.taskDependency.createMany).toHaveBeenCalledWith({
      data: [{ taskId: "dependent", dependsOnId: "blocker" }],
    });
    expect(mockRequestReplan).toHaveBeenCalledWith("user-1");
  });

  it("rejects blockers outside the user's tasks", async () => {
    mockTaskFindMany.mockResolvedValue([] as never);
    const { POST } = await import("../route");

    const response = await POST(
      jsonRequest({
        title: "Dependent",
        status: "todo",
        duration: 30,
        dependsOnIds: ["other-users-task"],
      })
    );

    expect(response?.status).toBe(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("creates a flexible recurrence without a fixed RRULE", async () => {
    const { POST } = await import("../route");

    const response = await POST(
      jsonRequest({
        title: "Exercise",
        status: "todo",
        duration: 30,
        recurrenceMode: "flexible",
        recurrenceCadenceCount: 3,
        recurrenceCadenceUnit: "week",
      })
    );

    expect(response?.status).toBe(200);
    expect(mockTx.task.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        isRecurring: true,
        recurrenceMode: "flexible",
        recurrenceRule: null,
        recurrenceCadenceCount: 3,
        recurrenceCadenceUnit: "week",
      }),
    });
  });

  it("rejects impossible flexible cadence counts", async () => {
    const { POST } = await import("../route");

    const response = await POST(
      jsonRequest({
        title: "Exercise",
        status: "todo",
        duration: 30,
        recurrenceMode: "flexible",
        recurrenceCadenceCount: 8,
        recurrenceCadenceUnit: "week",
      })
    );

    expect(response?.status).toBe(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it("rejects dependencies on a recurring dependent", async () => {
    const { POST } = await import("../route");

    const response = await POST(
      jsonRequest({
        title: "Dependent",
        status: "todo",
        duration: 30,
        recurrenceRule: "FREQ=DAILY",
        dependsOnIds: ["blocker"],
      })
    );

    expect(response?.status).toBe(400);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
