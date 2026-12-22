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
  QUARTER_HOUR_TIMES,
  WorkDayHours,
  formatClockTime,
} from "@/lib/autoSchedule";
import { cn } from "@/lib/utils";

import { TimeFormat } from "@/types/settings";

const WORKING_DAYS = [
  { value: 0, label: "Sunday" },
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
];

interface WorkWeekEditorProps {
  value: WorkDayHours[];
  onChange: (value: WorkDayHours[]) => void;
  timeFormat?: TimeFormat;
  testIdPrefix?: string;
}

/** Edits one Sunday-first weekly availability template in 15-minute steps. */
export function WorkWeekEditor({
  value,
  onChange,
  timeFormat = "24h",
  testIdPrefix = "workday",
}: WorkWeekEditorProps) {
  const saveDay = (day: number, hours: WorkDayHours) => {
    onChange(value.map((current, index) => (index === day ? hours : current)));
  };

  return (
    <div className="space-y-2">
      {WORKING_DAYS.map((day) => {
        const hours = value[day.value];
        return (
          <div
            key={day.value}
            className="grid grid-cols-[auto_6rem_1fr_1fr] items-center gap-3"
            data-testid={`${testIdPrefix}-${day.value}`}
          >
            <Switch
              checked={hours !== null}
              onCheckedChange={(checked) =>
                saveDay(
                  day.value,
                  checked ? { start: "09:00", end: "17:00" } : null
                )
              }
            />
            <Label className="text-sm">{day.label}</Label>
            {hours ? (
              <>
                <Select
                  value={hours.start}
                  onValueChange={(start) =>
                    saveDay(day.value, { ...hours, start })
                  }
                >
                  <SelectTrigger className="h-8">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUARTER_HOUR_TIMES.slice(0, -1).map((time) => (
                      <SelectItem key={time} value={time}>
                        {formatClockTime(time, timeFormat)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={hours.end}
                  onValueChange={(end) => saveDay(day.value, { ...hours, end })}
                >
                  <SelectTrigger
                    className={cn(
                      "h-8",
                      hours.end <= hours.start && "border-destructive"
                    )}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {QUARTER_HOUR_TIMES.slice(1).map((time) => (
                      <SelectItem key={time} value={time}>
                        {formatClockTime(time, timeFormat)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            ) : (
              <span className="col-span-2 text-sm text-muted-foreground">
                Day off
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
