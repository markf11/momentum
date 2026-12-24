import { ChangeType } from "@/lib/task-sync/task-change-tracker";

import { Project } from "./project";
import { WorkSchedule } from "./settings";

export enum TaskStatus {
  TODO = "todo",
  IN_PROGRESS = "in_progress",
  COMPLETED = "completed",
}

export enum EnergyLevel {
  HIGH = "high",
  MEDIUM = "medium",
  LOW = "low",
}

export enum Priority {
  ASAP = "asap",
  HIGH = "high",
  MEDIUM = "medium",
  LOW = "low",
  NONE = "none",
}

export enum TimePreference {
  MORNING = "morning",
  AFTERNOON = "afternoon",
  EVENING = "evening",
}

export interface Tag {
  id: string;
  name: string;
  color?: string;
}

export interface TaskRecurrenceCompletion {
  id: string;
  taskId: string;
  periodStart: Date;
  periodEnd: Date;
  occurrenceDate: Date;
  completedAt: Date;
}

export interface TaskDependency {
  id: string;
  taskId: string;
  dependsOnId: string;
  createdAt?: Date;
  dependsOn?: {
    id: string;
    title: string;
    status: TaskStatus;
    isRecurring: boolean;
  } | null;
}

export interface Task {
  id: string;
  title: string;
  description?: string | null;
  status: TaskStatus;
  dueDate?: Date | null;
  startDate?: Date | null;
  duration?: number | null;
  /** D16e: work still to do; null = the full duration. */
  remainingMinutes?: number | null;
  priority?: Priority | null;
  energyLevel?: EnergyLevel | null;
  preferredTime?: TimePreference | null;
  workScheduleId?: string | null;
  workSchedule?: WorkSchedule | null;
  dependencies?: TaskDependency[];
  dependents?: TaskDependency[];
  tags: Tag[];
  projectId?: string | null;
  project?: Project | null;
  createdAt: Date;
  updatedAt: Date;
  recurrenceRule?: string | null;
  recurrenceMode?: "fixed" | "flexible" | null;
  recurrenceCadenceCount?: number | null;
  recurrenceCadenceUnit?: "week" | "month" | null;
  recurrenceCompletions?: TaskRecurrenceCompletion[];
  lastCompletedDate?: Date | null;
  completedAt?: Date | null;
  isRecurring: boolean;
  // Auto-scheduling fields
  isAutoScheduled: boolean;
  scheduledStart?: Date | null;
  scheduledEnd?: Date | null;
  scheduleScore?: number | null;
  lastScheduled?: Date | null;
  scheduleLocked: boolean;
  postponedUntil?: Date | null;
  // Momentum scheduling fields
  minChunkMinutes?: number | null;
  hardDeadline?: boolean;
  scheduleStatus?: ScheduleStatus | null;
  scheduleIssue?: string | null;
  /** Minutes of the remaining work the last plan fits before the due date. */
  scheduleFitMinutes?: number | null;
  // External sync fields
  externalTaskId?: string | null;
  source?: string | null;
  externalListId?: string | null;
  lastSyncedAt?: Date | null;
}

export type ScheduleStatus =
  | "on_time"
  | "at_risk"
  | "past_due"
  | "cant_fit"
  | "locked"
  | "unscheduled";

/** One persisted chunk of a task, as returned by /api/scheduled-blocks. */
export interface ScheduledBlock {
  id: string;
  taskId: string;
  start: string | Date;
  end: string | Date;
  chunkIndex: number;
  instanceStart?: string | Date | null;
  locked: boolean;
  status: ScheduleStatus;
}

/**
 * Task dates as sent to the API: an instant, or a date-only "YYYY-MM-DD" /
 * zone-less "YYYY-MM-DDTHH:mm" that the API resolves in the user's timezone
 * (a date-only due date is the end of that day).
 */
export type TaskDateInput = Date | string | null;

export interface NewTask
  extends Omit<
    Task,
    | "id"
    | "createdAt"
    | "updatedAt"
    | "tags"
    | "project"
    | "dependencies"
    | "dependents"
    | "dueDate"
    | "startDate"
  > {
  tagIds?: string[];
  dependsOnIds?: string[];
  isAutoScheduled: boolean;
  scheduleLocked: boolean;
  dueDate?: TaskDateInput;
  startDate?: TaskDateInput;
}

export interface UpdateTask
  extends Partial<
    Omit<
      Task,
      | "id"
      | "createdAt"
      | "updatedAt"
      | "tags"
      | "project"
      | "dependencies"
      | "dependents"
      | "dueDate"
      | "startDate"
    >
  > {
  tagIds?: string[];
  dependsOnIds?: string[];
  dueDate?: TaskDateInput;
  startDate?: TaskDateInput;
}

export type NewTag = Omit<Tag, "id">;

export interface TaskFilters {
  status?: TaskStatus[];
  tagIds?: string[];
  dateRange?: {
    start: Date;
    end: Date;
  };
  startDate?: Date | null;
  hideUpcomingTasks?: boolean;
  priority?: Priority[];
  energyLevel?: EnergyLevel[];
  timePreference?: TimePreference[];
  search?: string;
  projectId?: string;
}

/**
 * Task with its related entities
 */
export interface TaskWithRelations extends Task {
  tags: Tag[];
  project: Project | null;
}

export interface TaskChange {
  id: string;
  taskId: string;
  changeType: ChangeType;
  changeData: Record<string, unknown>;
}
