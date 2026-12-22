import {
  parseDependsOnIds,
  validateTaskDependencies,
} from "@/lib/task-dependencies";
import { prisma } from "@/lib/prisma";

jest.mock("@/lib/prisma", () => ({
  prisma: {
    task: { findMany: jest.fn() },
    taskDependency: { findMany: jest.fn() },
  },
}));

const mockTaskFindMany = jest.mocked(prisma.task.findMany);
const mockDependencyFindMany = jest.mocked(prisma.taskDependency.findMany);

beforeEach(() => {
  jest.clearAllMocks();
});

describe("parseDependsOnIds", () => {
  it("deduplicates valid string ids", () => {
    expect(parseDependsOnIds(["a", "b", "a", " b "])).toEqual(["a", "b"]);
  });

  it("rejects malformed values", () => {
    expect(parseDependsOnIds("a")).toBeNull();
    expect(parseDependsOnIds(["a", ""])).toBeNull();
    expect(parseDependsOnIds(["a", 1])).toBeNull();
  });
});

describe("validateTaskDependencies", () => {
  it("rejects blockers outside the user's tasks", async () => {
    mockTaskFindMany.mockResolvedValue([] as never);

    await expect(
      validateTaskDependencies({
        userId: "user-1",
        dependsOnIds: ["blocker"],
        dependentWillBeRecurring: false,
      })
    ).resolves.toBe("Dependency task not found");
  });

  it("rejects recurring dependency participants", async () => {
    await expect(
      validateTaskDependencies({
        userId: "user-1",
        dependsOnIds: ["blocker"],
        dependentWillBeRecurring: true,
      })
    ).resolves.toBe("Recurring tasks cannot have dependencies yet");

    mockTaskFindMany.mockResolvedValue([
      { id: "blocker", isRecurring: true },
    ] as never);
    await expect(
      validateTaskDependencies({
        userId: "user-1",
        dependsOnIds: ["blocker"],
        dependentWillBeRecurring: false,
      })
    ).resolves.toBe("Recurring tasks cannot block other tasks yet");
  });

  it("rejects dependency cycles", async () => {
    mockTaskFindMany.mockResolvedValue([
      { id: "b", isRecurring: false },
    ] as never);
    mockDependencyFindMany.mockResolvedValue([
      { taskId: "b", dependsOnId: "a" },
    ] as never);

    await expect(
      validateTaskDependencies({
        userId: "user-1",
        taskId: "a",
        dependsOnIds: ["b"],
        dependentWillBeRecurring: false,
      })
    ).resolves.toBe("Task dependencies cannot form a cycle");
  });

  it("accepts a user-owned acyclic dependency", async () => {
    mockTaskFindMany.mockResolvedValue([
      { id: "b", isRecurring: false },
    ] as never);
    mockDependencyFindMany.mockResolvedValue([
      { taskId: "b", dependsOnId: "c" },
    ] as never);

    await expect(
      validateTaskDependencies({
        userId: "user-1",
        taskId: "a",
        dependsOnIds: ["b"],
        dependentWillBeRecurring: false,
      })
    ).resolves.toBeNull();
  });
});
