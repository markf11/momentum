"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import Link from "next/link";
import { useParams } from "next/navigation";
import Script from "next/script";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { newDate } from "@/lib/date-utils";

import { PublicBookingSlot } from "@/types/booking";

type AvailabilityResponse = {
  link: {
    title: string;
    durationMinutes: number;
    horizonDays: number;
  };
  slots: PublicBookingSlot[];
  captcha?: {
    required: boolean;
    siteKey: string | null;
    provider: "turnstile" | null;
  };
};

type TurnstileApi = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    }
  ) => string;
  reset: (widgetId?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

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

/** Public guest-facing booking page for one active booking link. */
export default function PublicBookingPage() {
  const params = useParams<{ slug: string }>();
  const slug = params.slug;
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<PublicBookingSlot | null>(
    null
  );
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    start: string;
    end: string;
    title: string;
    managePath?: string;
    emailSent?: boolean;
  } | null>(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const captchaContainerRef = useRef<HTMLDivElement>(null);
  const captchaWidgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/book/${slug}`)
      .then(async (response) => {
        if (!response.ok) throw new Error("Booking link not found");
        return response.json();
      })
      .then((data) => {
        if (!cancelled) setAvailability(data);
      })
      .catch(() => {
        if (!cancelled) setLoadError("This booking link is unavailable.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  const captcha = availability?.captcha;
  const renderCaptcha = useCallback(() => {
    const container = captchaContainerRef.current;
    if (
      !captcha?.required ||
      !captcha.siteKey ||
      !container ||
      container.childElementCount > 0 ||
      !window.turnstile
    ) {
      return;
    }
    captchaWidgetIdRef.current = window.turnstile.render(container, {
      sitekey: captcha.siteKey,
      action: "booking",
      callback: setCaptchaToken,
      "expired-callback": () => setCaptchaToken(null),
      "error-callback": () => setCaptchaToken(null),
    });
  }, [captcha?.required, captcha?.siteKey]);

  useEffect(() => {
    renderCaptcha();
  }, [renderCaptcha]);

  const resetCaptcha = () => {
    setCaptchaToken(null);
    if (window.turnstile && captchaWidgetIdRef.current) {
      window.turnstile.reset(captchaWidgetIdRef.current);
    }
  };

  const groupedSlots = useMemo(() => {
    const groups = new Map<string, PublicBookingSlot[]>();
    for (const slot of availability?.slots ?? []) {
      const day = formatDay(slot.start);
      groups.set(day, [...(groups.get(day) ?? []), slot]);
    }
    return [...groups.entries()];
  }, [availability]);

  const submitBooking = async () => {
    if (!selectedSlot || !guestName.trim() || !guestEmail.trim()) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const response = await fetch(`/api/book/${slug}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          start: selectedSlot.start,
          guestName: guestName.trim(),
          guestEmail: guestEmail.trim(),
          note,
          captchaToken,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || "Could not book this slot");
      }
      setConfirmed(data.booking);
    } catch (error) {
      setSubmitError(
        error instanceof Error ? error.message : "Could not book this slot"
      );
    } finally {
      resetCaptcha();
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <p className="text-muted-foreground">Loading booking link…</p>
      </main>
    );
  }

  if (loadError || !availability) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Booking unavailable</CardTitle>
            <CardDescription>
              {loadError || "This booking link is unavailable."}
            </CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  if (confirmed) {
    return (
      <main className="flex min-h-screen items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>Booking confirmed</CardTitle>
            <CardDescription>{confirmed.title}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="font-medium">
              {formatDay(confirmed.start)} at {formatTime(confirmed.start)}
            </p>
            <p className="text-sm text-muted-foreground">
              The host can see this booking on their Momentum calendar.
            </p>
            <p className="text-sm text-muted-foreground">
              {confirmed.emailSent
                ? "A confirmation email with a management link has been sent."
                : "Save the management link if you need to cancel or reschedule."}
            </p>
            {confirmed.managePath && (
              <Button asChild className="mt-2">
                <Link href={confirmed.managePath}>Manage booking</Link>
              </Button>
            )}
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-5xl p-4 py-8 md:p-8">
      {captcha?.required && (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onReady={renderCaptcha}
        />
      )}
      <Card>
        <CardHeader>
          <CardTitle>{availability.link.title}</CardTitle>
          <CardDescription>
            {availability.link.durationMinutes} minutes · Times are shown in
            your local timezone
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6 md:grid-cols-[1fr_320px]">
          <div className="space-y-5">
            {groupedSlots.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No open slots are currently available.
              </p>
            ) : (
              groupedSlots.map(([day, slots]) => (
                <div key={day}>
                  <h2 className="mb-2 text-sm font-medium">{day}</h2>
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
          </div>

          <div className="space-y-4 rounded-md border p-4">
            <div>
              <h2 className="font-medium">Your details</h2>
              <p className="text-sm text-muted-foreground">
                {selectedSlot
                  ? `${formatDay(selectedSlot.start)} at ${formatTime(selectedSlot.start)}`
                  : "Choose a time first"}
              </p>
            </div>
            <div>
              <Label htmlFor="guest-name">Name</Label>
              <Input
                id="guest-name"
                value={guestName}
                onChange={(event) => setGuestName(event.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="guest-email">Email</Label>
              <Input
                id="guest-email"
                type="email"
                value={guestEmail}
                onChange={(event) => setGuestEmail(event.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="guest-note">Note</Label>
              <Textarea
                id="guest-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className="mt-1"
                rows={4}
              />
            </div>
            {captcha?.required && (
              <div>
                <Label>Verification</Label>
                <div ref={captchaContainerRef} className="mt-2 min-h-[65px]" />
                {!captchaToken && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Complete the verification before booking.
                  </p>
                )}
              </div>
            )}
            {submitError && (
              <div className="text-sm text-destructive">{submitError}</div>
            )}
            <Button
              type="button"
              className="w-full"
              disabled={
                !selectedSlot ||
                !guestName.trim() ||
                !guestEmail.trim() ||
                (captcha?.required === true && !captchaToken) ||
                submitting
              }
              onClick={submitBooking}
            >
              {submitting ? "Booking…" : "Confirm booking"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </main>
  );
}
