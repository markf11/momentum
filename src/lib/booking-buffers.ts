import { newDate } from "@/lib/date-utils";

const MINUTE = 60_000;

export interface BookingBufferRangeInput {
  start: Date;
  end: Date;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
}

/** Expands a booking's visible time into the full interval it must keep free. */
export function bufferedBookingRange({
  start,
  end,
  bufferBeforeMinutes,
  bufferAfterMinutes,
}: BookingBufferRangeInput): { start: Date; end: Date } {
  return {
    start: newDate(start.getTime() - bufferBeforeMinutes * MINUTE),
    end: newDate(end.getTime() + bufferAfterMinutes * MINUTE),
  };
}

/** Returns whether two buffered booking intervals overlap using half-open ranges. */
export function bufferedBookingRangesOverlap(
  first: BookingBufferRangeInput,
  second: BookingBufferRangeInput
): boolean {
  const firstRange = bufferedBookingRange(first);
  const secondRange = bufferedBookingRange(second);
  return (
    firstRange.start.getTime() < secondRange.end.getTime() &&
    firstRange.end.getTime() > secondRange.start.getTime()
  );
}
