import { NextRequest, NextResponse } from "next/server";

import type { Prisma } from "@prisma/client";

import { availabilityForBookingLink } from "@/lib/booking-availability";
import { bufferedBookingRangesOverlap } from "@/lib/booking-buffers";
import { hostBookingNotificationEnabled } from "@/lib/booking-notification-preferences";
import { newDate } from "@/lib/date-utils";
import {
  sendBookingCancellationEmail,
  sendBookingRescheduledEmail,
  sendHostBookingCancellationEmail,
  sendHostBookingRescheduledEmail,
} from "@/lib/email/booking-confirmation";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { enforcePublicBookingRateLimit } from "@/lib/rate-limit";
import { requestReplan } from "@/lib/replan-coordinator";

const LOG_SOURCE = "booking-manage-route";

type RouteParams = { params: Promise<{ token: string }> };

type BookingWithLink = Prisma.BookingGetPayload<{
  include: { event: true; link: { include: { workSchedule: true } } };
}>;

class BookingInactiveError extends Error {}

class BookingChangedError extends Error {}

/** Finds one guest-manageable booking by its secret capability token. */
async function findBooking(token: string): Promise<BookingWithLink | null> {
  return prisma.booking.findUnique({
    where: { manageToken: token },
    include: { event: true, link: { include: { workSchedule: true } } },
  });
}

function bookingDurationMinutes(booking: BookingWithLink): number {
  return Math.max(
    1,
    Math.round((booking.end.getTime() - booking.start.getTime()) / 60_000)
  );
}

function bookingBuffers(booking: BookingWithLink) {
  return {
    bufferBeforeMinutes:
      booking.event?.travelBeforeMinutes ?? booking.link.bufferBeforeMinutes,
    bufferAfterMinutes:
      booking.event?.travelAfterMinutes ?? booking.link.bufferAfterMinutes,
  };
}

/** Builds the absolute management URL embedded in guest lifecycle emails. */
function manageUrlFor(request: NextRequest, token: string): string {
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
  ).replace(/\/$/, "");
  return `${baseUrl}/booking/${token}`;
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
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const rateLimited = await enforcePublicBookingRateLimit(
      request,
      "manageRead"
    );
    if (rateLimited) return rateLimited;

    const { token } = await params;
    const booking = await findBooking(token);
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }

    const slots = booking.eventId
      ? (
          await availabilityForBookingLink(booking.link, newDate(), {
            excludeBookingId: booking.id,
            excludeEventId: booking.eventId ?? undefined,
            durationMinutes: bookingDurationMinutes(booking),
            ...bookingBuffers(booking),
          })
        ).filter((slot) => slot.start.getTime() !== booking.start.getTime())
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
    const rateLimited = await enforcePublicBookingRateLimit(
      request,
      "manageWrite"
    );
    if (rateLimited) return rateLimited;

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

    if (start.getTime() === booking.start.getTime()) {
      return NextResponse.json(
        { error: "This booking is already at that time" },
        { status: 400 }
      );
    }
    const durationMinutes = bookingDurationMinutes(booking);
    const end = newDate(start.getTime() + durationMinutes * 60_000);
    const slots = await availabilityForBookingLink(booking.link, newDate(), {
      excludeBookingId: booking.id,
      excludeEventId: booking.eventId ?? undefined,
      durationMinutes,
      ...bookingBuffers(booking),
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
          select: { eventId: true, start: true, end: true },
        });
        if (!current?.eventId) throw new BookingInactiveError();
        if (
          current.start.getTime() !== booking.start.getTime() ||
          current.end.getTime() !== booking.end.getTime()
        ) {
          throw new BookingChangedError();
        }

        const activeBookings = await tx.booking.findMany({
          where: {
            id: { not: booking.id },
            link: { userId: booking.link.userId },
            eventId: { not: null },
          },
          select: {
            start: true,
            end: true,
            event: {
              select: {
                travelBeforeMinutes: true,
                travelAfterMinutes: true,
              },
            },
          },
        });
        const overlappingBooking = activeBookings.some((existing) =>
          bufferedBookingRangesOverlap(
            { start, end, ...bookingBuffers(booking) },
            {
              start: existing.start,
              end: existing.end,
              bufferBeforeMinutes: existing.event?.travelBeforeMinutes ?? 0,
              bufferAfterMinutes: existing.event?.travelAfterMinutes ?? 0,
            }
          )
        );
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
      const [userSettings, host, notificationSettings] = await Promise.all([
        prisma.userSettings.findUnique({
          where: { userId: booking.link.userId },
          select: { timeZone: true },
        }),
        prisma.user.findUnique({
          where: { id: booking.link.userId },
          select: { email: true },
        }),
        prisma.notificationSettings.findUnique({
          where: { userId: booking.link.userId },
          select: {
            emailNotifications: true,
            eventInvites: true,
            eventUpdates: true,
            eventCancellations: true,
          },
        }),
      ]);
      const timeZone = userSettings?.timeZone || "UTC";
      const [emailSent] = await Promise.all([
        sendBookingRescheduledEmail({
          guestName: booking.guestName,
          guestEmail: booking.guestEmail,
          title: booking.link.title,
          start: updated.start,
          timeZone,
          manageUrl: manageUrlFor(request, token),
        }),
        host?.email &&
        hostBookingNotificationEnabled(notificationSettings, "rescheduled")
          ? sendHostBookingRescheduledEmail({
              hostEmail: host.email,
              guestName: booking.guestName,
              guestEmail: booking.guestEmail,
              title: booking.link.title,
              start: updated.start,
              previousStart: booking.start,
              timeZone,
              note: booking.note,
            })
          : Promise.resolve(false),
      ]);
      return NextResponse.json({
        booking: {
          id: booking.id,
          title: booking.link.title,
          guestName: booking.guestName,
          start: updated.start,
          end: updated.end,
          active: true,
        },
        emailSent,
      });
    } catch (error) {
      if (error instanceof BookingInactiveError) {
        return NextResponse.json(
          { error: "This booking has been cancelled" },
          { status: 409 }
        );
      }
      if (error instanceof BookingChangedError) {
        return NextResponse.json(
          { error: "This booking was already rescheduled" },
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
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const rateLimited = await enforcePublicBookingRateLimit(
      request,
      "manageWrite"
    );
    if (rateLimited) return rateLimited;

    const { token } = await params;
    const booking = await findBooking(token);
    if (!booking) {
      return NextResponse.json({ error: "Booking not found" }, { status: 404 });
    }
    if (!booking.eventId) {
      return NextResponse.json({ cancelled: true, alreadyCancelled: true });
    }

    const cancelled = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${booking.link.userId} FOR UPDATE`;
      const current = await tx.booking.findUnique({
        where: { id: booking.id },
        select: { eventId: true },
      });
      if (!current?.eventId) return false;

      await tx.calendarEvent.deleteMany({ where: { id: current.eventId } });
      await tx.booking.update({
        where: { id: booking.id },
        data: { eventId: null },
      });
      return true;
    });
    if (!cancelled) {
      return NextResponse.json({ cancelled: true, alreadyCancelled: true });
    }
    requestReplan(booking.link.userId);
    const [userSettings, host, notificationSettings] = await Promise.all([
      prisma.userSettings.findUnique({
        where: { userId: booking.link.userId },
        select: { timeZone: true },
      }),
      prisma.user.findUnique({
        where: { id: booking.link.userId },
        select: { email: true },
      }),
      prisma.notificationSettings.findUnique({
        where: { userId: booking.link.userId },
        select: {
          emailNotifications: true,
          eventInvites: true,
          eventUpdates: true,
          eventCancellations: true,
        },
      }),
    ]);
    const timeZone = userSettings?.timeZone || "UTC";
    const [emailSent] = await Promise.all([
      sendBookingCancellationEmail({
        guestName: booking.guestName,
        guestEmail: booking.guestEmail,
        title: booking.link.title,
        start: booking.start,
        timeZone,
      }),
      host?.email &&
      hostBookingNotificationEnabled(notificationSettings, "cancelled")
        ? sendHostBookingCancellationEmail({
            hostEmail: host.email,
            guestName: booking.guestName,
            guestEmail: booking.guestEmail,
            title: booking.link.title,
            start: booking.start,
            timeZone,
            note: booking.note,
          })
        : Promise.resolve(false),
    ]);
    return NextResponse.json({ cancelled: true, emailSent });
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
