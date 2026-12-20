jest.mock("zustand/middleware", () => ({
  persist: (config: unknown) => config,
}));

import { useCalendarStore } from "@/store/calendar";
import { useTaskStore } from "@/store/task";

function jsonResponse(body: unknown) {
  return {
    ok: true,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response;
}

const feed = {
  id: "feed-1",
  name: "Fixture calendar",
  type: "LOCAL" as const,
  enabled: true,
};

const movedBlock = {
  id: "block-1",
  taskId: "task-1",
  start: "2026-12-21T17:30:00.000Z",
  end: "2026-12-21T18:30:00.000Z",
  chunkIndex: 0,
  locked: false,
  status: "on_time" as const,
};

describe("calendar feed scheduling refresh", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    useCalendarStore.setState({
      feeds: [{ ...feed }],
      events: [],
      isLoading: false,
      error: undefined,
    });
    useTaskStore.setState({
      tasks: [],
      scheduledBlocks: [],
      loading: false,
      error: null,
    });

    global.fetch = jest.fn((input) => {
      const url = String(input);
      if (url === "/api/feeds/feed-1") {
        return Promise.resolve(jsonResponse({}));
      }
      if (url === "/api/tasks/schedule-all") {
        return Promise.resolve(jsonResponse([]));
      }
      if (url === "/api/scheduled-blocks") {
        return Promise.resolve(jsonResponse([movedBlock]));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    }) as unknown as typeof fetch;
  });

  it("refreshes scheduled blocks after toggling a feed", async () => {
    await useCalendarStore.getState().toggleFeed(feed.id);

    expect(useCalendarStore.getState().feeds[0].enabled).toBe(false);
    expect(useTaskStore.getState().scheduledBlocks).toEqual([movedBlock]);
    expect(global.fetch).toHaveBeenCalledWith(
      "/api/tasks/schedule-all",
      expect.objectContaining({ method: "POST" })
    );
  });

  it("refreshes scheduled blocks after removing a feed", async () => {
    await useCalendarStore.getState().removeFeed(feed.id);

    expect(useCalendarStore.getState().feeds).toEqual([]);
    expect(useTaskStore.getState().scheduledBlocks).toEqual([movedBlock]);
  });
});
