import { NextRequest } from "next/server";

import { logger } from "@/lib/logger";

const LOG_SOURCE = "turnstile";
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export interface BookingCaptchaConfig {
  required: boolean;
  siteKey: string | null;
  provider: "turnstile" | null;
}

/** Returns the optional Turnstile configuration exposed to public booking pages. */
export function bookingCaptchaConfig(): BookingCaptchaConfig {
  const siteKey =
    process.env.TURNSTILE_SITE_KEY ||
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
    null;
  const enabled = Boolean(siteKey && process.env.TURNSTILE_SECRET);
  return {
    required: enabled,
    siteKey: enabled ? siteKey : null,
    provider: enabled ? "turnstile" : null,
  };
}

function expectedHostnames(): Set<string> {
  return new Set(
    (process.env.TURNSTILE_HOSTNAMES ?? "")
      .split(",")
      .map((hostname) => hostname.trim())
      .filter(Boolean)
  );
}

/**
 * Verifies a Cloudflare Turnstile token when CAPTCHA is configured. If no
 * CAPTCHA is configured, verification passes so self-hosted installs keep the
 * existing rate-limit-only behavior. A configured CAPTCHA fails closed unless
 * the token, action, and frontend hostname all match.
 */
export async function verifyBookingCaptcha(
  token: unknown,
  request: NextRequest
): Promise<boolean> {
  const config = bookingCaptchaConfig();
  if (!config.required) return true;
  const hostnames = expectedHostnames();
  if (
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > 2048 ||
    hostnames.size === 0
  ) {
    return false;
  }

  try {
    const forwardedFor = request.headers.get("x-forwarded-for");
    const remoteIp =
      forwardedFor?.split(",")[0]?.trim() ||
      request.headers.get("x-real-ip")?.trim() ||
      undefined;
    const body = new URLSearchParams({
      secret: process.env.TURNSTILE_SECRET as string,
      response: token,
    });
    if (remoteIp) body.set("remoteip", remoteIp);
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return false;
    const result = (await response.json()) as {
      success?: boolean;
      action?: string;
      hostname?: string;
    };
    return (
      result.success === true &&
      result.action === "booking" &&
      result.hostname !== undefined &&
      hostnames.has(result.hostname)
    );
  } catch (error) {
    logger.error(
      "Turnstile verification failed",
      { error: error instanceof Error ? error.message : String(error) },
      LOG_SOURCE
    );
    return false;
  }
}
