import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/prisma";

/** Include the blockers needed by task forms and the scheduler. */
export const taskDependencyInclude = {
  dependencies: {
    include: {
      dependsOn: {
        select: {
          id: true,
          title: true,
          status: true,
          isRecurring: true,
        },
      },
    },
  },
} satisfies Prisma.TaskInclude;

/**
 * Parses the client-provided blocker list. Null/undefined means an empty list;
 * malformed values return null so routes can reject them with a 400.
 */
export function parseDependsOnIds(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return null;
  const ids = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string" || !item.trim()) return null;
    ids.add(item.trim());
  }
  return [...ids];
}

function reachesTask(
  adjacency: Map<string, string[]>,
  start: string,
  target: string,
  seen = new Set<string>()
): boolean {
  if (start === target) return true;
  if (seen.has(start)) return false;
  seen.add(start);
  for (const next of adjacency.get(start) ?? []) {
    if (reachesTask(adjacency, next, target, seen)) return true;
  }
  return false;
}

/**
 * Validates user ownership and MVP dependency semantics. Dependencies are
 * currently limited to non-recurring tasks because occurrence-to-occurrence
 * ordering is ambiguous for recurring series.
 */
//todo: support occurrence-aware dependencies for recurring tasks.
export async function validateTaskDependencies({
  userId,
  taskId,
  dependsOnIds,
  dependentWillBeRecurring,
}: {
  userId: string;
  taskId?: string;
  dependsOnIds: string[];
  dependentWillBeRecurring: boolean;
}): Promise<string | null> {
  if (dependsOnIds.length === 0) return null;
  if (dependentWillBeRecurring) {
    return "Recurring tasks cannot have dependencies yet";
  }
  if (taskId && dependsOnIds.includes(taskId)) {
    return "A task cannot depend on itself";
  }

  const blockers = await prisma.task.findMany({
    where: { userId, id: { in: dependsOnIds } },
    select: { id: true, isRecurring: true },
  });
  if (blockers.length !== dependsOnIds.length) {
    return "Dependency task not found";
  }
  if (blockers.some((blocker) => blocker.isRecurring)) {
    return "Recurring tasks cannot block other tasks yet";
  }

  if (!taskId) return null;
  const rows = await prisma.taskDependency.findMany({
    where: { task: { userId, status: { not: "completed" } } },
    select: { taskId: true, dependsOnId: true },
  });
  const adjacency = new Map<string, string[]>();
  for (const row of rows) {
    if (row.taskId === taskId) continue;
    const edges = adjacency.get(row.taskId) ?? [];
    edges.push(row.dependsOnId);
    adjacency.set(row.taskId, edges);
  }
  adjacency.set(taskId, dependsOnIds);
  if (
    dependsOnIds.some((dependsOnId) =>
      reachesTask(adjacency, dependsOnId, taskId)
    )
  ) {
    return "Task dependencies cannot form a cycle";
  }
  return null;
}
