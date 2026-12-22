import { useEffect } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";

import {
  parseSelectedCalendars,
  parseWorkHours,
  stringifySelectedCalendars,
  stringifyWorkDays,
} from "@/lib/autoSchedule";

import { useCalendarStore } from "@/store/calendar";
import { useSettingsStore } from "@/store/settings";

import { NamedWorkSchedules } from "./NamedWorkSchedules";
import { SettingRow, SettingsSection } from "./SettingsSection";
import { WorkWeekEditor } from "./WorkWeekEditor";

export function AutoScheduleSettings() {
  const { autoSchedule, updateAutoScheduleSettings, user } = useSettingsStore();
  const { feeds, loadFromDatabase } = useCalendarStore();

  // Load calendar feeds when component mounts
  useEffect(() => {
    loadFromDatabase();
  }, [loadFromDatabase]);

  const selectedCalendars = parseSelectedCalendars(
    autoSchedule.selectedCalendars
  );
  const workHours = parseWorkHours(autoSchedule.workHours);
  const breakEnabled = Boolean(autoSchedule.breakAfterMinutes);

  const saveWorkWeek = (next: typeof workHours) => {
    updateAutoScheduleSettings({
      workHours: JSON.stringify(next),
      // Keep the legacy day list in step for older readers.
      workDays: stringifyWorkDays(
        next.flatMap((value, index) => (value ? [index] : []))
      ),
    });
  };

  return (
    <SettingsSection
      title="Auto-Schedule Settings"
      description="Configure how tasks are automatically scheduled in your calendar."
    >
      <SettingRow
        label="Calendars to Consider"
        description="Only events on the selected calendars block auto-scheduling. With none selected, every calendar counts."
      >
        <div className="space-y-2">
          {feeds.map((feed) => (
            <div key={feed.id} className="flex items-center space-x-2">
              <Switch
                data-testid={`consider-calendar-${feed.id}`}
                checked={selectedCalendars.includes(feed.id)}
                onCheckedChange={(checked) => {
                  const calendars = checked
                    ? [...selectedCalendars, feed.id]
                    : selectedCalendars.filter((id) => id !== feed.id);
                  updateAutoScheduleSettings({
                    selectedCalendars: stringifySelectedCalendars(calendars),
                  });
                }}
              />
              <Label className="flex items-center gap-2">
                <span
                  className="h-3 w-3 rounded-full"
                  style={{ backgroundColor: feed.color || "var(--muted)" }}
                />
                {feed.name}
              </Label>
            </div>
          ))}
          {feeds.length === 0 && (
            <div className="text-sm text-muted-foreground">
              No calendars found. Please add calendars in the Calendar Settings.
            </div>
          )}
        </div>
      </SettingRow>

      <SettingRow
        label="Working Hours"
        description="Tasks are only auto-scheduled inside these hours (15-minute steps)"
      >
        <WorkWeekEditor
          value={workHours}
          onChange={saveWorkWeek}
          timeFormat={user.timeFormat}
        />
      </SettingRow>

      <NamedWorkSchedules />

      <SettingRow
        label="Minimum Chunk"
        description="Tasks are split across gaps only when needed; no piece is shorter than this (per-task override in the task form)"
      >
        <Select
          value={String(autoSchedule.defaultMinChunkMinutes ?? 30)}
          onValueChange={(value) =>
            updateAutoScheduleSettings({
              defaultMinChunkMinutes: parseInt(value, 10),
            })
          }
        >
          <SelectTrigger className="w-40" data-testid="default-min-chunk">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[15, 30, 45, 60, 90, 120].map((minutes) => (
              <SelectItem key={minutes} value={String(minutes)}>
                {minutes} minutes
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </SettingRow>

      <SettingRow
        label="Breaks"
        description="Optionally insert a break after a stretch of scheduled task time"
      >
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Switch
              data-testid="break-rule-toggle"
              checked={breakEnabled}
              onCheckedChange={(checked) =>
                updateAutoScheduleSettings({
                  breakAfterMinutes: checked ? 120 : null,
                })
              }
            />
            <Label className="text-sm">{breakEnabled ? "On" : "Off"}</Label>
          </div>
          {breakEnabled && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span>After</span>
              <Input
                type="number"
                min={15}
                step={15}
                className="h-8 w-20"
                value={autoSchedule.breakAfterMinutes ?? 120}
                onChange={(e) => {
                  const value = parseInt(e.target.value, 10);
                  if (value > 0)
                    updateAutoScheduleSettings({ breakAfterMinutes: value });
                }}
              />
              <span>minutes of task time, take a</span>
              <Input
                type="number"
                min={5}
                step={5}
                className="h-8 w-20"
                value={autoSchedule.breakDurationMinutes ?? 15}
                onChange={(e) => {
                  const value = parseInt(e.target.value, 10);
                  if (value > 0)
                    updateAutoScheduleSettings({
                      breakDurationMinutes: value,
                    });
                }}
              />
              <span>minute break.</span>
            </div>
          )}
        </div>
      </SettingRow>

      <SettingRow
        label="Push Scheduled Tasks to Calendar"
        description="Automatically create calendar events for scheduled task blocks"
      >
        <div className="space-y-4">
          <Switch
            checked={autoSchedule.pushTasksToCalendar || false}
            onCheckedChange={(checked) =>
              updateAutoScheduleSettings({
                pushTasksToCalendar: checked,
                // Preserve feed selection when toggling; user can re-enable without reconfiguring
              })
            }
          />

          {autoSchedule.pushTasksToCalendar && (
            <div>
              <Label>Target Calendar</Label>
              <Select
                value={autoSchedule.pushTasksFeedId || ""}
                onValueChange={(value) =>
                  updateAutoScheduleSettings({
                    pushTasksFeedId: value || null,
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a calendar" />
                </SelectTrigger>
                <SelectContent>
                  {feeds
                    .filter((feed) => feed.type === "GOOGLE")
                    .map((feed) => (
                      <SelectItem key={feed.id} value={feed.id}>
                        <div className="flex items-center gap-2">
                          <span
                            className="h-3 w-3 rounded-full"
                            style={{
                              backgroundColor: feed.color || "var(--muted)",
                            }}
                          />
                          {feed.name}
                        </div>
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
              {feeds.filter((feed) => feed.type === "GOOGLE").length === 0 && (
                <div className="text-sm text-muted-foreground mt-2">
                  No Google calendars found. Please connect a Google account in
                  Calendar Settings.
                </div>
              )}
            </div>
          )}
        </div>
      </SettingRow>
    </SettingsSection>
  );
}
