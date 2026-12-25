import {
  bufferedBookingRange,
  bufferedBookingRangesOverlap,
} from "@/lib/booking-buffers";
import { newDate } from "@/lib/date-utils";

describe("booking buffers", () => {
  it("expands the visible booking time by its before and after buffers", () => {
    expect(
      bufferedBookingRange({
        start: newDate("2027-03-08T14:00:00Z"),
        end: newDate("2027-03-08T14:30:00Z"),
        bufferBeforeMinutes: 15,
        bufferAfterMinutes: 10,
      })
    ).toEqual({
      start: newDate("2027-03-08T13:45:00Z"),
      end: newDate("2027-03-08T14:40:00Z"),
    });
  });

  it("treats back-to-back visible bookings as overlapping when buffers touch", () => {
    expect(
      bufferedBookingRangesOverlap(
        {
          start: newDate("2027-03-08T14:00:00Z"),
          end: newDate("2027-03-08T14:30:00Z"),
          bufferBeforeMinutes: 0,
          bufferAfterMinutes: 15,
        },
        {
          start: newDate("2027-03-08T14:30:00Z"),
          end: newDate("2027-03-08T15:00:00Z"),
          bufferBeforeMinutes: 15,
          bufferAfterMinutes: 0,
        }
      )
    ).toBe(true);
  });

  it("allows adjacent bookings when neither buffer occupies the gap", () => {
    expect(
      bufferedBookingRangesOverlap(
        {
          start: newDate("2027-03-08T14:00:00Z"),
          end: newDate("2027-03-08T14:30:00Z"),
          bufferBeforeMinutes: 0,
          bufferAfterMinutes: 0,
        },
        {
          start: newDate("2027-03-08T14:30:00Z"),
          end: newDate("2027-03-08T15:00:00Z"),
          bufferBeforeMinutes: 0,
          bufferAfterMinutes: 0,
        }
      )
    ).toBe(false);
  });
});
