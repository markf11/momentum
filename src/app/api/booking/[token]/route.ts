import { NextRequest, NextResponse } from "next/server";

import type { Prisma } from "@prisma/client";

import { availabilityForBookingLink } from "@/lib/booking-availability";
import { newDate } from "@/lib/date-utils";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { requestReplan } from "@/lib/replan-coordinator";

const LOG_SOURCE = "booking-manage-route";

type RouteParams = { params: Promise<{ token: string }> };

type BookingWithLink = Prisma.BookingGetPayload<{
  include: { link: { include: { workSchedule: true } } };
}>;

class BookingInactiveError extends Error {}

/** Finds one guest-manageable booking by its secret capability token. */
async function findBooking(token: string): Promise<BookingWithLink | null> {
  return prisma.booking.findUnique({
    where: { manageToken: token },
    include: { link: { include: { workSchedule: true } } },
  });
}

function bookingDurationMinutes(booking: BookingWithLink): number {
  return Math.max(
    1,
    Math.round((booking.end.getTime() - booking.start.getTime()) / 60_000)
  );
}

function serializeBooking(booking: BookingWithLink) {
  return {
    id: booking.id,
    title: booking.link.title,
    guestName: booking.guestName,
    start: booking.start,
    end: booking.end,
    active: Boolean(booking.eventId),
  };
}

/** Returns booking details plus slots that can be used for rescheduling. */
export async function GET(_request: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;
    const booking = await findBooking(token);
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    const slots = booking.eventId
      ? await availabilityForBookingLink(booking.link, newDate(), {
          excludeBookingId: booking.id,
          durationMinutes: bookingDurationMinutes(booking),
        })
      : [];
    return NextResponse.json({ booking: serializeBooking(booking), slots });
  } catch (error) {
    logger.error(
      "Failed to load booking management details",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to load booking" },
      { status: 500 }
    );
  }
}

/** Reschedules an active booking to another currently available slot. */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;
    const booking = await findBooking(token);
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (!booking.eventId) {
      return NextResponse.json(
        { error: "This booking has been cancelled" },
        { status: 409 }
      );
    }

    let body: { start?: unknown };
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid start time" },
        { status: 400 }
      );
    }
    if (typeof body.start !== "string") {
      return NextResponse.json(
        { error: "Invalid start time" },
        { status: 400 }
      );
    }
    const start = newDate(body.start);
    if (Number.isNaN(start.getTime())) {
      return NextResponse.json(
        { error: "Invalid start time" },
        { status: 400 }
      );
    }

    const durationMinutes = bookingDurationMinutes(booking);
    const end = newDate(start.getTime() + durationMinutes * 60_000);
    const slots = await availabilityForBookingLink(booking.link, newDate(), {
      excludeBookingId: booking.id,
      durationMinutes,
    });
    if (!slots.some((slot) => slot.start.getTime() === start.getTime())) {
      return NextResponse.json(
        { error: "This slot is no longer available" },
        { status: 409 }
      );
    }

    try {
      const updated = await prisma.$transaction(async (tx) => {
        // Serialize with new public bookings and other management operations
        // for this host before rechecking that this booking is still active.
        await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${booking.link.userId} FOR UPDATE`;
        const current = await tx.booking.findUnique({
          where: { id: booking.id },
          select: { eventId: true },
        });
        if (!current?.eventId) throw new BookingInactiveError();

        const overlappingBooking = await tx.booking.findFirst({
          where: {
            id: { not: booking.id },
            link: { userId: booking.link.userId },
            eventId: { not: null },
            start: { lt: end },
            end: { gt: start },
          },
          select: { id: true },
        });
        if (overlappingBooking) {
          return null;
        }

        await tx.calendarEvent.update({
          where: { id: current.eventId },
          data: { start, end },
        });
        return tx.booking.update({
          where: { id: booking.id },
          data: { start, end },
        });
      });

      if (!updated) {
        return NextResponse.json(
          { error: "This slot is no longer available" },
          { status: 409 }
        );
      }
      requestReplan(booking.link.userId);
      return NextResponse.json({
        booking: {
          id: booking.id,
          title: booking.link.title,
          guestName: booking.guestName,
          start: updated.start,
          end: updated.end,
          active: true,
        },
      });
    } catch (error) {
      if (error instanceof BookingInactiveError) {
        return NextResponse.json(
          { error: "This booking has been cancelled" },
          { status: 409 }
        );
      }
      throw error;
    }
  } catch (error) {
    logger.error(
      "Failed to reschedule booking",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to reschedule booking" },
      { status: 500 }
    );
  }
}

/** Cancels an active booking by deleting its local calendar event. */
export async function DELETE(_request: NextRequest, { params }: RouteParams) {
  try {
    const { token } = await params;
    const booking = await findBooking(token);
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (!booking.eventId) {
      return NextResponse.json({ cancelled: true, alreadyCancelled: true });
    }

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${booking.link.userId} FOR UPDATE`;
      const current = await tx.booking.findUnique({
        where: { id: booking.id },
        select: { eventId: true },
      });
      if (!current?.eventId) return;

      await tx.calendarEvent.deleteMany({ where: { id: current.eventId } });
      await tx.booking.update({
        where: { id: booking.id },
        data: { eventId: null },
      });
    });
    requestReplan(booking.link.userId);
    return NextResponse.json({ cancelled: true });
  } catch (error) {
    logger.error(
      "Failed to cancel booking",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to cancel booking" },
      { status: 500 }
    );
  }
}
