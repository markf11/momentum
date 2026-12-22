import {
  isValidWorkWeekHours,
  parseStoredWorkWeekHours,
  serializeWorkWeekHours,
} from "@/lib/work-schedules";

const WEEK = [
  null,
  { start: "09:00", end: "17:00" },
  { start: "09:00", end: "17:00" },
  { start: "09:00", end: "17:00" },
  { start: "09:00", end: "17:00" },
  { start: "09:00", end: "17:00" },
  null,
];

describe("work schedule validation", () => {
  it("accepts a valid Sunday-first week", () => {
    expect(isValidWorkWeekHours(WEEK)).toBe(true);
    expect(serializeWorkWeekHours(JSON.stringify(WEEK))).toBe(
      JSON.stringify(WEEK)
    );
    expect(parseStoredWorkWeekHours(JSON.stringify(WEEK))).toEqual(WEEK);
  });

  it("canonicalizes object key order before storage", () => {
    const reversed = WEEK.map((day) =>
      day ? { end: day.end, start: day.start } : null
    );
    expect(serializeWorkWeekHours(reversed)).toBe(JSON.stringify(WEEK));
  });

  it("rejects malformed days, non-quarter-hour times, and backwards ranges", () => {
    expect(isValidWorkWeekHours(WEEK.slice(0, 6))).toBe(false);
    expect(
      isValidWorkWeekHours([
        ...WEEK.slice(0, 1),
        { start: "09:07", end: "17:00" },
        ...WEEK.slice(2),
      ])
    ).toBe(false);
    expect(
      isValidWorkWeekHours([
        ...WEEK.slice(0, 1),
        { start: "17:00", end: "09:00" },
        ...WEEK.slice(2),
      ])
    ).toBe(false);
    expect(parseStoredWorkWeekHours("not json")).toBeNull();
  });
});
