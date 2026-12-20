import {
  getGoogleCalendarClient,
  updateGoogleEvent,
} from "@/lib/google-calendar";

function clientFixture(
  eventData: Record<string, unknown>,
  instanceId?: string
) {
  const events = {
    get: jest.fn().mockResolvedValue({ data: eventData }),
    instances: jest.fn().mockResolvedValue({
      data: { items: instanceId ? [{ id: instanceId }] : [] },
    }),
    patch: jest.fn().mockResolvedValue({ data: {} }),
  };
  const getClient = jest.fn().mockResolvedValue({
    events,
  }) as unknown as typeof getGoogleCalendarClient;
  return { events, getClient };
}

describe("updateGoogleEvent", () => {
  it("updates a plain event directly without querying recurring instances", async () => {
    const { events, getClient } = clientFixture({ id: "evt-1" });

    await updateGoogleEvent(
      "acct-1",
      "user-1",
      "calendar-1",
      "evt-1",
      {
        title: "Task block",
        start: new Date("2027-03-08T15:00:00.000Z"),
        end: new Date("2027-03-08T16:00:00.000Z"),
        mode: "single",
        timeZone: "UTC",
      },
      getClient
    );

    expect(events.instances).not.toHaveBeenCalled();
    expect(events.patch).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "evt-1" })
    );
  });

  it("still updates a recurring occurrence through the series instances API", async () => {
    const { events, getClient } = clientFixture(
      { id: "evt-1", recurringEventId: "master-1" },
      "occurrence-1"
    );

    await updateGoogleEvent(
      "acct-1",
      "user-1",
      "calendar-1",
      "evt-1",
      {
        title: "Task block",
        start: new Date("2027-03-08T15:00:00.000Z"),
        end: new Date("2027-03-08T16:00:00.000Z"),
        mode: "single",
        timeZone: "UTC",
      },
      getClient
    );

    expect(events.instances).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "master-1" })
    );
    expect(events.patch).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "occurrence-1" })
    );
  });
});
