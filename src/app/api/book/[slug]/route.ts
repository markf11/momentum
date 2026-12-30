import { NextRequest, NextResponse } from "next/server";

import { availabilityForBookingLink } from "@/lib/booking-availability";
import { bufferedBookingRangesOverlap } from "@/lib/booking-buffers";
import {
  generateBookingManageToken,
  normalizeGuestNote,
  validBookingEmail,
  validGuestName,
} from "@/lib/booking-links";
import { hostBookingNotificationEnabled } from "@/lib/booking-notification-preferences";
import { newDate } from "@/lib/date-utils";
import {
  sendBookingConfirmationEmail,
  sendHostBookingCreatedEmail,
} from "@/lib/email/booking-confirmation";
import { ensureLocalCalendar } from "@/lib/local-calendar";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { enforcePublicBookingRateLimit } from "@/lib/rate-limit";
import { requestReplan } from "@/lib/replan-coordinator";
import { bookingCaptchaConfig, verifyBookingCaptcha } from "@/lib/turnstile";

const LOG_SOURCE = "public-booking-route";

class BookingConflictError extends Error {}

type RouteParams = { params: Promise<{ slug: string }> };

async function findActiveLink(slug: string) {
  return prisma.bookingLink.findFirst({
    where: { slug, active: true },
    include: { workSchedule: true },
  });
}

/** Returns public booking-link metadata and currently bookable slots. */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const rateLimited = await enforcePublicBookingRateLimit(
      request,
      "availability"
    );
    if (rateLimited) return rateLimited;

    const { slug } = await params;
    const link = await findActiveLink(slug);
    if (!link) {
      return NextResponse.json(
        { error: "Booking link not found" },
        { status: 404 }
      );
    }

    const slots = await availabilityForBookingLink(link);
    return NextResponse.json({
      link: {
        title: link.title,
        durationMinutes: link.durationMinutes,
        horizonDays: link.horizonDays,
      },
      slots,
      captcha: bookingCaptchaConfig(),
    });
  } catch (error) {
    logger.error(
      "Failed to load public booking availability",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to load booking availability" },
      { status: 500 }
    );
  }
}

/** Books one currently available public slot into the host's local calendar. */
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const rateLimited = await enforcePublicBookingRateLimit(request, "create");
    if (rateLimited) return rateLimited;

    const { slug } = await params;
    const body = await request.json();
    if (!(await verifyBookingCaptcha(body.captchaToken, request))) {
      return NextResponse.json(
        { error: "CAPTCHA verification failed" },
        { status: 403 }
      );
    }
    const link = await findActiveLink(slug);
    if (!link) {
      return NextResponse.json(
        { error: "Booking link not found" },
        { status: 404 }
      );
    }

    if (!validGuestName(body.guestName)) {
      return NextResponse.json(
        { error: "Guest name is required" },
        { status: 400 }
      );
    }
    if (!validBookingEmail(body.guestEmail)) {
      return NextResponse.json(
        { error: "A valid guest email is required" },
        { status: 400 }
      );
    }
    const note = normalizeGuestNote(body.note);
    if (note === undefined) {
      return NextResponse.json(
        { error: "Note must be at most 1000 characters" },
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
    const end = newDate(start.getTime() + link.durationMinutes * 60_000);
    const slots = await availabilityForBookingLink(link);
    if (!slots.some((slot) => slot.start.getTime() === start.getTime())) {
      return NextResponse.json(
        { error: "This slot is no longer available" },
        { status: 409 }
      );
    }

    const [feed, userSettings, host, notificationSettings] = await Promise.all([
      ensureLocalCalendar(link.userId),
      prisma.userSettings.findUnique({
        where: { userId: link.userId },
        select: { timeZone: true },
      }),
      prisma.user.findUnique({
        where: { id: link.userId },
        select: { email: true },
      }),
      prisma.notificationSettings.findUnique({
        where: { userId: link.userId },
        select: {
          emailNotifications: true,
          eventInvites: true,
          eventUpdates: true,
          eventCancellations: true,
        },
      }),
    ]);
    const manageToken = generateBookingManageToken();
    const managePath = `/booking/${manageToken}`;
    const baseUrl = (
      process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin
    ).replace(/\/$/, "");
    const manageUrl = `${baseUrl}${managePath}`;
    const guestName = body.guestName.trim();
    const guestEmail = body.guestEmail.trim();
    const descriptionLines = [
      `Booked through Momentum booking link: ${link.title}`,
      `Guest: ${guestName} <${guestEmail}>`,
    ];
    if (note) descriptionLines.push("", note);

    try {
      const booking = await prisma.$transaction(async (tx) => {
        // Serialize public bookings per host so overlapping slots cannot be
        // committed concurrently on one link or across different links.
        await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${link.userId} FOR UPDATE`;
        const activeBookings = await tx.booking.findMany({
          where: {
            link: { userId: link.userId },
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
            {
              start,
              end,
              bufferBeforeMinutes: link.bufferBeforeMinutes,
              bufferAfterMinutes: link.bufferAfterMinutes,
            },
            {
              start: existing.start,
              end: existing.end,
              bufferBeforeMinutes: existing.event?.travelBeforeMinutes ?? 0,
              bufferAfterMinutes: existing.event?.travelAfterMinutes ?? 0,
            }
          )
        );
        if (overlappingBooking) throw new BookingConflictError();

        const event = await tx.calendarEvent.create({
          data: {
            feedId: feed.id,
            title: `${link.title} with ${guestName}`,
            description: descriptionLines.join("\n"),
            start,
            end,
            transparency: "opaque",
            travelBeforeMinutes: link.bufferBeforeMinutes,
            travelAfterMinutes: link.bufferAfterMinutes,
            attendees: [
              { name: guestName, email: guestEmail, status: "accepted" },
            ],
          },
        });
        return tx.booking.create({
          data: {
            linkId: link.id,
            guestName,
            guestEmail,
            note,
            start,
            end,
            eventId: event.id,
            manageToken,
          },
        });
      });
      requestReplan(link.userId);
      const timeZone = userSettings?.timeZone || "UTC";
      const [emailSent] = await Promise.all([
        sendBookingConfirmationEmail({
          guestName,
          guestEmail,
          title: link.title,
          start,
          timeZone,
          manageUrl,
        }),
        host?.email &&
        hostBookingNotificationEnabled(notificationSettings, "created")
          ? sendHostBookingCreatedEmail({
              hostEmail: host.email,
              guestName,
              guestEmail,
              title: link.title,
              start,
              timeZone,
              note,
            })
          : Promise.resolve(false),
      ]);
      return NextResponse.json(
        {
          booking: {
            id: booking.id,
            start: booking.start,
            end: booking.end,
            title: link.title,
            managePath,
            emailSent,
          },
        },
        { status: 201 }
      );
    } catch (error) {
      if (
        error instanceof BookingConflictError ||
        (typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "P2002")
      ) {
        return NextResponse.json(
          { error: "This slot is no longer available" },
          { status: 409 }
        );
      }
      throw error;
    }
  } catch (error) {
    logger.error(
      "Failed to create public booking",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to create booking" },
      { status: 500 }
    );
  }
}
