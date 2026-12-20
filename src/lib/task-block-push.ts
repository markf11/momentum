import { GaxiosError } from "gaxios";

import {
  createGoogleEvent,
  deleteGoogleEvent,
  updateGoogleEvent,
} from "@/lib/google-calendar";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const LOG_SOURCE = "task-block-push";

type PushBlock = {
  id: string;
  taskId: string;
  start: Date;
  end: Date;
  externalEventId: string | null;
  externalFeedId: string | null;
  pushDirty: boolean;
};

export type OrphanedPushBlock = Pick<
  PushBlock,
  "externalEventId" | "externalFeedId"
>;

type PushTask = {
  id: string;
  userId: string | null;
  title: string;
  status: string;
  blockEventId: string | null;
  blockFeedId: string | null;
  blockDirty: boolean;
  scheduledBlocks: PushBlock[];
};

type PushSettings = {
  pushTasksToCalendar: boolean;
  pushTasksFeedId: string | null;
} | null;

type GoogleFeed = {
  id: string;
  type: string;
  url: string | null;
  accountId: string | null;
};

type FeedCache = Map<string, GoogleFeed | null>;

/** Detects if a Google API error means the remote event is already gone. */
function isGoogleEventNotFound(error: unknown): boolean {
  if (error instanceof GaxiosError) {
    const status = error.response?.status;
    return status === 404 || status === 410;
  }
  return false;
}

async function loadGoogleFeed(
  userId: string,
  feedId: string,
  cache?: FeedCache
): Promise<GoogleFeed | null> {
  if (cache?.has(feedId)) return cache.get(feedId) ?? null;
  const feed = await prisma.calendarFeed.findFirst({
    where: { id: feedId, userId, type: "GOOGLE" },
    select: { id: true, type: true, url: true, accountId: true },
  });
  cache?.set(feedId, feed);
  return feed;
}

async function markBlockDirty(blockId: string, dirty: boolean) {
  try {
    await prisma.scheduledBlock.update({
      where: { id: blockId },
      data: { pushDirty: dirty },
    });
  } catch (error) {
    logger.warn(
      "Could not update pushed block dirty state",
      {
        blockId,
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
  }
}

async function clearPushedBlock(
  blockId: string,
  dirty = false,
  externalEventId: string | null = null,
  externalFeedId: string | null = null
) {
  try {
    await prisma.scheduledBlock.update({
      where: { id: blockId },
      data: { externalEventId, externalFeedId, pushDirty: dirty },
    });
  } catch (error) {
    logger.warn(
      "Could not update pushed block state",
      {
        blockId,
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
  }
}

/**
 * Deletes one pushed Google event. Missing remote events are treated as already
 * deleted; other API failures are logged without throwing so reconciliation can
 * continue with the remaining chunks.
 */
async function deletePushedEvent(
  userId: string,
  externalEventId: string,
  externalFeedId: string,
  cache?: FeedCache
): Promise<boolean> {
  const feed = await loadGoogleFeed(userId, externalFeedId, cache);
  if (!feed?.accountId || !feed.url) {
    logger.warn(
      "Cannot delete pushed task block because its feed is unavailable",
      { externalEventId, externalFeedId, userId },
      LOG_SOURCE
    );
    return false;
  }

  try {
    await deleteGoogleEvent(
      feed.accountId,
      userId,
      feed.url,
      externalEventId,
      "single"
    );
    await prisma.calendarEvent.deleteMany({
      where: { externalEventId, feedId: externalFeedId },
    });
    return true;
  } catch (error) {
    if (isGoogleEventNotFound(error)) {
      await prisma.calendarEvent.deleteMany({
        where: { externalEventId, feedId: externalFeedId },
      });
      return true;
    }
    logger.error(
      "Failed to delete pushed task block",
      {
        externalEventId,
        externalFeedId,
        userId,
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    return false;
  }
}

/** Deletes pushed events for block rows that are about to disappear. */
export async function deletePushedBlockEvents(
  userId: string,
  blocks: readonly OrphanedPushBlock[]
) {
  const cache: FeedCache = new Map();
  for (const block of blocks) {
    if (block.externalEventId && block.externalFeedId) {
      try {
        await deletePushedEvent(
          userId,
          block.externalEventId,
          block.externalFeedId,
          cache
        );
      } catch (error) {
        logger.error(
          "Failed to clean up pushed task block",
          {
            externalEventId: block.externalEventId,
            externalFeedId: block.externalFeedId,
            userId,
            error: error instanceof Error ? error.message : String(error),
          },
          LOG_SOURCE
        );
      }
    }
  }
}

function blockEventPayload(
  task: PushTask,
  block: PushBlock,
  timeZone?: string
) {
  return {
    title: task.title,
    description: "Scheduled by Momentum",
    start: block.start,
    end: block.end,
    timeZone,
  };
}

async function createBlockEvent(
  userId: string,
  task: PushTask,
  block: PushBlock,
  feed: GoogleFeed,
  timeZone?: string
) {
  try {
    const event = await createGoogleEvent(
      feed.accountId!,
      userId,
      feed.url!,
      blockEventPayload(task, block, timeZone)
    );
    if (!event.id) throw new Error("Google did not return an event id");
    await clearPushedBlock(block.id, false, event.id, feed.id);
  } catch (error) {
    logger.error(
      "Failed to create pushed task block",
      {
        taskId: task.id,
        blockId: block.id,
        userId,
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    await markBlockDirty(block.id, true);
  }
}

async function updateBlockEvent(
  userId: string,
  task: PushTask,
  block: PushBlock,
  feed: GoogleFeed,
  timeZone?: string
) {
  try {
    await updateGoogleEvent(
      feed.accountId!,
      userId,
      feed.url!,
      block.externalEventId!,
      {
        ...blockEventPayload(task, block, timeZone),
        mode: "single",
      }
    );
    await markBlockDirty(block.id, false);
  } catch (error) {
    if (isGoogleEventNotFound(error)) {
      await clearPushedBlock(block.id, true);
      await createBlockEvent(userId, task, block, feed, timeZone);
      return;
    }
    logger.error(
      "Failed to update pushed task block",
      {
        taskId: task.id,
        blockId: block.id,
        eventId: block.externalEventId,
        userId,
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
    await markBlockDirty(block.id, true);
  }
}

async function reconcileTask(
  userId: string,
  task: PushTask,
  settings: NonNullable<PushSettings>,
  targetFeed: GoogleFeed | null,
  timeZone: string | undefined,
  forceUpdate: boolean,
  cache: FeedCache
) {
  const blocks = [...task.scheduledBlocks].sort(
    (a, b) => a.start.getTime() - b.start.getTime()
  );
  const shouldExist =
    settings.pushTasksToCalendar &&
    Boolean(settings.pushTasksFeedId) &&
    blocks.length > 0 &&
    task.status !== "completed";

  // The pre-chunk implementation stored one task-level event. Remove that
  // projection once; chunk rows below are the authoritative state now.
  let legacyDeleted = true;
  if (task.blockEventId && task.blockFeedId) {
    legacyDeleted = await deletePushedEvent(
      userId,
      task.blockEventId,
      task.blockFeedId,
      cache
    );
  }
  if (task.blockEventId || task.blockFeedId || task.blockDirty) {
    await prisma.task.update({
      where: { id: task.id },
      data: legacyDeleted
        ? { blockEventId: null, blockFeedId: null, blockDirty: false }
        : { blockDirty: true },
    });
  }

  if (!shouldExist) {
    for (const block of blocks) {
      let deleted = true;
      if (block.externalEventId && block.externalFeedId) {
        deleted = await deletePushedEvent(
          userId,
          block.externalEventId,
          block.externalFeedId,
          cache
        );
      }
      if (!deleted) {
        await markBlockDirty(block.id, true);
      } else if (
        block.externalEventId ||
        block.externalFeedId ||
        block.pushDirty
      ) {
        await clearPushedBlock(block.id);
      }
    }
    return;
  }

  if (!targetFeed?.accountId || !targetFeed.url) {
    logger.warn(
      "Target Google calendar feed is unavailable for task block push",
      { userId, feedId: settings.pushTasksFeedId },
      LOG_SOURCE
    );
    await prisma.scheduledBlock.updateMany({
      where: { taskId: task.id },
      data: { pushDirty: true },
    });
    return;
  }

  for (const block of blocks) {
    if (block.externalEventId && block.externalFeedId) {
      if (block.externalFeedId !== targetFeed.id) {
        const deleted = await deletePushedEvent(
          userId,
          block.externalEventId,
          block.externalFeedId,
          cache
        );
        if (!deleted) {
          await markBlockDirty(block.id, true);
          continue;
        }
        await clearPushedBlock(block.id, true);
        await createBlockEvent(userId, task, block, targetFeed, timeZone);
      } else if (forceUpdate || block.pushDirty) {
        await updateBlockEvent(userId, task, block, targetFeed, timeZone);
      }
    } else {
      await createBlockEvent(userId, task, block, targetFeed, timeZone);
    }
  }
}

/**
 * Pushes a task's scheduled chunks to Google Calendar, creating, updating, or
 * deleting one event per chunk so split tasks do not appear as one long block.
 */
export async function pushTaskBlock(userId: string, taskId: string) {
  try {
    const [task, settings, userSettings] = await Promise.all([
      prisma.task.findUnique({
        where: { id: taskId, userId },
        include: { scheduledBlocks: true },
      }),
      prisma.autoScheduleSettings.findUnique({ where: { userId } }),
      prisma.userSettings.findUnique({ where: { userId } }),
    ]);

    if (!task || !settings) {
      logger.warn(
        "Task or auto-schedule settings not found for push",
        { taskId, userId, taskFound: Boolean(task) },
        LOG_SOURCE
      );
      return;
    }

    const cache: FeedCache = new Map();
    const targetFeed = settings.pushTasksFeedId
      ? await loadGoogleFeed(userId, settings.pushTasksFeedId, cache)
      : null;
    await reconcileTask(
      userId,
      task,
      settings,
      targetFeed,
      userSettings?.timeZone,
      true,
      cache
    );
  } catch (error) {
    logger.error(
      "Error in pushTaskBlock",
      {
        taskId,
        userId,
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
  }
}

/** Fire-and-forget wrapper for pushing a task block. */
export function schedulePushTaskBlock(userId: string, taskId: string): void {
  pushTaskBlock(userId, taskId).catch((error) => {
    logger.error(
      "Unhandled error in schedulePushTaskBlock",
      {
        taskId,
        userId,
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
  });
}

/**
 * Deletes a calendar event for a deleted task. Kept for the legacy task-level
 * event field used before chunks carried their own external event ids.
 */
export async function deleteTaskBlockEvent(
  userId: string,
  blockEventId: string,
  feedId: string
) {
  await deletePushedEvent(userId, blockEventId, feedId);
}

/** Removes every pushed task chunk and legacy task-level event for a user. */
export async function removeAllTaskBlocks(userId: string) {
  try {
    const tasks = await prisma.task.findMany({
      where: {
        userId,
        OR: [
          { blockEventId: { not: null } },
          { scheduledBlocks: { some: { externalEventId: { not: null } } } },
        ],
      },
      include: { scheduledBlocks: true },
    });
    const cache: FeedCache = new Map();

    for (const task of tasks) {
      let legacyDeleted = true;
      if (task.blockEventId && task.blockFeedId) {
        legacyDeleted = await deletePushedEvent(
          userId,
          task.blockEventId,
          task.blockFeedId,
          cache
        );
      }
      for (const block of task.scheduledBlocks) {
        let deleted = true;
        if (block.externalEventId && block.externalFeedId) {
          deleted = await deletePushedEvent(
            userId,
            block.externalEventId,
            block.externalFeedId,
            cache
          );
        }
        if (block.externalEventId || block.externalFeedId || block.pushDirty) {
          await prisma.scheduledBlock.update({
            where: { id: block.id },
            data: deleted
              ? {
                  externalEventId: null,
                  externalFeedId: null,
                  pushDirty: false,
                }
              : { pushDirty: true },
          });
        }
      }
      await prisma.task.update({
        where: { id: task.id },
        data: legacyDeleted
          ? { blockEventId: null, blockFeedId: null, blockDirty: false }
          : { blockDirty: true },
      });
    }
  } catch (error) {
    logger.error(
      "Error in removeAllTaskBlocks",
      {
        userId,
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
  }
}

/**
 * Reconciles pushed chunks after a re-plan. Existing unchanged events are left
 * alone; rows marked dirty by the scheduler are updated, rows without events
 * are created, and rows removed by the re-plan are passed as orphans so their
 * remote events can be deleted.
 */
export async function repushDirtyBlocks(
  userId: string,
  orphanedBlocks: readonly OrphanedPushBlock[] = []
) {
  try {
    const [settings, userSettings] = await Promise.all([
      prisma.autoScheduleSettings.findUnique({ where: { userId } }),
      prisma.userSettings.findUnique({ where: { userId } }),
    ]);
    if (!settings) return;

    if (!settings.pushTasksToCalendar) {
      await removeAllTaskBlocks(userId);
      await deletePushedBlockEvents(userId, orphanedBlocks);
      return;
    }

    const cache: FeedCache = new Map();
    const targetFeed = settings.pushTasksFeedId
      ? await loadGoogleFeed(userId, settings.pushTasksFeedId, cache)
      : null;
    const tasks = await prisma.task.findMany({
      where: {
        userId,
        OR: [
          { blockEventId: { not: null } },
          { scheduledBlocks: { some: {} } },
        ],
      },
      include: { scheduledBlocks: true },
    });

    for (const task of tasks) {
      await reconcileTask(
        userId,
        task,
        settings,
        targetFeed,
        userSettings?.timeZone,
        false,
        cache
      );
    }
    await deletePushedBlockEvents(userId, orphanedBlocks);
  } catch (error) {
    logger.error(
      "Error in repushDirtyBlocks",
      {
        userId,
        error: error instanceof Error ? error.message : String(error),
      },
      LOG_SOURCE
    );
  }
}
