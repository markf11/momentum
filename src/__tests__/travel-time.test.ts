import { isValidTravelMinutes } from "@/lib/travel-time";

describe("isValidTravelMinutes", () => {
  it("accepts whole minute values from zero through 24 hours", () => {
    expect(isValidTravelMinutes(0)).toBe(true);
    expect(isValidTravelMinutes(30)).toBe(true);
    expect(isValidTravelMinutes(1440)).toBe(true);
  });

  it("rejects negative, fractional, excessive, and non-numeric values", () => {
    expect(isValidTravelMinutes(-1)).toBe(false);
    expect(isValidTravelMinutes(1.5)).toBe(false);
    expect(isValidTravelMinutes(1441)).toBe(false);
    expect(isValidTravelMinutes("30")).toBe(false);
    expect(isValidTravelMinutes(null)).toBe(false);
  });
});
