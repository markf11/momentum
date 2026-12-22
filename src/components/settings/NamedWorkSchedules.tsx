import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { WorkDayHours, parseWorkHours } from "@/lib/autoSchedule";

import { useSettingsStore } from "@/store/settings";

import { WorkSchedule } from "@/types/settings";

import { SettingRow } from "./SettingsSection";
import { WorkWeekEditor } from "./WorkWeekEditor";

const DEFAULT_TEMPLATE: WorkDayHours[] = [
  null,
  { start: "09:00", end: "17:00" },
  { start: "09:00", end: "17:00" },
  { start: "09:00", end: "17:00" },
  { start: "09:00", end: "17:00" },
  { start: "09:00", end: "17:00" },
  null,
];

function serialized(hours: WorkDayHours[]): string {
  return JSON.stringify(hours);
}

interface NamedScheduleEditorProps {
  schedule: WorkSchedule;
  onSave: (
    id: string,
    updates: { name: string; workHours: string }
  ) => Promise<boolean>;
  onDelete: (id: string) => Promise<void>;
}

function NamedScheduleEditor({
  schedule,
  onSave,
  onDelete,
}: NamedScheduleEditorProps) {
  const timeFormat = useSettingsStore((state) => state.user.timeFormat);
  const [name, setName] = useState(schedule.name);
  const [hours, setHours] = useState<WorkDayHours[]>(
    parseWorkHours(schedule.workHours)
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(schedule.name);
    setHours(parseWorkHours(schedule.workHours));
  }, [schedule.id, schedule.name, schedule.workHours]);

  const dirty =
    name.trim() !== schedule.name || serialized(hours) !== schedule.workHours;

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex items-center gap-2">
        <Label className="sr-only">Schedule name</Label>
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="h-8 max-w-56"
        />
        <Button
          type="button"
          size="sm"
          disabled={!dirty || !name.trim() || saving}
          onClick={async () => {
            setSaving(true);
            try {
              await onSave(schedule.id, {
                name: name.trim(),
                workHours: serialized(hours),
              });
            } finally {
              setSaving(false);
            }
          }}
        >
          Save
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          onClick={() => onDelete(schedule.id)}
        >
          Delete
        </Button>
      </div>
      <WorkWeekEditor
        value={hours}
        onChange={setHours}
        timeFormat={timeFormat}
        testIdPrefix={`named-schedule-${schedule.id}`}
      />
    </div>
  );
}

/** Manages reusable named weekly availability templates. */
export function NamedWorkSchedules() {
  const [schedules, setSchedules] = useState<WorkSchedule[]>([]);
  const [newName, setNewName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSchedules = useCallback(async () => {
    const response = await fetch("/api/work-schedules");
    if (!response.ok) throw new Error("Failed to load schedules");
    setSchedules(await response.json());
  }, []);

  const refreshSchedules = useCallback(async () => {
    try {
      await loadSchedules();
    } catch {
      setError("Could not load named schedules");
    }
  }, [loadSchedules]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadSchedules()
      .catch(() => {
        if (!cancelled) setError("Could not load named schedules");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadSchedules]);

  const createSchedule = async () => {
    if (!newName.trim()) return;
    setError(null);
    const response = await fetch("/api/work-schedules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName.trim(),
        workHours: serialized(DEFAULT_TEMPLATE),
      }),
    });
    if (!response.ok) {
      setError(
        (await response.json().catch(() => null))?.error ||
          "Could not create schedule"
      );
      return;
    }
    setNewName("");
    await refreshSchedules();
  };

  const saveSchedule = async (
    id: string,
    updates: { name: string; workHours: string }
  ): Promise<boolean> => {
    setError(null);
    const response = await fetch(`/api/work-schedules/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    });
    if (!response.ok) {
      setError(
        (await response.json().catch(() => null))?.error ||
          "Could not save schedule"
      );
      return false;
    }
    await refreshSchedules();
    return true;
  };

  const deleteSchedule = async (id: string) => {
    if (
      !window.confirm(
        "Delete this schedule? Assigned tasks will use default work hours."
      )
    )
      return;
    setError(null);
    const response = await fetch(`/api/work-schedules/${id}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setError("Could not delete schedule");
      return;
    }
    await refreshSchedules();
  };

  return (
    <SettingRow
      label="Named Schedules"
      description="Reusable availability templates that can be assigned to individual tasks. Tasks without one use the default working hours above."
    >
      <div className="space-y-3">
        <div className="flex max-w-md items-center gap-2">
          <Input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="Schedule name"
            className="h-8"
          />
          <Button
            type="button"
            size="sm"
            disabled={!newName.trim()}
            onClick={createSchedule}
          >
            Add
          </Button>
        </div>
        {error && <div className="text-sm text-destructive">{error}</div>}
        {loading ? (
          <div className="text-sm text-muted-foreground">
            Loading schedules…
          </div>
        ) : schedules.length === 0 ? (
          <div className="text-sm text-muted-foreground">
            No named schedules yet.
          </div>
        ) : (
          schedules.map((schedule) => (
            <NamedScheduleEditor
              key={schedule.id}
              schedule={schedule}
              onSave={saveSchedule}
              onDelete={deleteSchedule}
            />
          ))
        )}
      </div>
    </SettingRow>
  );
}
