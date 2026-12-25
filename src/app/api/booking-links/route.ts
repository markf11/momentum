import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import {
  generateBookingSlug,
  validBookingBufferMinutes,
  validBookingDuration,
  validBookingHorizonDays,
  validBookingTitle,
} from "@/lib/booking-links";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { userOwnsWorkSchedule } from "@/lib/task-work-schedule";

const LOG_SOURCE = "booking-links-route";

/** Lists the signed-in user's booking links. */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) return auth.response;

    const links = await prisma.bookingLink.findMany({
      where: { userId: auth.userId },
      include: { workSchedule: true },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json(links);
  } catch (error) {
    logger.error(
      "Failed to fetch booking links",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to fetch booking links" },
      { status: 500 }
    );
  }
}

/** Creates a user-owned booking link with a random public slug. */
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) return auth.response;

    const body = await request.json();
    if (!validBookingTitle(body.title)) {
      return NextResponse.json(
        { error: "A title of up to 120 characters is required" },
        { status: 400 }
      );
    }
    if (!validBookingDuration(body.durationMinutes)) {
      return NextResponse.json(
        { error: "Duration must be a whole number from 15 to 480 minutes" },
        { status: 400 }
      );
    }
    const horizonDays = body.horizonDays ?? 14;
    if (!validBookingHorizonDays(horizonDays)) {
      return NextResponse.json(
        { error: "Horizon must be a whole number from 1 to 31 days" },
        { status: 400 }
      );
    }
    const bufferBeforeMinutes = body.bufferBeforeMinutes ?? 0;
    const bufferAfterMinutes = body.bufferAfterMinutes ?? 0;
    if (
      !validBookingBufferMinutes(bufferBeforeMinutes) ||
      !validBookingBufferMinutes(bufferAfterMinutes)
    ) {
      return NextResponse.json(
        { error: "Buffers must be whole numbers from 0 to 240 minutes" },
        { status: 400 }
      );
    }
    if (
      body.workScheduleId !== undefined &&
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

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const slug = generateBookingSlug();
      const existing = await prisma.bookingLink.findUnique({
        where: { slug },
        select: { id: true },
      });
      if (existing) continue;
      const link = await prisma.bookingLink.create({
        data: {
          userId: auth.userId,
          title: body.title.trim(),
          slug,
          durationMinutes: body.durationMinutes,
          horizonDays,
          bufferBeforeMinutes,
          bufferAfterMinutes,
          workScheduleId: body.workScheduleId ?? null,
        },
        include: { workSchedule: true },
      });
      return NextResponse.json(link, { status: 201 });
    }

    return NextResponse.json(
      { error: "Could not allocate a booking link" },
      { status: 500 }
    );
  } catch (error) {
    logger.error(
      "Failed to create booking link",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to create booking link" },
      { status: 500 }
    );
  }
}
