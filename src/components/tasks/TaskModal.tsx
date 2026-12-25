import { useCallback, useEffect, useRef, useState } from "react";

import { RRule } from "rrule";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LoadingOverlay } from "@/components/ui/loading-overlay";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

import { format, newDate } from "@/lib/date-utils";
import {
  dateKeyInTimeZone,
  dueDateFormParts,
  dueDateFormValue,
} from "@/lib/task-dates";
import { RecurrenceConverterFactory } from "@/lib/task-sync/recurrence/recurrence-converter-factory";
import { cn } from "@/lib/utils";

import { useProjectStore } from "@/store/project";
import { useSettingsStore } from "@/store/settings";

import { WorkSchedule } from "@/types/settings";
import {
  EnergyLevel,
  NewTask,
  Priority,
  Tag,
  Task,
  TaskStatus,
  TimePreference,
} from "@/types/task";

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (task: NewTask) => Promise<void>;
  task?: Task;
  tags: Tag[];
  onCreateTag: (name: string, color?: string) => Promise<Tag>;
  initialProjectId?: string | null;
}

//TODO: move to utils
const formatEnumValue = (value: string) => {
  if (value === Priority.ASAP) return "ASAP";
  return value
    .toLowerCase()
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
};

// Helper function to convert external recurrence rule to RRule format
function getStandardRRule(task?: Task): RRule {
  if (!task?.recurrenceRule) {
    return new RRule({
      freq: RRule.WEEKLY,
      interval: 1,
      byweekday: [RRule.MO],
    });
  }

  // If the task has a source (e.g., OUTLOOK), use the appropriate converter
  if (task.source) {
    const converter = RecurrenceConverterFactory.getConverter(task.source);
    const standardRule = converter.convertFromString(task.recurrenceRule);
    return RRule.fromString(standardRule);
  }

  // If no source or internal task, assume it's already in RRule format
  return RRule.fromString(task.recurrenceRule);
}

export function TaskModal({
  isOpen,
  onClose,
  onSave,
  task,
  tags,
  onCreateTag,
  initialProjectId,
}: TaskModalProps) {
  const { projects } = useProjectStore();
  const timeZone = useSettingsStore((state) => state.user.timeZone);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<TaskStatus>(TaskStatus.TODO);
  const [dueDate, setDueDate] = useState<string>("");
  // Optional; empty means the due date is the end of that day.
  const [dueTime, setDueTime] = useState<string>("");
  const [startDate, setStartDate] = useState<string>("");
  const [duration, setDuration] = useState<string>("");
  const [energyLevel, setEnergyLevel] = useState<EnergyLevel | "">("");
  const [preferredTime, setPreferredTime] = useState<TimePreference | "">("");
  const [workSchedules, setWorkSchedules] = useState<WorkSchedule[]>([]);
  const [workScheduleId, setWorkScheduleId] = useState<string | null>(null);
  const [availableTasks, setAvailableTasks] = useState<Task[]>([]);
  const [dependsOnIds, setDependsOnIds] = useState<string[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState("#E5E7EB");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null | undefined>(
    initialProjectId || task?.projectId
  );
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceMode, setRecurrenceMode] = useState<"fixed" | "flexible">(
    "fixed"
  );
  const [recurrenceRule, setRecurrenceRule] = useState<string | undefined>();
  const [recurrenceCadenceCount, setRecurrenceCadenceCount] = useState("1");
  const [recurrenceCadenceUnit, setRecurrenceCadenceUnit] = useState<
    "week" | "month"
  >("week");
  const [isAutoScheduled, setIsAutoScheduled] = useState(
    task?.isAutoScheduled || false
  );
  const [scheduleLocked, setScheduleLocked] = useState(
    task?.scheduleLocked || false
  );
  const [priority, setPriority] = useState<Priority | null>(
    task?.priority || null
  );
  const [hardDeadline, setHardDeadline] = useState(task?.hardDeadline || false);
  const [minChunkMinutes, setMinChunkMinutes] = useState<string>(
    task?.minChunkMinutes?.toString() || ""
  );
  const titleInputRef = useRef<HTMLInputElement>(null);

  const resetForm = useCallback(() => {
    setTitle("");
    setDescription("");
    setStatus(TaskStatus.TODO);
    setDueDate("");
    setDueTime("");
    setStartDate("");
    setDuration("30");
    setEnergyLevel("");
    setPreferredTime("");
    setWorkScheduleId(null);
    setDependsOnIds([]);
    setSelectedTagIds([]);
    setNewTagName("");
    setNewTagColor("#E5E7EB");
    setProjectId(initialProjectId ?? null);
    setIsRecurring(false);
    setRecurrenceMode("fixed");
    setRecurrenceRule(undefined);
    setRecurrenceCadenceCount("1");
    setRecurrenceCadenceUnit("week");
    setIsAutoScheduled(true);
    setScheduleLocked(false);
    setPriority(null);
    setHardDeadline(false);
    setMinChunkMinutes("");
    setSubmitError(null);
  }, [initialProjectId]);

  // Reset form when modal opens/closes
  useEffect(() => {
    if (!isOpen) {
      resetForm();
    }
  }, [isOpen, resetForm]);

  // Populate form with task data when editing
  useEffect(() => {
    if (task && isOpen) {
      setTitle(task.title);
      setDescription(task.description || "");
      setStatus(task.status);
      // Stored instants are shown in the user's timezone
      if (task.dueDate) {
        const parts = dueDateFormParts(task.dueDate, timeZone);
        setDueDate(parts.date);
        setDueTime(parts.time);
      } else {
        setDueDate("");
        setDueTime("");
      }
      if (task.startDate) {
        setStartDate(dateKeyInTimeZone(task.startDate, timeZone));
      } else {
        setStartDate("");
      }
      setDuration(task.duration?.toString() || "30");
      setEnergyLevel(task.energyLevel || "");
      setPreferredTime(task.preferredTime || "");
      setWorkScheduleId(task.workScheduleId || null);
      setDependsOnIds(
        task.dependencies?.map((dependency) => dependency.dependsOnId) ?? []
      );
      setSelectedTagIds(task.tags.map((t) => t.id));
      setProjectId(task.projectId || null);
      setIsRecurring(task.isRecurring);
      setRecurrenceMode(
        task.recurrenceMode === "flexible" ? "flexible" : "fixed"
      );
      setRecurrenceRule(task.recurrenceRule || undefined);
      setRecurrenceCadenceCount(task.recurrenceCadenceCount?.toString() || "1");
      setRecurrenceCadenceUnit(
        task.recurrenceCadenceUnit === "month" ? "month" : "week"
      );
      setIsAutoScheduled(task.isAutoScheduled);
      setScheduleLocked(task.scheduleLocked);
      setPriority(task.priority || null);
      setHardDeadline(task.hardDeadline || false);
      setMinChunkMinutes(task.minChunkMinutes?.toString() || "");
    } else if (!task && isOpen) {
      resetForm();
    }
  }, [task, isOpen, initialProjectId, resetForm, timeZone]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetch("/api/work-schedules")
      .then((response) => (response.ok ? response.json() : []))
      .then((schedules) => {
        if (!cancelled) setWorkSchedules(schedules);
      })
      .catch(() => {
        if (!cancelled) setWorkSchedules([]);
      });
    fetch("/api/tasks")
      .then((response) => (response.ok ? response.json() : []))
      .then((tasks) => {
        if (!cancelled) setAvailableTasks(tasks);
      })
      .catch(() => {
        if (!cancelled) setAvailableTasks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Focus title input when modal opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => titleInputRef.current?.focus(), 100);
    }
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const durationMinutes = parseInt(duration, 10);
    if (!(durationMinutes > 0)) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onSave({
        title: title.trim(),
        description: description.trim() || undefined,
        status,
        // Date-only / zone-less values; the API resolves them in the
        // user's timezone (date-only due = end of that day).
        dueDate: dueDateFormValue(dueDate, dueTime),
        startDate: startDate || null,
        duration: durationMinutes,
        minChunkMinutes: minChunkMinutes ? parseInt(minChunkMinutes, 10) : null,
        hardDeadline:
          (Boolean(dueDate) ||
            (isRecurring && recurrenceMode === "flexible")) &&
          hardDeadline,
        energyLevel: energyLevel || undefined,
        preferredTime: preferredTime || undefined,
        workScheduleId,
        dependsOnIds,
        tagIds: selectedTagIds,
        projectId: projectId,
        isRecurring,
        recurrenceMode: isRecurring ? recurrenceMode : null,
        recurrenceRule:
          isRecurring && recurrenceMode === "fixed"
            ? recurrenceRule
            : undefined,
        recurrenceCadenceCount:
          isRecurring && recurrenceMode === "flexible"
            ? parseInt(recurrenceCadenceCount, 10) || 1
            : null,
        recurrenceCadenceUnit:
          isRecurring && recurrenceMode === "flexible"
            ? recurrenceCadenceUnit
            : null,
        isAutoScheduled,
        scheduleLocked,
        // D6: four levels; an unset priority is treated as Low.
        priority:
          priority && priority !== Priority.NONE ? priority : Priority.LOW,
      });
      onClose();
    } catch (error) {
      console.error("Error saving task:", error);
      setSubmitError(
        error instanceof Error ? error.message : "Unable to save task"
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;

    try {
      const tag = await onCreateTag(newTagName.trim(), newTagColor);
      setSelectedTagIds([...selectedTagIds, tag.id]);
      setNewTagName("");
      setNewTagColor("#E5E7EB");
    } catch (error) {
      console.error("Error creating tag:", error);
    }
  };

  const hasFlexibleDeadline = isRecurring && recurrenceMode === "flexible";
  const hasDeadline = Boolean(dueDate) || hasFlexibleDeadline;
  const dependencyCandidates = availableTasks.filter(
    (candidate) =>
      candidate.id !== task?.id &&
      !candidate.isRecurring &&
      candidate.status !== TaskStatus.COMPLETED
  );

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-[500px]">
        {isSubmitting && <LoadingOverlay />}
        <DialogHeader>
          <DialogTitle>{task ? "Edit Task" : "New Task"}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 overflow-y-auto">
          <div>
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              ref={titleInputRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div>
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="status">Status</Label>
              <Select
                value={status}
                onValueChange={(value) => setStatus(value as TaskStatus)}
              >
                <SelectTrigger>
                  <SelectValue>{formatEnumValue(status)}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.values(TaskStatus).map((s) => (
                    <SelectItem key={s} value={s}>
                      {formatEnumValue(s)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="dueDate">Due Date</Label>
              <div className="flex gap-2">
                <Input
                  type="date"
                  id="dueDate"
                  value={dueDate}
                  onChange={(e) => {
                    setDueDate(e.target.value);
                    if (!e.target.value) setDueTime("");
                  }}
                  className="min-w-0 flex-1"
                />
                <Input
                  type="time"
                  id="dueTime"
                  aria-label="Due time"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                  disabled={!dueDate}
                  className="w-[6.5rem] shrink-0"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {hasFlexibleDeadline
                  ? "Not used; flexible instances are due at the period end"
                  : "Optional time; otherwise due by end of day"}
              </p>
            </div>

            <div>
              <Label htmlFor="startDate">Start Date</Label>
              <Input
                type="date"
                id="startDate"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Optional: Task won&apos;t be scheduled before this date
              </p>
            </div>

            <div>
              <Label htmlFor="duration">Duration (minutes)</Label>
              <Input
                type="number"
                id="duration"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                min="1"
                required
              />
            </div>

            <div>
              <Label htmlFor="minChunk">Minimum chunk (minutes)</Label>
              <Input
                type="number"
                id="minChunk"
                value={minChunkMinutes}
                onChange={(e) => setMinChunkMinutes(e.target.value)}
                min="5"
                step="5"
                placeholder="Default"
              />
              <p className="text-xs text-muted-foreground">
                Split only when needed; no piece shorter than this
              </p>
            </div>

            <div>
              <Label htmlFor="hardDeadline">Hard deadline</Label>
              <div className="flex h-9 items-center gap-2">
                <Switch
                  id="hardDeadline"
                  checked={hasDeadline && hardDeadline}
                  onCheckedChange={setHardDeadline}
                  disabled={!hasDeadline}
                />
                <span className="text-xs text-muted-foreground">
                  {dueDate
                    ? "Flag as past due if it cannot finish in time"
                    : hasFlexibleDeadline
                      ? "Uses the end of each recurrence period"
                      : "Set a due date first"}
                </span>
              </div>
            </div>

            <div>
              <Label htmlFor="priority">Priority</Label>
              <Select
                value={
                  priority && priority !== Priority.NONE
                    ? priority
                    : Priority.LOW
                }
                onValueChange={(value) => setPriority(value as Priority)}
              >
                <SelectTrigger data-testid="priority-select">
                  <SelectValue>
                    {formatEnumValue(
                      priority && priority !== Priority.NONE
                        ? priority
                        : Priority.LOW
                    )}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Object.values(Priority)
                    .filter((level) => level !== Priority.NONE)
                    .map((level) => (
                      <SelectItem key={level} value={level}>
                        {formatEnumValue(level)}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="energyLevel">Energy Level</Label>
              <Select
                value={energyLevel || "none"}
                onValueChange={(value) =>
                  setEnergyLevel(value === "none" ? "" : (value as EnergyLevel))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="None">
                    {energyLevel ? formatEnumValue(energyLevel) : "None"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {Object.values(EnergyLevel).map((level) => (
                    <SelectItem key={level} value={level}>
                      {formatEnumValue(level)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="preferredTime">Preferred Time</Label>
              <Select
                value={preferredTime || "none"}
                onValueChange={(value) =>
                  setPreferredTime(
                    value === "none" ? "" : (value as TimePreference)
                  )
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="None">
                    {preferredTime ? formatEnumValue(preferredTime) : "None"}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {Object.values(TimePreference).map((time) => (
                    <SelectItem key={time} value={time}>
                      {formatEnumValue(time)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-4 border-t pt-2">
            <div className="flex items-center justify-between">
              <div>
                <Label>Auto-Schedule</Label>
                <p className="text-sm text-muted-foreground">
                  Let the system schedule this task automatically
                </p>
              </div>
              <Switch
                checked={isAutoScheduled}
                onCheckedChange={setIsAutoScheduled}
              />
            </div>

            {isAutoScheduled && (
              <>
                <div>
                  <Label>Schedule</Label>
                  <Select
                    value={workScheduleId || "default"}
                    onValueChange={(value) =>
                      setWorkScheduleId(value === "default" ? null : value)
                    }
                  >
                    <SelectTrigger data-testid="work-schedule-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="default">
                        Default work hours
                      </SelectItem>
                      {workSchedules.map((schedule) => (
                        <SelectItem key={schedule.id} value={schedule.id}>
                          {schedule.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-sm text-muted-foreground">
                    Auto-scheduling uses only this weekly availability.
                  </p>
                </div>

                {!isRecurring && (
                  <div>
                    <Label>Blocked by</Label>
                    <div className="mt-2 max-h-32 space-y-1 overflow-y-auto rounded-md border p-2">
                      {dependencyCandidates.length ? (
                        dependencyCandidates.map((candidate) => (
                          <label
                            key={candidate.id}
                            className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm hover:bg-muted"
                          >
                            <Checkbox
                              checked={dependsOnIds.includes(candidate.id)}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setDependsOnIds([
                                    ...dependsOnIds,
                                    candidate.id,
                                  ]);
                                } else {
                                  setDependsOnIds(
                                    dependsOnIds.filter(
                                      (id) => id !== candidate.id
                                    )
                                  );
                                }
                              }}
                            />
                            <span className="truncate">{candidate.title}</span>
                          </label>
                        ))
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          No eligible non-recurring tasks
                        </p>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Starts after the selected tasks finish. Recurring tasks
                      cannot be dependencies yet.
                    </p>
                  </div>
                )}

                <div className="flex items-center justify-between">
                  <div>
                    <Label>Lock Schedule</Label>
                    <p className="text-sm text-muted-foreground">
                      Prevent automatic rescheduling
                    </p>
                  </div>
                  <Switch
                    checked={scheduleLocked}
                    onCheckedChange={setScheduleLocked}
                  />
                </div>

                {task?.scheduledStart && task?.scheduledEnd && (
                  <div className="rounded-md bg-primary/10 p-3">
                    <div className="text-sm text-primary">
                      Scheduled for{" "}
                      {format(newDate(task.scheduledStart), "PPp")} to{" "}
                      {format(newDate(task.scheduledEnd), "p")}
                    </div>
                    {task.scheduleScore && (
                      <div className="mt-1 text-sm text-primary/70">
                        Confidence: {Math.round(task.scheduleScore * 100)}%
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          <div>
            <Label htmlFor="project">Project</Label>
            <Select
              value={projectId || "none"}
              onValueChange={(value) =>
                setProjectId(value === "none" ? null : value)
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="No Project" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No Project</SelectItem>
                {projects
                  .filter((p) => p.status === "active")
                  .map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label>Tags</Label>
            <div className="mt-2 flex flex-wrap gap-2">
              {tags.map((tag) => (
                <label
                  key={tag.id}
                  className={cn(
                    "inline-flex cursor-pointer items-center rounded-full px-3 py-1.5 text-sm transition-colors",
                    selectedTagIds.includes(tag.id)
                      ? "bg-primary/20 text-primary"
                      : "bg-muted text-muted-foreground hover:bg-muted/70"
                  )}
                >
                  <Checkbox
                    className="sr-only"
                    checked={selectedTagIds.includes(tag.id)}
                    onCheckedChange={(checked) => {
                      if (checked) {
                        setSelectedTagIds([...selectedTagIds, tag.id]);
                      } else {
                        setSelectedTagIds(
                          selectedTagIds.filter((id) => id !== tag.id)
                        );
                      }
                    }}
                  />
                  <span
                    className="mr-2 h-2 w-2 rounded-full"
                    style={{ backgroundColor: tag.color || "var(--muted)" }}
                  />
                  {tag.name}
                </label>
              ))}
            </div>

            <div className="mt-3 flex gap-2">
              <Input
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="New tag name"
              />
              <Input
                type="color"
                value={newTagColor}
                onChange={(e) => setNewTagColor(e.target.value)}
                className="h-9 w-9 p-1"
              />
              <Button
                type="button"
                onClick={handleCreateTag}
                disabled={!newTagName.trim()}
                variant="secondary"
              >
                Add Tag
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center space-x-2">
              <Checkbox
                id="recurring"
                checked={isRecurring}
                onCheckedChange={(checked) => {
                  setIsRecurring(checked as boolean);
                  if (checked) {
                    setDependsOnIds([]);
                    if (!dueDate) {
                      setDueDate(dateKeyInTimeZone(newDate(), timeZone));
                    }
                    if (!recurrenceRule) {
                      setRecurrenceRule(
                        new RRule({
                          freq: RRule.WEEKLY,
                          interval: 1,
                          byweekday: [RRule.MO],
                        }).toString()
                      );
                    }
                  }
                }}
              />
              <Label htmlFor="recurring">Make this a recurring task</Label>
            </div>
            {isRecurring && recurrenceMode === "fixed" && !dueDate && (
              <div className="ml-6 mt-1 text-sm text-primary">
                A recurring task needs a start date. Today has been set as the
                default.
              </div>
            )}
            {isRecurring && (
              <div className="mt-2 space-y-3 pl-6">
                <div>
                  <Label>Recurrence style</Label>
                  <Select
                    value={recurrenceMode}
                    onValueChange={(value) => {
                      const mode = value as "fixed" | "flexible";
                      setRecurrenceMode(mode);
                      if (mode === "flexible") {
                        setDueDate("");
                        setDueTime("");
                      }
                    }}
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fixed">Fixed days</SelectItem>
                      <SelectItem value="flexible">Flexible days</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                {recurrenceMode === "flexible" ? (
                  <div>
                    <Label>Schedule</Label>
                    <div className="mt-1 flex items-center gap-2">
                      <Input
                        type="number"
                        min="1"
                        max={recurrenceCadenceUnit === "week" ? 7 : 31}
                        value={recurrenceCadenceCount}
                        onChange={(e) =>
                          setRecurrenceCadenceCount(e.target.value)
                        }
                        className="w-20"
                      />
                      <span className="text-sm text-muted-foreground">
                        times per
                      </span>
                      <Select
                        value={recurrenceCadenceUnit}
                        onValueChange={(value) =>
                          setRecurrenceCadenceUnit(value as "week" | "month")
                        }
                      >
                        <SelectTrigger className="w-[110px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="week">week</SelectItem>
                          <SelectItem value="month">month</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Momentum chooses distinct days in each period. Every
                      instance is due at the end of that week or month.
                    </p>
                  </div>
                ) : (
                  <div>
                    <Label>Repeat every</Label>
                    <div className="mt-1 flex items-center gap-2">
                      <Input
                        type="number"
                        min="1"
                        value={
                          recurrenceRule
                            ? getStandardRRule({
                                recurrenceRule,
                                source: task?.source,
                              } as Task).options.interval || 1
                            : 1
                        }
                        onChange={(e) => {
                          const interval = parseInt(e.target.value) || 1;
                          const currentRule = recurrenceRule
                            ? getStandardRRule({
                                recurrenceRule,
                                source: task?.source,
                              } as Task)
                            : new RRule({
                                freq: RRule.WEEKLY,
                                interval: 1,
                                byweekday: [RRule.MO],
                              });
                          setRecurrenceRule(
                            new RRule({
                              ...currentRule.options,
                              interval,
                            }).toString()
                          );
                        }}
                        className="w-20"
                      />
                      <Select
                        value={
                          recurrenceRule
                            ? getStandardRRule({
                                recurrenceRule,
                                source: task?.source,
                              } as Task).options.freq.toString()
                            : RRule.WEEKLY.toString()
                        }
                        onValueChange={(value) => {
                          const freq = parseInt(value);
                          const currentRule = recurrenceRule
                            ? getStandardRRule({
                                recurrenceRule,
                                source: task?.source,
                              } as Task)
                            : new RRule({
                                freq: RRule.WEEKLY,
                                interval: 1,
                                byweekday: [RRule.MO],
                              });
                          setRecurrenceRule(
                            new RRule({
                              ...currentRule.options,
                              freq,
                              byweekday:
                                freq === RRule.WEEKLY ? [RRule.MO] : null,
                            }).toString()
                          );
                        }}
                      >
                        <SelectTrigger className="w-[110px]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={RRule.DAILY.toString()}>
                            days
                          </SelectItem>
                          <SelectItem value={RRule.WEEKLY.toString()}>
                            weeks
                          </SelectItem>
                          <SelectItem value={RRule.MONTHLY.toString()}>
                            months
                          </SelectItem>
                          <SelectItem value={RRule.YEARLY.toString()}>
                            years
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {submitError && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
              {submitError}
            </div>
          )}

          <div className="flex justify-end gap-3 border-t pt-4">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                isSubmitting || !title.trim() || !(parseInt(duration, 10) > 0)
              }
            >
              {isSubmitting ? "Saving..." : task ? "Update" : "Create"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
