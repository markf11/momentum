"use client";

import { useCallback, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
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

import { BookingLink } from "@/types/booking";
import { WorkSchedule } from "@/types/settings";

import { SettingRow, SettingsSection } from "./SettingsSection";

interface LinkRowProps {
  link: BookingLink;
  onSave: (id: string, updates: Partial<BookingLink>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

function bookingUrl(link: BookingLink): string {
  return `${window.location.origin}/book/${link.slug}`;
}

function BookingLinkRow({ link, onSave, onDelete }: LinkRowProps) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{link.title}</div>
          <div className="truncate text-sm text-muted-foreground">
            /book/{link.slug} · {link.durationMinutes} min · {link.horizonDays}{" "}
            days
            {link.workSchedule ? ` · ${link.workSchedule.name}` : ""}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Label htmlFor={`booking-active-${link.id}`} className="text-sm">
            Active
          </Label>
          <Switch
            id={`booking-active-${link.id}`}
            checked={link.active}
            onCheckedChange={(active) => onSave(link.id, { active })}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={async () => {
              await navigator.clipboard.writeText(bookingUrl(link));
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "Copied" : "Copy link"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={() => onDelete(link.id)}
          >
            Delete
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Manages public booking links and their availability templates. */
export function BookingLinksSettings() {
  const [links, setLinks] = useState<BookingLink[]>([]);
  const [workSchedules, setWorkSchedules] = useState<WorkSchedule[]>([]);
  const [title, setTitle] = useState("");
  const [durationMinutes, setDurationMinutes] = useState("30");
  const [horizonDays, setHorizonDays] = useState("14");
  const [workScheduleId, setWorkScheduleId] = useState("default");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [linksResponse, schedulesResponse] = await Promise.all([
      fetch("/api/booking-links"),
      fetch("/api/work-schedules"),
    ]);
    if (!linksResponse.ok) throw new Error("Failed to load booking links");
    if (!schedulesResponse.ok) throw new Error("Failed to load schedules");
    setLinks(await linksResponse.json());
    setWorkSchedules(await schedulesResponse.json());
  }, []);

  const refresh = useCallback(async () => {
    try {
      await load();
      setError(null);
    } catch {
      setError("Could not load booking links");
    }
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    load()
      .catch(() => {
        if (!cancelled) setError("Could not load booking links");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const createLink = async () => {
    if (!title.trim()) return;
    setError(null);
    const response = await fetch("/api/booking-links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: title.trim(),
        durationMinutes: parseInt(durationMinutes, 10),
        horizonDays: parseInt(horizonDays, 10),
        workScheduleId: workScheduleId === "default" ? null : workScheduleId,
      }),
    });
    if (!response.ok) {
      setError(
        (await response.json().catch(() => null))?.error ||
          "Could not create booking link"
      );
      return;
    }
    setTitle("");
    await refresh();
  };

  const saveLink = async (id: string, updates: Partial<BookingLink>) => {
    setError(null);
    const response = await fetch(`/api/booking-links/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updates),
    });
    if (!response.ok) {
      setError("Could not update booking link");
      return;
    }
    await refresh();
  };

  const deleteLink = async (id: string) => {
    if (
      !window.confirm(
        "Delete this booking link? Existing booked events stay on the calendar."
      )
    )
      return;
    setError(null);
    const response = await fetch(`/api/booking-links/${id}`, {
      method: "DELETE",
    });
    if (!response.ok) {
      setError("Could not delete booking link");
      return;
    }
    await refresh();
  };

  return (
    <SettingsSection
      title="Booking Links"
      description="Share public links that let guests book open time. Bookings become busy local calendar events and tasks re-plan around them."
    >
      <SettingRow
        label="New booking link"
        description="Uses your default auto-schedule hours unless you choose a named schedule."
      >
        <div className="space-y-3">
          <div>
            <Label htmlFor="booking-title">Title</Label>
            <Input
              id="booking-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Intro call"
              className="mt-1"
            />
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <Label>Duration</Label>
              <Select
                value={durationMinutes}
                onValueChange={setDurationMinutes}
              >
                <SelectTrigger className="mt-1">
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
            </div>
            <div>
              <Label htmlFor="booking-horizon">Booking window (days)</Label>
              <Input
                id="booking-horizon"
                type="number"
                min="1"
                max="31"
                value={horizonDays}
                onChange={(event) => setHorizonDays(event.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label>Availability</Label>
              <Select value={workScheduleId} onValueChange={setWorkScheduleId}>
                <SelectTrigger className="mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Default hours</SelectItem>
                  {workSchedules.map((schedule) => (
                    <SelectItem key={schedule.id} value={schedule.id}>
                      {schedule.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <Button
            type="button"
            disabled={
              !title.trim() ||
              parseInt(horizonDays, 10) < 1 ||
              parseInt(horizonDays, 10) > 31
            }
            onClick={createLink}
          >
            Create booking link
          </Button>
        </div>
      </SettingRow>

      <SettingRow
        label="Your links"
        description="Inactive links stop accepting bookings without deleting events that were already booked."
      >
        <div className="space-y-3">
          {error && <div className="text-sm text-destructive">{error}</div>}
          {loading ? (
            <div className="text-sm text-muted-foreground">Loading links…</div>
          ) : links.length === 0 ? (
            <div className="text-sm text-muted-foreground">
              No booking links yet.
            </div>
          ) : (
            links.map((link) => (
              <BookingLinkRow
                key={link.id}
                link={link}
                onSave={saveLink}
                onDelete={deleteLink}
              />
            ))
          )}
        </div>
      </SettingRow>
    </SettingsSection>
  );
}
