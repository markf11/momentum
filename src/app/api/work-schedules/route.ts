import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { serializeWorkWeekHours } from "@/lib/work-schedules";

const LOG_SOURCE = "WorkSchedulesAPI";

function validName(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** Lists the signed-in user's named weekly availability schedules. */
export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) return auth.response;

    const schedules = await prisma.workSchedule.findMany({
      where: { userId: auth.userId },
      orderBy: { name: "asc" },
    });
    return NextResponse.json(schedules);
  } catch (error) {
    logger.error(
      "Failed to fetch work schedules",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to fetch work schedules" },
      { status: 500 }
    );
  }
}

/** Creates a named weekly availability schedule for the signed-in user. */
export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) return auth.response;

    const body = await request.json();
    if (!validName(body.name)) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    const workHours = serializeWorkWeekHours(body.workHours);
    if (!workHours) {
      return NextResponse.json(
        { error: "Work hours must be seven valid HH:mm day entries" },
        { status: 400 }
      );
    }

    const existing = await prisma.workSchedule.findFirst({
      where: { userId: auth.userId, name: body.name.trim() },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: "A schedule with this name already exists" },
        { status: 409 }
      );
    }

    const schedule = await prisma.workSchedule.create({
      data: {
        userId: auth.userId,
        name: body.name.trim(),
        workHours,
      },
    });
    return NextResponse.json(schedule, { status: 201 });
  } catch (error) {
    logger.error(
      "Failed to create work schedule",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to create work schedule" },
      { status: 500 }
    );
  }
}
