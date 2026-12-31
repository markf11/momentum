import { expandRecurrenceOccurrences } from "@/lib/recurrence-expansion";

import { useCalendarStore } from "@/store/calendar";
import { useSettingsStore } from "@/store/settings";
import { useTaskStore } from "@/store/task";

import { CalendarEvent } from "@/types/calendar";

jest.mock("zustand/middleware", () => ({
  persist: (config: unknown) => config,
}));

function event(overrides: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: "event",
    feedId: "feed",
    title: "Weekly review",
    start: new Date("2027-01-01T14:00:00.000Z"),
    end: new Date("2027-01-01T15:00:00.000Z"),
    isRecurring: true,
    recurrenceRule: "FREQ=WEEKLY;BYDAY=FR",
    allDay: false,
    isMaster: false,
    ...overrides,
  };
}

describe("calendar recurrence display", () => {
  beforeEach(() => {
    useCalendarStore.setState({ events: [], feeds: [] });
    useTaskStore.setState({ tasks: [], scheduledBlocks: [] });
    const settings = useSettingsStore.getState();
    useSettingsStore.setState({
      user: { ...settings.user, timeZone: "UTC" },
    });
  });

  it("expands a local weekly event into following weeks", () => {
    useCalendarStore.setState({ events: [event({})] });

    const items = useCalendarStore
      .getState()
      .getAllCalendarItems(
        new Date("2027-01-04T00:00:00.000Z"),
        new Date("2027-01-10T23:59:59.000Z")
      );

    expect(items).toHaveLength(1);
    expect(items[0].start.toISOString()).toBe("2027-01-08T14:00:00.000Z");
    expect(items[0].end.toISOString()).toBe("2027-01-08T15:00:00.000Z");
    expect(items[0].masterEventId).toBe("event");
    expect(items[0].isExpandedInstance).toBe(true);
  });

  it("uses stored provider instances instead of expanding their master again", () => {
    useCalendarStore.setState({
      events: [
        event({ id: "master", isMaster: true }),
        event({
          id: "stored-instance",
          masterEventId: "master",
          start: new Date("2027-01-08T14:00:00.000Z"),
          end: new Date("2027-01-08T15:00:00.000Z"),
        }),
      ],
    });

    const items = useCalendarStore
      .getState()
      .getAllCalendarItems(
        new Date("2027-01-04T00:00:00.000Z"),
        new Date("2027-01-10T23:59:59.000Z")
      );

    expect(items.map((item) => item.id)).toEqual(["stored-instance"]);
  });

  it("treats provider instance rows with recurringEventId as authoritative", () => {
    useCalendarStore.setState({
      events: [
        event({
          id: "google-instance",
          recurringEventId: "external-master",
          start: new Date("2027-01-08T14:00:00.000Z"),
          end: new Date("2027-01-08T15:00:00.000Z"),
        }),
      ],
    });

    const items = useCalendarStore
      .getState()
      .getAllCalendarItems(
        new Date("2027-01-04T00:00:00.000Z"),
        new Date("2027-01-10T23:59:59.000Z")
      );

    expect(items.map((item) => item.id)).toEqual(["google-instance"]);
  });

  it("keeps a malformed recurring event visible on its stored date", () => {
    useCalendarStore.setState({
      events: [event({ recurrenceRule: "NOT-A-RULE" })],
    });

    const items = useCalendarStore
      .getState()
      .getAllCalendarItems(
        new Date("2027-01-01T00:00:00.000Z"),
        new Date("2027-01-01T23:59:59.000Z")
      );

    expect(items.map((item) => item.id)).toEqual(["event"]);
  });

  it("keeps recurring occurrences at local wall time across DST", () => {
    const occurrences = expandRecurrenceOccurrences(
      "FREQ=WEEKLY;BYDAY=MO",
      new Date("2027-03-08T15:00:00.000Z"),
      "America/New_York",
      new Date("2027-03-15T00:00:00.000Z"),
      new Date("2027-03-15T23:59:59.000Z")
    );

    expect(occurrences.map((date) => date.toISOString())).toEqual([
      "2027-03-15T14:00:00.000Z",
    ]);
  });
});
