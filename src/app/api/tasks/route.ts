import { NextRequest, NextResponse } from "next/server";

import { RRule } from "rrule";

import { authenticateRequest } from "@/lib/auth/api-auth";
import { newDate } from "@/lib/date-utils";
import { flexibleCadenceError } from "@/lib/flexible-recurrence";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { requestReplan } from "@/lib/replan-coordinator";
import { schedulePushTaskBlock } from "@/lib/task-block-push";
import { InvalidTaskDateError, resolveTaskDateFields } from "@/lib/task-dates";
import {
  parseDependsOnIds,
  taskDependencyInclude,
  validateTaskDependencies,
} from "@/lib/task-dependencies";
import {
  ChangeType,
  TaskChangeTracker,
} from "@/lib/task-sync/task-change-tracker";
import { userOwnsWorkSchedule } from "@/lib/task-work-schedule";
import { getUserTimeZone } from "@/lib/user-timezone";
import { normalizeRecurrenceRule } from "@/lib/utils/normalize-recurrence-rules";

import { EnergyLevel, TaskStatus, TimePreference } from "@/types/task";

const LOG_SOURCE = "tasks-route";

export async function GET(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;

    const { searchParams } = new URL(request.url);
    const status = searchParams.getAll("status") as TaskStatus[];
    const tagIds = searchParams.getAll("tagIds");
    const energyLevel = searchParams.getAll("energyLevel") as EnergyLevel[];
    const timePreference = searchParams.getAll(
      "timePreference"
    ) as TimePreference[];
    const search = searchParams.get("search");
    const startDate = searchParams.get("startDate");
    const endDate = searchParams.get("endDate");
    const taskStartDate = searchParams.get("taskStartDate");
    const hideUpcomingTasks = searchParams.get("hideUpcomingTasks") === "true";

    const now = newDate();
    const tasks = await prisma.task.findMany({
      where: {
        // Filter by the current user's ID
        userId,
        ...(status.length > 0 && { status: { in: status } }),
        ...(energyLevel.length > 0 && { energyLevel: { in: energyLevel } }),
        ...(timePreference.length > 0 && {
          preferredTime: { in: timePreference },
        }),
        ...(tagIds.length > 0 && { tags: { some: { id: { in: tagIds } } } }),
        ...(search && {
          OR: [
            { title: { contains: search } },
            { description: { contains: search } },
          ],
        }),
        ...(startDate &&
          endDate && {
            dueDate: {
              gte: newDate(startDate),
              lte: newDate(endDate),
            },
          }),
        ...(taskStartDate && {
          startDate: {
            gte: newDate(taskStartDate),
          },
        }),
        ...(hideUpcomingTasks && {
          OR: [{ startDate: null }, { startDate: { lte: now } }],
        }),
      },
      include: {
        tags: true,
        project: true,
        workSchedule: true,
        ...taskDependencyInclude,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return NextResponse.json(tasks);
  } catch (error) {
    logger.error(
      "Error fetching tasks:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authenticateRequest(request, LOG_SOURCE);
    if ("response" in auth) {
      return auth.response;
    }

    const userId = auth.userId;

    const json = await request.json();
    const {
      tagIds,
      recurrenceRule,
      recurrenceMode,
      recurrenceCadenceCount,
      recurrenceCadenceUnit,
      dependsOnIds,
      ...rawTaskData
    } = json;
    // Nested relation writes are never accepted here; workScheduleId and
    // dependsOnIds are validated as user-owned scalar references below.
    delete rawTaskData.workSchedule;
    delete rawTaskData.dependencies;
    delete rawTaskData.dependents;

    // Date-only due dates mean end of that day in the user's timezone.
    let taskData: typeof rawTaskData;
    try {
      taskData = resolveTaskDateFields(
        rawTaskData,
        await getUserTimeZone(userId)
      );
    } catch (error) {
      if (error instanceof InvalidTaskDateError) {
        return new NextResponse(error.message, { status: 400 });
      }
      throw error;
    }

    // Normalize and validate recurrence rule if provided
    const standardizedRecurrenceRule = recurrenceRule
      ? normalizeRecurrenceRule(recurrenceRule)
      : undefined;

    if (standardizedRecurrenceRule) {
      try {
        // Attempt to parse the standardized RRule string to validate it
        RRule.fromString(standardizedRecurrenceRule);
      } catch (error) {
        logger.error(
          "Error parsing recurrence rule:",
          {
            error: error instanceof Error ? error.message : String(error),
          },
          LOG_SOURCE
        );
        return new NextResponse("Invalid recurrence rule", { status: 400 });
      }
    }

    if (
      recurrenceMode !== undefined &&
      recurrenceMode !== null &&
      recurrenceMode !== "fixed" &&
      recurrenceMode !== "flexible"
    ) {
      return new NextResponse("Invalid recurrence mode", { status: 400 });
    }
    const isFlexibleRecurrence = recurrenceMode === "flexible";
    if (recurrenceMode === "fixed" && !standardizedRecurrenceRule) {
      return new NextResponse("Fixed recurrence requires a recurrence rule", {
        status: 400,
      });
    }
    if (isFlexibleRecurrence) {
      const cadenceError = flexibleCadenceError(
        recurrenceCadenceCount,
        recurrenceCadenceUnit
      );
      if (cadenceError) {
        return new NextResponse(cadenceError, { status: 400 });
      }
      if (recurrenceRule) {
        return new NextResponse(
          "Flexible recurrence cannot also use a fixed recurrence rule",
          { status: 400 }
        );
      }
    }
    const hasRecurrence =
      isFlexibleRecurrence || Boolean(standardizedRecurrenceRule);

    if (
      "workScheduleId" in taskData &&
      taskData.workScheduleId !== null &&
      taskData.workScheduleId !== undefined &&
      typeof taskData.workScheduleId !== "string"
    ) {
      return new NextResponse("Invalid work schedule", { status: 400 });
    }
    if (
      typeof taskData.workScheduleId === "string" &&
      taskData.workScheduleId
    ) {
      const ownsSchedule = await userOwnsWorkSchedule(
        userId,
        taskData.workScheduleId
      );
      if (!ownsSchedule) {
        return new NextResponse("Work schedule not found", { status: 400 });
      }
    } else if ("workScheduleId" in taskData) {
      taskData.workScheduleId = null;
    }

    const parsedDependsOnIds =
      dependsOnIds === undefined ? [] : parseDependsOnIds(dependsOnIds);
    if (parsedDependsOnIds === null) {
      return new NextResponse("Invalid task dependencies", { status: 400 });
    }
    const dependencyError = await validateTaskDependencies({
      userId,
      dependsOnIds: parsedDependsOnIds,
      dependentWillBeRecurring: hasRecurrence,
    });
    if (dependencyError) {
      return new NextResponse(dependencyError, { status: 400 });
    }

    // Find the project's task mapping if it exists
    let mappingId = null;
    if (taskData.projectId) {
      const mapping = await prisma.taskListMapping.findFirst({
        where: {
          projectId: taskData.projectId,
        },
      });
      if (mapping) {
        mappingId = mapping.id;
      }
    }

    const task = await prisma.$transaction(async (tx) => {
      const created = await tx.task.create({
        data: {
          ...taskData,
          remainingMinutes:
            taskData.remainingMinutes ?? taskData.duration ?? null,
          // Associate the task with the current user
          userId,
          isRecurring: hasRecurrence,
          recurrenceRule: isFlexibleRecurrence
            ? null
            : standardizedRecurrenceRule,
          recurrenceMode: isFlexibleRecurrence
            ? "flexible"
            : standardizedRecurrenceRule
              ? "fixed"
              : null,
          recurrenceCadenceCount: isFlexibleRecurrence
            ? recurrenceCadenceCount
            : null,
          recurrenceCadenceUnit: isFlexibleRecurrence
            ? recurrenceCadenceUnit
            : null,
          ...(tagIds && {
            tags: {
              connect: tagIds.map((id: string) => ({ id })),
            },
          }),
        },
      });
      if (parsedDependsOnIds.length) {
        await tx.taskDependency.createMany({
          data: parsedDependsOnIds.map((dependsOnId) => ({
            taskId: created.id,
            dependsOnId,
          })),
        });
      }
      return tx.task.findUniqueOrThrow({
        where: { id: created.id },
        include: {
          tags: true,
          project: true,
          workSchedule: true,
          ...taskDependencyInclude,
        },
      });
    });

    // Track the creation for sync purposes if the task is in a mapped project
    if (mappingId) {
      const changeTracker = new TaskChangeTracker();
      await changeTracker.trackChange(
        task.id,
        "CREATE" as ChangeType,
        userId,
        { task },
        undefined, // providerId will be determined later during sync
        mappingId
      );

      logger.info(
        `Tracked CREATE change for task ${task.id} in mapping ${mappingId}`,
        {
          taskId: task.id,
          mappingId,
        },
        LOG_SOURCE
      );
    }

    // Schedule calendar block push if task has scheduled times
    if (task.scheduledStart && task.scheduledEnd) {
      schedulePushTaskBlock(userId, task.id);
    }

    requestReplan(userId);
    return NextResponse.json(task);
  } catch (error) {
    logger.error(
      "Error creating task:",
      {
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return new NextResponse("Internal Server Error", { status: 500 });
  }
}
