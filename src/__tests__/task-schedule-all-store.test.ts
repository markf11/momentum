jest.mock("zustand/middleware", () => ({
  persist: (config: unknown) => config,
}));

import { useTaskStore } from "@/store/task";

function jsonResponse(body: unknown) {
  return {
    ok: true,
    json: jest.fn().mockResolvedValue(body),
  } as unknown as Response;
}

describe("scheduleAllTasks store refresh", () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    useTaskStore.setState({
      tasks: [],
      scheduledBlocks: [],
      loading: false,
      error: null,
    });
  });

  it("uses the complete schedule response instead of merging into an empty store", async () => {
    const nonAutoScheduledTask = {
      id: "task-not-auto",
      title: "Keep visible",
      isAutoScheduled: false,
    };
    global.fetch = jest.fn((input) => {
      const url = String(input);
      if (url === "/api/tasks/schedule-all") {
        return Promise.resolve(jsonResponse([nonAutoScheduledTask]));
      }
      if (url === "/api/scheduled-blocks") {
        return Promise.resolve(jsonResponse([]));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    }) as unknown as typeof fetch;

    await useTaskStore.getState().scheduleAllTasks();

    expect(useTaskStore.getState().tasks).toEqual([nonAutoScheduledTask]);
  });
});
