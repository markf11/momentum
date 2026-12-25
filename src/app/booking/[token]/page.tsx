"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { useParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { newDate } from "@/lib/date-utils";

import { PublicBookingSlot } from "@/types/booking";

type ManagedBooking = {
  id: string;
  title: string;
  guestName: string;
  start: string;
  end: string;
  active: boolean;
};

type ManageResponse = {
  booking: ManagedBooking;
  slots: PublicBookingSlot[];
};

function formatDay(iso: string): string {
  return newDate(iso).toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function formatTime(iso: string): string {
  return newDate(iso).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Public guest page for cancelling or rescheduling one booking. */
export default function ManageBookingPage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [details, setDetails] = useState<ManageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<PublicBookingSlot | null>(
    null
  );
  const [acting, setActing] = useState<"cancel" | "reschedule" | null>(null);

  const load = useCallback(async () => {
    const response = await fetch(`/api/booking/${token}`);
    if (!response.ok) throw new Error("Booking not found");
    setDetails(await response.json());
  }, [token]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    load()
      .catch(() => {
        if (!cancelled)
          setLoadError("This booking management link is unavailable.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const groupedSlots = useMemo(() => {
    const groups = new Map<string, PublicBookingSlot[]>();
    for (const slot of details?.slots ?? []) {
      const day = formatDay(slot.start);
      groups.set(day, [...(groups.get(day) ?? []), slot]);
    }
    return [...groups.entries()];
  }, [details]);

  const cancelBooking = async () => {
    if (!window.confirm("Cancel this booking?")) return;
    setActing("cancel");
    setActionError(null);
    setActionMessage(null);
    try {
      const response = await fetch(`/api/booking/${token}`, {
        method: "DELETE",
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "Could not cancel");
      setActionMessage("Booking cancelled.");
      setSelectedSlot(null);
      await load();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Could not cancel booking"
      );
    } finally {
      setActing(null);
    }
  };

  const rescheduleBooking = async () => {
    if (!selectedSlot) return;
    setActing("reschedule");
    setActionError(null);
    setActionMessage(null);
    try {
      const response = await fetch(`/api/booking/${token}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start: selectedSlot.start }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "Could not reschedule");
      setActionMessage("Booking rescheduled.");
      setSelectedSlot(null);
      await load();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Could not reschedule booking"
      );
    } finally {
      setActing(null);
    }
  };

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <p className="text-muted-foreground">Loading booking…</p>
      </main>
    );
  }

  if (loadError || !details) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Booking unavailable</CardTitle>
            <CardDescription>
              {loadError || "This booking management link is unavailable."}
            </CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  const { booking } = details;

  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl p-4 py-8 md:p-8">
      <Card>
        <CardHeader>
          <CardTitle>{booking.title}</CardTitle>
          <CardDescription>
            {booking.active
              ? "Manage your booking"
              : "This booking is cancelled"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div>
            <div className="text-sm text-muted-foreground">Current time</div>
            <div className="font-medium">
              {formatDay(booking.start)} at {formatTime(booking.start)}
            </div>
          </div>

          {actionError && (
            <div className="text-sm text-destructive">{actionError}</div>
          )}
          {actionMessage && (
            <div className="text-sm text-green-700 dark:text-green-400">
              {actionMessage}
            </div>
          )}

          {booking.active ? (
            <>
              <div>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={acting !== null}
                  onClick={cancelBooking}
                >
                  {acting === "cancel" ? "Cancelling…" : "Cancel booking"}
                </Button>
              </div>

              <div className="space-y-4 border-t pt-5">
                <div>
                  <h2 className="font-medium">Reschedule</h2>
                  <p className="text-sm text-muted-foreground">
                    Choose another open time. Times are shown in your local
                    timezone.
                  </p>
                </div>
                {groupedSlots.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No open slots are currently available.
                  </p>
                ) : (
                  groupedSlots.map(([day, slots]) => (
                    <div key={day}>
                      <h3 className="mb-2 text-sm font-medium">{day}</h3>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                        {slots.map((slot) => (
                          <Button
                            key={slot.start}
                            type="button"
                            variant={
                              selectedSlot?.start === slot.start
                                ? "default"
                                : "outline"
                            }
                            onClick={() => setSelectedSlot(slot)}
                          >
                            {formatTime(slot.start)}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ))
                )}
                <Button
                  type="button"
                  disabled={!selectedSlot || acting !== null}
                  onClick={rescheduleBooking}
                >
                  {acting === "reschedule"
                    ? "Rescheduling…"
                    : "Confirm new time"}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              The host can see that this time has been released.
            </p>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
