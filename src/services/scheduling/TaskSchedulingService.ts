import { Prisma } from "@prisma/client";

import { parseWorkHours } from "@/lib/autoSchedule";
import type { FlexibleCadenceUnit } from "@/lib/flexible-recurrence";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { remainingOf } from "@/lib/remaining-time";
import {
  ScheduleStatus,
  SchedulerBlock,
  SchedulerPriority,
  SchedulerTask,
  TaskScheduleResult,
  WorkWeek,
  scheduleTasks,
} from "@/lib/scheduler";
import { minutesBeforeDeadline } from "@/lib/scheduler/fit";
import { repushDirtyBlocks } from "@/lib/task-block-push";
import { taskDependencyInclude } from "@/lib/task-dependencies";
import { parseAutoScheduleWorkWeek } from "@/lib/work-week";

import { ProjectStatus } from "@/types/project";
import {
  EnergyLevel,
  Priority,
  TaskStatus,
  TaskWithRelations,
  TimePreference,
} from "@/types/task";

import {
  mergeEventsById,
  toBusyEvents,
  withoutPushedEventEchoes,
} from "./busy-events";
import { filterEventsBySelectedCalendars } from "./calendar-selection";

const LOG_SOURCE = "TaskSchedulingService";
const STATUS_SEVERITY: Record<ScheduleStatus, number> = {
  unscheduled: 0,
  on_time: 1,
  locked: 2,
  at_risk: 3,
  past_due: 4,
  cant_fit: 5,
};

const schedulerTaskInclude = {
  tags: true,
  project: true,
  workSchedule: true,
  recurrenceCompletions: true,
  ...taskDependencyInclude,
} satisfies Prisma.TaskInclude;

type DbTask = Prisma.TaskGetPayload<{
  include: typeof schedulerTaskInclude;
}>;
type DbSettings = Prisma.AutoScheduleSettingsGetPayload<object>;

function convertDbTask(task: DbTask): TaskWithRelations {
  return {
    ...task,
    status: task.status as TaskStatus,
    priority: task.priority as Priority | null,
    scheduleStatus: task.scheduleStatus as TaskWithRelations["scheduleStatus"],
    energyLevel: task.energyLevel as EnergyLevel | null,
    preferredTime: task.preferredTime as TimePreference | null,
    recurrenceMode: task.recurrenceMode as "fixed" | "flexible" | null,
    recurrenceCadenceUnit: task.recurrenceCadenceUnit as
      | "week"
      | "month"
      | null,
    dependencies: task.dependencies.map((dependency) => ({
      ...dependency,
      dependsOn: dependency.dependsOn
        ? {
            ...dependency.dependsOn,
            status: dependency.dependsOn.status as TaskStatus,
          }
        : null,
    })),
    tags: task.tags.map((tag) => ({
      id: tag.id,
      name: tag.name,
      color: tag.color || undefined,
    })),
    project: task.project
      ? { ...task.project, status: task.project.status as ProjectStatus }
      : null,
  };
}

function parseWorkWeek(settings: DbSettings): WorkWeek {
  return parseAutoScheduleWorkWeek(settings);
}

function schedulerPriority(value: string | null): SchedulerPriority {
  return value === "asap" ||
    value === "high" ||
    value === "medium" ||
    value === "low"
    ? value
    : "none";
}

function aggregateStatus(results: TaskScheduleResult[]): ScheduleStatus {
  return results.reduce<ScheduleStatus>(
    (status, result) =>
      STATUS_SEVERITY[result.status] > STATUS_SEVERITY[status]
        ? result.status
        : status,
    "unscheduled"
  );
}

function scheduledBlockKey(block: {
  taskId: string;
  instanceStart?: Date | null;
  chunkIndex: number;
}): string {
  return [
    block.taskId,
    block.instanceStart?.toISOString() ?? "single",
    block.chunkIndex,
  ].join(":");
}

/** Load once, plan once, and persist the complete plan in one transaction. */
export async function scheduleAllTasksForUser(
  userId: string
): Promise<TaskWithRelations[]> {
  try {
    const now = new Date();
    const settings = await prisma.autoScheduleSettings.upsert({
      where: { userId },
      update: {},
      create: {
        userId,
        workDays: JSON.stringify([1, 2, 3, 4, 5]),
        workHourStart: 9,
        workHourEnd: 17,
      },
    });

    const [
      userSettings,
      tasks,
      existingBlocks,
      candidateEvents,
      bookedEventRows,
      feeds,
    ] = await Promise.all([
      prisma.userSettings.findUnique({ where: { userId } }),
      prisma.task.findMany({
        where: { userId, status: { not: TaskStatus.COMPLETED } },
        include: schedulerTaskInclude,
      }),
      prisma.scheduledBlock.findMany({ where: { userId } }),
      prisma.calendarEvent.findMany({
        where: { feed: { userId, enabled: true } },
      }),
      prisma.booking.findMany({
        where: { link: { userId }, eventId: { not: null } },
        select: { event: true },
      }),
      prisma.calendarFeed.findMany({
        where: { userId },
        select: { id: true },
      }),
    ]);
    // Pushed task blocks are projections of the plan, not independent busy time.
    const pushedBlockEventIds = new Set(
      [
        ...tasks.map((task) => task.blockEventId),
        ...existingBlocks.map((block) => block.externalEventId),
      ].filter((eventId): eventId is string => Boolean(eventId))
    );
    // Guest bookings are real commitments: they block scheduling even when
    // their local feed is disabled or omitted from "calendars to consider".
    const bookingEvents = bookedEventRows.flatMap((row) =>
      row.event ? [row.event] : []
    );
    const bookingEventIds = new Set(bookingEvents.map((event) => event.id));
    const eventsWithBookings = mergeEventsById(candidateEvents, bookingEvents);
    const independentEvents = withoutPushedEventEchoes(
      eventsWithBookings,
      pushedBlockEventIds
    );
    // "Calendars to consider": filtered here, before the engine sees them.
    const selectedEvents = filterEventsBySelectedCalendars(
      independentEvents,
      settings.selectedCalendars,
      feeds.map((feed) => feed.id)
    );
    const guaranteedBookingEvents = independentEvents.filter((event) =>
      bookingEventIds.has(event.id)
    );
    const busyEvents = mergeEventsById(selectedEvents, guaranteedBookingEvents);

    const blocksByTask = new Map<string, typeof existingBlocks>();
    for (const block of existingBlocks) {
      const blocks = blocksByTask.get(block.taskId) ?? [];
      blocks.push(block);
      blocksByTask.set(block.taskId, blocks);
    }

    const engineTasks: SchedulerTask[] = tasks.map((task) => ({
      id: task.id,
      title: task.title,
      durationMinutes: task.duration,
      remainingMinutes: task.duration === null ? null : remainingOf(task),
      priority: schedulerPriority(task.priority),
      dueDate: task.dueDate,
      hardDeadline: task.hardDeadline,
      startDate: task.startDate,
      minChunkMinutes: task.minChunkMinutes,
      autoSchedule: task.isAutoScheduled,
      locked: task.scheduleLocked,
      scheduledStart: task.scheduledStart,
      scheduledEnd: task.scheduledEnd,
      recurrenceRule: task.isRecurring ? task.recurrenceRule : null,
      recurrenceMode:
        task.recurrenceMode === "flexible" || task.recurrenceMode === "fixed"
          ? task.recurrenceMode
          : null,
      recurrenceCadenceCount: task.recurrenceCadenceCount,
      recurrenceCadenceUnit:
        task.recurrenceCadenceUnit === "week" ||
        task.recurrenceCadenceUnit === "month"
          ? (task.recurrenceCadenceUnit as FlexibleCadenceUnit)
          : null,
      recurrenceCompletions: task.recurrenceCompletions,
      workWeek: task.workSchedule
        ? (parseWorkHours(task.workSchedule.workHours) as WorkWeek)
        : null,
      dependsOnTaskIds: [
        ...new Set(
          task.dependencies.map((dependency) => dependency.dependsOnId)
        ),
      ],
      lockedBlocks: (blocksByTask.get(task.id) ?? []).map((block) => ({
        taskId: block.taskId,
        start: block.start,
        end: block.end,
        chunkIndex: block.chunkIndex,
        instanceStart: block.instanceStart,
        locked: block.locked,
        status: block.status as ScheduleStatus,
      })),
    }));

    const output = scheduleTasks({
      tasks: engineTasks,
      busyEvents: toBusyEvents(busyEvents),
      settings: {
        workWeek: parseWorkWeek(settings),
        defaultMinChunkMinutes: settings.defaultMinChunkMinutes,
        breakRule: settings.breakAfterMinutes
          ? {
              afterMinutes: settings.breakAfterMinutes,
              durationMinutes: settings.breakDurationMinutes,
            }
          : null,
      },
      now,
      timeZone: userSettings?.timeZone || "UTC",
      horizonDays: 31,
    });

    const resultsByTask = new Map<string, TaskScheduleResult[]>();
    const blocksByTaskResult = new Map<string, SchedulerBlock[]>();
    for (const result of output.tasks) {
      const results = resultsByTask.get(result.taskId) ?? [];
      results.push(result);
      resultsByTask.set(result.taskId, results);
    }
    for (const block of output.blocks) {
      const blocks = blocksByTaskResult.get(block.taskId) ?? [];
      blocks.push(block);
      blocksByTaskResult.set(block.taskId, blocks);
    }

    // Existing future locks are already in the database and must not be
    // deleted or inserted twice. Legacy/synthetic locks are inserted below.
    // Only tasks the engine kept locked: it rounds "now" up to the minute, so a
    // lock ending within the current minute has already expired there and
    // must not be preserved here either.
    const engineLockedTaskIds = new Set(
      output.tasks
        .filter((result) => result.status === "locked")
        .map((result) => result.taskId)
    );
    const preservedLockedTaskIds = new Set(
      tasks
        .filter(
          (task) =>
            task.scheduleLocked &&
            engineLockedTaskIds.has(task.id) &&
            (blocksByTask.get(task.id) ?? []).some(
              (block) => block.locked && block.end.getTime() > now.getTime()
            )
        )
        .map((task) => task.id)
    );
    const preservedIds = [...preservedLockedTaskIds];
    const blocksToInsert = output.blocks.filter(
      (block) => !block.locked || !preservedLockedTaskIds.has(block.taskId)
    );

    // Re-planning replaces block rows, but pushed Google events must keep their
    // identity so a moved chunk is updated rather than deleted and recreated.
    const existingBlocksByKey = new Map(
      existingBlocks.map((block) => [scheduledBlockKey(block), block])
    );
    const reusedPushKeys = new Set<string>();
    const blockRowsToInsert = blocksToInsert.map((block) => {
      const key = scheduledBlockKey(block);
      const previous = existingBlocksByKey.get(key);
      const hasPushedEvent = Boolean(previous?.externalEventId);
      if (hasPushedEvent) reusedPushKeys.add(key);
      const timingChanged =
        previous?.start.getTime() !== block.start.getTime() ||
        previous?.end.getTime() !== block.end.getTime();
      return {
        taskId: block.taskId,
        userId,
        start: block.start,
        end: block.end,
        chunkIndex: block.chunkIndex,
        instanceStart: block.instanceStart,
        locked: block.locked,
        status: block.status,
        externalEventId: previous?.externalEventId ?? null,
        externalFeedId: previous?.externalFeedId ?? null,
        pushDirty: hasPushedEvent
          ? Boolean(previous?.pushDirty || timingChanged)
          : false,
      };
    });
    const survivesReplacement = (block: (typeof existingBlocks)[number]) =>
      block.locked && preservedLockedTaskIds.has(block.taskId);
    const orphanedPushBlocks = existingBlocks.filter(
      (block) =>
        block.externalEventId &&
        !reusedPushKeys.has(scheduledBlockKey(block)) &&
        !survivesReplacement(block)
    );

    await prisma.$transaction(
      async (tx) => {
        await tx.scheduledBlock.deleteMany({
          where: {
            userId,
            ...(preservedIds.length
              ? {
                  OR: [{ locked: false }, { taskId: { notIn: preservedIds } }],
                }
              : {}),
          },
        });
        if (blocksToInsert.length) {
          await tx.scheduledBlock.createMany({
            data: blockRowsToInsert,
          });
        }

        await Promise.all(
          tasks.map((task) => {
            const results = resultsByTask.get(task.id) ?? [];
            const blocks = (blocksByTaskResult.get(task.id) ?? []).sort(
              (a, b) => a.start.getTime() - b.start.getTime()
            );
            const aggregatedStatus = results.length
              ? aggregateStatus(results)
              : null;
            const expiredLock =
              task.scheduleLocked &&
              !output.tasks.some(
                (result) =>
                  result.taskId === task.id && result.status === "locked"
              );
            return tx.task.update({
              where: { id: task.id },
              data: {
                scheduledStart: blocks[0]?.start ?? null,
                scheduledEnd: blocks[blocks.length - 1]?.end ?? null,
                scheduleStatus: aggregatedStatus,
                scheduleIssue:
                  results.find((result) => result.issue)?.issue ?? null,
                // Recurring tasks have per-occurrence deadlines; skip them.
                scheduleFitMinutes:
                  !task.isRecurring &&
                  (aggregatedStatus === "past_due" ||
                    aggregatedStatus === "at_risk")
                    ? minutesBeforeDeadline(blocks, task.dueDate)
                    : null,
                scheduleScore: null,
                scheduleLocked: expiredLock ? false : task.scheduleLocked,
                lastScheduled: now,
                blockDirty: task.blockEventId ? true : task.blockDirty,
              },
            });
          })
        );
      },
      { timeout: 15_000 }
    );

    repushDirtyBlocks(userId, orphanedPushBlocks).catch((error) => {
      logger.error(
        "Failed to push task blocks after scheduling",
        {
          error: error instanceof Error ? error.message : String(error),
          userId,
        },
        LOG_SOURCE
      );
    });

    const updatedTasks = await prisma.task.findMany({
      where: { userId },
      include: schedulerTaskInclude,
    });
    logger.info(
      "Momentum scheduling completed",
      {
        userId,
        tasks: tasks.length,
        blocks: output.blocks.length,
        issues: output.issues.length,
      },
      LOG_SOURCE
    );
    return updatedTasks.map(convertDbTask);
  } catch (error) {
    logger.error(
      "Error scheduling tasks",
      {
        error: error instanceof Error ? error.message : String(error),
        userId,
      },
      LOG_SOURCE
    );
    throw error;
  }
}
