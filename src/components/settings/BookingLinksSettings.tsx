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

function validBufferInput(value: string): boolean {
  if (!value.trim()) return false;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 240;
}

function BookingLinkRow({ link, onSave, onDelete }: LinkRowProps) {
  const [copied, setCopied] = useState(false);
  const [bufferBefore, setBufferBefore] = useState(
    String(link.bufferBeforeMinutes)
  );
  const [bufferAfter, setBufferAfter] = useState(
    String(link.bufferAfterMinutes)
  );

  useEffect(() => {
    setBufferBefore(String(link.bufferBeforeMinutes));
    setBufferAfter(String(link.bufferAfterMinutes));
  }, [link.bufferBeforeMinutes, link.bufferAfterMinutes]);

  const buffersValid =
    validBufferInput(bufferBefore) && validBufferInput(bufferAfter);
  const buffersDirty =
    Number(bufferBefore) !== link.bufferBeforeMinutes ||
    Number(bufferAfter) !== link.bufferAfterMinutes;

  return (
    <div className="space-y-3 rounded-md border p-3">
      <div className="flex flex-col gap-2 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <div className="font-medium">{link.title}</div>
          <div className="truncate text-sm text-muted-foreground">
            /book/{link.slug} · {link.durationMinutes} min · {link.horizonDays}{" "}
            days
            {link.workSchedule ? ` · ${link.workSchedule.name}` : ""}
            {link.bufferBeforeMinutes || link.bufferAfterMinutes
              ? ` · buffer ${link.bufferBeforeMinutes}m before / ${link.bufferAfterMinutes}m after`
              : ""}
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
      <div className="flex flex-col gap-2 md:flex-row md:items-end">
        <div className="md:w-40">
          <Label htmlFor={`booking-buffer-before-${link.id}`}>
            Buffer before (minutes)
          </Label>
          <Input
            id={`booking-buffer-before-${link.id}`}
            type="number"
            min="0"
            max="240"
            value={bufferBefore}
            onChange={(event) => setBufferBefore(event.target.value)}
            className="mt-1"
          />
        </div>
        <div className="md:w-40">
          <Label htmlFor={`booking-buffer-after-${link.id}`}>
            Buffer after (minutes)
          </Label>
          <Input
            id={`booking-buffer-after-${link.id}`}
            type="number"
            min="0"
            max="240"
            value={bufferAfter}
            onChange={(event) => setBufferAfter(event.target.value)}
            className="mt-1"
          />
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!buffersValid || !buffersDirty}
          onClick={() =>
            onSave(link.id, {
              bufferBeforeMinutes: Number(bufferBefore),
              bufferAfterMinutes: Number(bufferAfter),
            })
          }
        >
          Save buffers
        </Button>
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
  const [bufferBeforeMinutes, setBufferBeforeMinutes] = useState("0");
  const [bufferAfterMinutes, setBufferAfterMinutes] = useState("0");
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
        bufferBeforeMinutes: parseInt(bufferBeforeMinutes, 10),
        bufferAfterMinutes: parseInt(bufferAfterMinutes, 10),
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
        "Delete this booking link? Its active bookings will be cancelled, their calendar events removed, and guests notified when email is configured."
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
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <Label htmlFor="booking-buffer-before">
                Buffer before (minutes)
              </Label>
              <Input
                id="booking-buffer-before"
                type="number"
                min="0"
                max="240"
                value={bufferBeforeMinutes}
                onChange={(event) => setBufferBeforeMinutes(event.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="booking-buffer-after">
                Buffer after (minutes)
              </Label>
              <Input
                id="booking-buffer-after"
                type="number"
                min="0"
                max="240"
                value={bufferAfterMinutes}
                onChange={(event) => setBufferAfterMinutes(event.target.value)}
                className="mt-1"
              />
            </div>
          </div>
          <Button
            type="button"
            disabled={
              !title.trim() ||
              parseInt(horizonDays, 10) < 1 ||
              parseInt(horizonDays, 10) > 31 ||
              !validBufferInput(bufferBeforeMinutes) ||
              !validBufferInput(bufferAfterMinutes)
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
