import { GaxiosError } from "gaxios";

import {
  createGoogleEvent,
  deleteGoogleEvent,
  updateGoogleEvent,
} from "@/lib/google-calendar";
import { prisma } from "@/lib/prisma";
import {
  pushTaskBlock,
  removeAllTaskBlocks,
  repushDirtyBlocks,
} from "@/lib/task-block-push";

jest.mock("@/lib/google-calendar", () => ({
  createGoogleEvent: jest.fn(),
  updateGoogleEvent: jest.fn(),
  deleteGoogleEvent: jest.fn(),
}));

jest.mock("@/lib/prisma", () => ({
  prisma: {
    task: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    scheduledBlock: {
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    calendarEvent: {
      deleteMany: jest.fn(),
    },
    autoScheduleSettings: {
      findUnique: jest.fn(),
    },
    userSettings: {
      findUnique: jest.fn(),
    },
    calendarFeed: {
      findFirst: jest.fn(),
    },
  },
}));

jest.mock("@/lib/logger", () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const mockPrisma = prisma as unknown as {
  task: {
    findUnique: jest.Mock;
    findMany: jest.Mock;
    update: jest.Mock;
  };
  scheduledBlock: {
    update: jest.Mock;
    updateMany: jest.Mock;
  };
  calendarEvent: { deleteMany: jest.Mock };
  autoScheduleSettings: { findUnique: jest.Mock };
  userSettings: { findUnique: jest.Mock };
  calendarFeed: { findFirst: jest.Mock };
};
const mockCreate = createGoogleEvent as jest.Mock;
const mockUpdate = updateGoogleEvent as jest.Mock;
const mockDelete = deleteGoogleEvent as jest.Mock;

const USER = "user-1";

function gaxios404(): GaxiosError {
  const err = Object.create(GaxiosError.prototype) as GaxiosError;
  err.message = "Not Found";
  // @ts-expect-error partial response is sufficient for the helper
  err.response = { status: 404 };
  return err;
}

function block(overrides: Record<string, unknown> = {}) {
  return {
    id: "block-1",
    taskId: "task-1",
    start: new Date("2026-06-12T14:00:00Z"),
    end: new Date("2026-06-12T15:00:00Z"),
    externalEventId: null,
    externalFeedId: null,
    pushDirty: false,
    ...overrides,
  };
}

function baseTask(
  scheduledBlocks = [block()],
  overrides: Record<string, unknown> = {}
) {
  return {
    id: "task-1",
    userId: USER,
    title: "Write report",
    status: "todo",
    blockEventId: null,
    blockFeedId: null,
    blockDirty: false,
    scheduledBlocks,
    ...overrides,
  };
}

function settings(overrides: Record<string, unknown> = {}) {
  return {
    userId: USER,
    pushTasksToCalendar: true,
    pushTasksFeedId: "feed-1",
    ...overrides,
  };
}

function googleFeed(id = "feed-1", url = "gcal-id-1") {
  return {
    id,
    type: "GOOGLE",
    url,
    accountId: "acct-1",
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.task.update.mockResolvedValue({});
  mockPrisma.scheduledBlock.update.mockResolvedValue({});
  mockPrisma.scheduledBlock.updateMany.mockResolvedValue({});
  mockPrisma.calendarEvent.deleteMany.mockResolvedValue({});
  mockPrisma.userSettings.findUnique.mockResolvedValue({
    userId: USER,
    timeZone: "America/Chicago",
  });
  mockPrisma.autoScheduleSettings.findUnique.mockResolvedValue(settings());
  mockPrisma.calendarFeed.findFirst.mockResolvedValue(googleFeed());
});

describe("pushTaskBlock", () => {
  test("creates one Google event per scheduled chunk", async () => {
    const second = block({
      id: "block-2",
      start: new Date("2026-06-13T14:00:00Z"),
      end: new Date("2026-06-13T15:30:00Z"),
    });
    mockPrisma.task.findUnique.mockResolvedValue(baseTask([block(), second]));
    mockCreate
      .mockResolvedValueOnce({ id: "evt-1" })
      .mockResolvedValueOnce({ id: "evt-2" });

    await pushTaskBlock(USER, "task-1");

    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockCreate).toHaveBeenNthCalledWith(
      1,
      "acct-1",
      USER,
      "gcal-id-1",
      expect.objectContaining({
        start: new Date("2026-06-12T14:00:00Z"),
        end: new Date("2026-06-12T15:00:00Z"),
        timeZone: "America/Chicago",
      })
    );
    expect(mockCreate).toHaveBeenNthCalledWith(
      2,
      "acct-1",
      USER,
      "gcal-id-1",
      expect.objectContaining({
        start: new Date("2026-06-13T14:00:00Z"),
        end: new Date("2026-06-13T15:30:00Z"),
      })
    );
    expect(mockPrisma.scheduledBlock.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "block-1" },
        data: expect.objectContaining({
          externalEventId: "evt-1",
          externalFeedId: "feed-1",
          pushDirty: false,
        }),
      })
    );
    expect(mockPrisma.scheduledBlock.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "block-2" },
        data: expect.objectContaining({
          externalEventId: "evt-2",
          externalFeedId: "feed-1",
        }),
      })
    );
  });

  test("updates a dirty chunk on the same feed", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(
      baseTask([
        block({
          externalEventId: "evt-1",
          externalFeedId: "feed-1",
          pushDirty: true,
        }),
      ])
    );

    await pushTaskBlock(USER, "task-1");

    expect(mockUpdate).toHaveBeenCalledWith(
      "acct-1",
      USER,
      "gcal-id-1",
      "evt-1",
      expect.objectContaining({ mode: "single" })
    );
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  test("recreates a chunk whose Google event was manually deleted", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(
      baseTask([
        block({
          externalEventId: "evt-gone",
          externalFeedId: "feed-1",
          pushDirty: true,
        }),
      ])
    );
    mockUpdate.mockRejectedValue(gaxios404());
    mockCreate.mockResolvedValue({ id: "evt-new" });

    await pushTaskBlock(USER, "task-1");

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockPrisma.scheduledBlock.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ externalEventId: "evt-new" }),
      })
    );
  });

  test("moves a chunk when the target feed changes", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(
      baseTask([
        block({ externalEventId: "evt-old", externalFeedId: "feed-old" }),
      ])
    );
    mockPrisma.calendarFeed.findFirst.mockImplementation((query) => {
      const id = (query as { where: { id: string } }).where.id;
      return Promise.resolve(
        id === "feed-1" ? googleFeed() : googleFeed("feed-old", "gcal-old")
      );
    });

    await pushTaskBlock(USER, "task-1");

    expect(mockDelete).toHaveBeenCalledWith(
      "acct-1",
      USER,
      "gcal-old",
      "evt-old",
      "single"
    );
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  test("deletes chunk events when the task is completed", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(
      baseTask(
        [
          block({ externalEventId: "evt-1", externalFeedId: "feed-1" }),
          block({
            id: "block-2",
            externalEventId: "evt-2",
            externalFeedId: "feed-1",
          }),
        ],
        { status: "completed" }
      )
    );

    await pushTaskBlock(USER, "task-1");

    expect(mockDelete).toHaveBeenCalledTimes(2);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockPrisma.scheduledBlock.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          externalEventId: null,
          externalFeedId: null,
        }),
      })
    );
  });

  test("removes the legacy whole-task event before using chunk events", async () => {
    mockPrisma.task.findUnique.mockResolvedValue(
      baseTask([block()], {
        blockEventId: "legacy-evt",
        blockFeedId: "feed-1",
        blockDirty: true,
      })
    );
    mockCreate.mockResolvedValue({ id: "evt-1" });

    await pushTaskBlock(USER, "task-1");

    expect(mockDelete).toHaveBeenCalledWith(
      "acct-1",
      USER,
      "gcal-id-1",
      "legacy-evt",
      "single"
    );
    expect(mockPrisma.task.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          blockEventId: null,
          blockFeedId: null,
          blockDirty: false,
        },
      })
    );
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});

describe("repushDirtyBlocks", () => {
  test("does not rewrite unchanged clean chunks after a re-plan", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      baseTask([block({ externalEventId: "evt-1", externalFeedId: "feed-1" })]),
    ]);

    await repushDirtyBlocks(USER);

    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  test("deletes orphaned chunk events removed by a re-plan", async () => {
    mockPrisma.task.findMany.mockResolvedValue([]);

    await repushDirtyBlocks(USER, [
      { externalEventId: "evt-orphan", externalFeedId: "feed-1" },
    ]);

    expect(mockDelete).toHaveBeenCalledWith(
      "acct-1",
      USER,
      "gcal-id-1",
      "evt-orphan",
      "single"
    );
  });
});

describe("removeAllTaskBlocks", () => {
  test("deletes legacy and chunk events and clears local state", async () => {
    mockPrisma.task.findMany.mockResolvedValue([
      baseTask(
        [block({ externalEventId: "evt-1", externalFeedId: "feed-1" })],
        { blockEventId: "legacy-evt", blockFeedId: "feed-1" }
      ),
    ]);

    await removeAllTaskBlocks(USER);

    expect(mockDelete).toHaveBeenCalledTimes(2);
    expect(mockPrisma.scheduledBlock.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          externalEventId: null,
          externalFeedId: null,
          pushDirty: false,
        },
      })
    );
    expect(mockPrisma.task.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          blockEventId: null,
          blockFeedId: null,
          blockDirty: false,
        },
      })
    );
  });
});
