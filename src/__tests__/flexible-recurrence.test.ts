import {
  cadencePeriodFor,
  flexibleCadenceError,
} from "@/lib/flexible-recurrence";

describe("flexible recurrence cadences", () => {
  it("uses Monday-start local weeks across DST", () => {
    const period = cadencePeriodFor(
      new Date("2027-03-11T15:00:00.000Z"),
      "week",
      "America/New_York"
    );

    expect(period.start.toISOString()).toBe("2027-03-08T05:00:00.000Z");
    expect(period.end.toISOString()).toBe("2027-03-15T04:00:00.000Z");
  });

  it("uses local calendar months", () => {
    const period = cadencePeriodFor(
      new Date("2027-03-11T15:00:00.000Z"),
      "month",
      "America/New_York"
    );

    expect(period.start.toISOString()).toBe("2027-03-01T05:00:00.000Z");
    expect(period.end.toISOString()).toBe("2027-04-01T04:00:00.000Z");
  });

  it("validates one-instance-per-day cadence limits", () => {
    expect(flexibleCadenceError(7, "week")).toBeNull();
    expect(flexibleCadenceError(8, "week")).toContain("1 to 7");
    expect(flexibleCadenceError(31, "month")).toBeNull();
    expect(flexibleCadenceError(32, "month")).toContain("1 to 31");
    expect(flexibleCadenceError(1.5, "week")).toContain("whole number");
    expect(flexibleCadenceError(1, "day")).toContain("week or month");
  });
});
