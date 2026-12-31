import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import {
  validBookingBufferMinutes,
  validBookingDuration,
  validBookingHorizonDays,
  validBookingTitle,
} from "@/lib/booking-links";
import { sendBookingCancellationEmail } from "@/lib/email/booking-confirmation";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { requestReplan } from "@/lib/replan-coordinator";
import { userOwnsWorkSchedule } from "@/lib/task-work-schedule";

const LOG_SOURCE = "booking-link-route";

type RouteParams = { params: Promise<{ id: string }> };

/** Updates a user-owned booking link. Existing bookings are left unchanged. */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) return auth.response;

    const { id } = await params;
    const existing = await prisma.bookingLink.findFirst({
      where: { id, userId: auth.userId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Booking link not found" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const data: {
      title?: string;
      durationMinutes?: number;
      horizonDays?: number;
      bufferBeforeMinutes?: number;
      bufferAfterMinutes?: number;
      workScheduleId?: string | null;
      active?: boolean;
    } = {};
    if ("title" in body) {
      if (!validBookingTitle(body.title)) {
        return NextResponse.json(
          { error: "A title of up to 120 characters is required" },
          { status: 400 }
        );
      }
      data.title = body.title.trim();
    }
    if ("durationMinutes" in body) {
      if (!validBookingDuration(body.durationMinutes)) {
        return NextResponse.json(
          { error: "Duration must be a whole number from 15 to 480 minutes" },
          { status: 400 }
        );
      }
      data.durationMinutes = body.durationMinutes;
    }
    if ("horizonDays" in body) {
      if (!validBookingHorizonDays(body.horizonDays)) {
        return NextResponse.json(
          { error: "Horizon must be a whole number from 1 to 31 days" },
          { status: 400 }
        );
      }
      data.horizonDays = body.horizonDays;
    }
    for (const field of [
      "bufferBeforeMinutes",
      "bufferAfterMinutes",
    ] as const) {
      if (field in body) {
        if (!validBookingBufferMinutes(body[field])) {
          return NextResponse.json(
            { error: "Buffers must be whole numbers from 0 to 240 minutes" },
            { status: 400 }
          );
        }
        data[field] = body[field];
      }
    }
    if ("workScheduleId" in body) {
      if (
        body.workScheduleId !== null &&
        typeof body.workScheduleId !== "string"
      ) {
        return NextResponse.json(
          { error: "Invalid work schedule" },
          { status: 400 }
        );
      }
      if (
        typeof body.workScheduleId === "string" &&
        !(await userOwnsWorkSchedule(auth.userId, body.workScheduleId))
      ) {
        return NextResponse.json(
          { error: "Work schedule not found" },
          { status: 400 }
        );
      }
      data.workScheduleId = body.workScheduleId;
    }
    if ("active" in body) {
      if (typeof body.active !== "boolean") {
        return NextResponse.json(
          { error: "Invalid active value" },
          { status: 400 }
        );
      }
      data.active = body.active;
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { error: "No updates supplied" },
        { status: 400 }
      );
    }

    const link = await prisma.bookingLink.update({
      where: { id },
      data,
      include: { workSchedule: true },
    });
    return NextResponse.json(link);
  } catch (error) {
    logger.error(
      "Failed to update booking link",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to update booking link" },
      { status: 500 }
    );
  }
}

/**
 * Deletes a booking link and cancels its active bookings by removing their
 * local calendar events. Guests are notified on a best-effort basis after the
 * deletion commits.
 */
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) return auth.response;

    const { id } = await params;
    const deleted = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${auth.userId} FOR UPDATE`;
      const link = await tx.bookingLink.findFirst({
        where: { id, userId: auth.userId },
        select: {
          id: true,
          title: true,
          bookings: {
            where: { eventId: { not: null } },
            select: {
              id: true,
              eventId: true,
              guestName: true,
              guestEmail: true,
              start: true,
            },
          },
        },
      });
      if (!link) return null;

      const eventIds = link.bookings.flatMap((booking) =>
        booking.eventId ? [booking.eventId] : []
      );
      if (eventIds.length > 0) {
        await tx.calendarEvent.deleteMany({
          where: { id: { in: eventIds } },
        });
      }
      await tx.bookingLink.delete({ where: { id } });
      return link;
    });

    if (!deleted) {
      return NextResponse.json(
        { error: "Booking link not found" },
        { status: 404 }
      );
    }

    requestReplan(auth.userId);
    const userSettings = await prisma.userSettings.findUnique({
      where: { userId: auth.userId },
      select: { timeZone: true },
    });
    const timeZone = userSettings?.timeZone || "UTC";
    await Promise.all(
      deleted.bookings.map((booking) =>
        sendBookingCancellationEmail({
          guestName: booking.guestName,
          guestEmail: booking.guestEmail,
          title: deleted.title,
          start: booking.start,
          timeZone,
        })
      )
    );
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    logger.error(
      "Failed to delete booking link",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to delete booking link" },
      { status: 500 }
    );
  }
}
