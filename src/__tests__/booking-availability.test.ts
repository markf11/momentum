import { slotsFromIntervals } from "@/lib/booking-availability";
import { availableIntervals } from "@/lib/scheduler";
import type { WorkWeek } from "@/lib/scheduler/types";

describe("booking availability", () => {
  it("splits free intervals into 15-minute-aligned slots", () => {
    const slots = slotsFromIntervals(
      [
        {
          start: new Date("2027-03-08T14:07:00Z"),
          end: new Date("2027-03-08T15:00:00Z"),
        },
      ],
      30
    );

    expect(slots.map((slot) => slot.start.toISOString())).toEqual([
      "2027-03-08T14:15:00.000Z",
      "2027-03-08T14:30:00.000Z",
    ]);
    expect(slots[1].end.toISOString()).toBe("2027-03-08T15:00:00.000Z");
  });

  it("keeps booking buffers inside the containing free interval", () => {
    const slots = slotsFromIntervals(
      [
        {
          start: new Date("2027-03-08T14:00:00Z"),
          end: new Date("2027-03-08T16:00:00Z"),
        },
      ],
      30,
      { bufferBeforeMinutes: 15, bufferAfterMinutes: 15 }
    );

    expect(slots.map((slot) => slot.start.toISOString())).toEqual([
      "2027-03-08T14:15:00.000Z",
      "2027-03-08T14:30:00.000Z",
      "2027-03-08T14:45:00.000Z",
      "2027-03-08T15:00:00.000Z",
      "2027-03-08T15:15:00.000Z",
    ]);
    expect(slots.at(-1)?.end.toISOString()).toBe("2027-03-08T15:45:00.000Z");
  });

  it("uses scheduler busy-event semantics for public availability", () => {
    const workWeek: WorkWeek = [
      null,
      { start: "09:00", end: "17:00" },
      null,
      null,
      null,
      null,
      null,
    ];
    const free = availableIntervals({
      now: new Date("2027-03-08T13:00:00Z"),
      timeZone: "America/New_York",
      horizonDays: 1,
      workWeek,
      busyEvents: [
        {
          start: new Date("2027-03-08T17:00:00Z"),
          end: new Date("2027-03-08T18:00:00Z"),
        },
        {
          start: new Date("2027-03-08T18:00:00Z"),
          end: new Date("2027-03-08T19:00:00Z"),
          busy: false,
        },
        {
          start: new Date("2027-03-08T20:00:00Z"),
          end: new Date("2027-03-08T21:00:00Z"),
          travelBeforeMinutes: 30,
        },
      ],
    });

    expect(
      free.map((interval) => [
        interval.start.toISOString(),
        interval.end.toISOString(),
      ])
    ).toEqual([
      ["2027-03-08T14:00:00.000Z", "2027-03-08T17:00:00.000Z"],
      ["2027-03-08T18:00:00.000Z", "2027-03-08T19:30:00.000Z"],
      ["2027-03-08T21:00:00.000Z", "2027-03-08T22:00:00.000Z"],
    ]);
  });
});
