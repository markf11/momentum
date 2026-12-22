import { NextRequest, NextResponse } from "next/server";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { requestReplan } from "@/lib/replan-coordinator";
import { serializeWorkWeekHours } from "@/lib/work-schedules";

const LOG_SOURCE = "WorkScheduleAPI";

type RouteParams = { params: Promise<{ id: string }> };

/** Updates one user-owned named schedule and re-plans affected tasks. */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) return auth.response;

    const { id } = await params;
    const existing = await prisma.workSchedule.findFirst({
      where: { id, userId: auth.userId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Schedule not found" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const data: { name?: string; workHours?: string } = {};
    if ("name" in body) {
      if (typeof body.name !== "string" || !body.name.trim()) {
        return NextResponse.json(
          { error: "Name is required" },
          { status: 400 }
        );
      }
      data.name = body.name.trim();
    }
    if ("workHours" in body) {
      const workHours = serializeWorkWeekHours(body.workHours);
      if (!workHours) {
        return NextResponse.json(
          { error: "Work hours must be seven valid HH:mm day entries" },
          { status: 400 }
        );
      }
      data.workHours = workHours;
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { error: "No updates supplied" },
        { status: 400 }
      );
    }

    if (data.name) {
      const duplicate = await prisma.workSchedule.findFirst({
        where: {
          userId: auth.userId,
          name: data.name,
          id: { not: id },
        },
        select: { id: true },
      });
      if (duplicate) {
        return NextResponse.json(
          { error: "A schedule with this name already exists" },
          { status: 409 }
        );
      }
    }

    const schedule = await prisma.workSchedule.update({
      where: { id },
      data,
    });
    requestReplan(auth.userId);
    return NextResponse.json(schedule);
  } catch (error) {
    logger.error(
      "Failed to update work schedule",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to update work schedule" },
      { status: 500 }
    );
  }
}

/** Deletes a named schedule; assigned tasks fall back to default work hours. */
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) return auth.response;

    const { id } = await params;
    const existing = await prisma.workSchedule.findFirst({
      where: { id, userId: auth.userId },
      select: { id: true },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Schedule not found" },
        { status: 404 }
      );
    }

    await prisma.workSchedule.delete({ where: { id } });
    requestReplan(auth.userId);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    logger.error(
      "Failed to delete work schedule",
      { error: error instanceof Error ? error.message : "Unknown error" },
      LOG_SOURCE
    );
    return NextResponse.json(
      { error: "Failed to delete work schedule" },
      { status: 500 }
    );
  }
}
