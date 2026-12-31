import { NextRequest, NextResponse } from "next/server";

import { createHmac } from "crypto";

import { newDate } from "@/lib/date-utils";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { clientIpFromProxyHeaders } from "@/lib/proxy-headers";

const LOG_SOURCE = "rate-limit";

export const PUBLIC_BOOKING_RATE_LIMITS = {
  availability: { limit: 60, windowMs: 60_000 },
  create: { limit: 10, windowMs: 10 * 60_000 },
  manageRead: { limit: 60, windowMs: 60_000 },
  manageWrite: { limit: 20, windowMs: 10 * 60_000 },
} as const;

export type PublicBookingRateLimitAction =
  keyof typeof PUBLIC_BOOKING_RATE_LIMITS;

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * Extracts the trusted client IP for rate limiting. Forwarded headers are
 * ignored unless TRUST_PROXY_HEADERS is enabled; otherwise clients share the
 * safe aggregate "unknown" bucket rather than being trusted to name themselves.
 */
export function clientIpForRateLimit(request: NextRequest): string {
  return clientIpFromProxyHeaders(request) || "unknown";
}

function rateLimitKey(scope: string, clientIp: string): string {
  const digest = createHmac(
    "sha256",
    process.env.NEXTAUTH_SECRET || "momentum-rate-limit"
  )
    .update(`${scope}\n${clientIp}`)
    .digest("hex");
  return `${scope}:${digest}`;
}

/** Atomically consumes one fixed-window rate-limit token in PostgreSQL. */
export async function consumeRateLimit({
  key,
  limit,
  windowMs,
}: {
  key: string;
  limit: number;
  windowMs: number;
}): Promise<RateLimitResult> {
  const now = newDate();
  const resetAt = newDate(now.getTime() + windowMs);
  const rows = await prisma.$queryRaw<
    { count: number; resetAt: Date }[]
  >`INSERT INTO "RateLimitBucket" ("key", "count", "resetAt", "createdAt", "updatedAt")
    VALUES (${key}, 1, ${resetAt}, now(), now())
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now} THEN 1
        ELSE "RateLimitBucket"."count" + 1
      END,
      "resetAt" = CASE
        WHEN "RateLimitBucket"."resetAt" <= ${now} THEN ${resetAt}
        ELSE "RateLimitBucket"."resetAt"
      END,
      "updatedAt" = now()
    RETURNING "count", "resetAt"`;
  const row = rows[0];
  if (!row) throw new Error("Rate-limit counter did not return a row");
  const allowed = row.count <= limit;
  return {
    allowed,
    retryAfterSeconds: allowed
      ? 0
      : Math.max(1, Math.ceil((row.resetAt.getTime() - now.getTime()) / 1000)),
  };
}

/**
 * Enforces a public booking rate limit for one client IP. Deployments behind a
 * reverse proxy must enable TRUST_PROXY_HEADERS only when that proxy
 * overwrites X-Forwarded-For or X-Real-IP with the real client address.
 */
export async function enforcePublicBookingRateLimit(
  request: NextRequest,
  action: PublicBookingRateLimitAction
): Promise<NextResponse | null> {
  const config = PUBLIC_BOOKING_RATE_LIMITS[action];
  const scope = `public-booking-${action}`;
  const result = await consumeRateLimit({
    key: rateLimitKey(scope, clientIpForRateLimit(request)),
    limit: config.limit,
    windowMs: config.windowMs,
  });
  if (result.allowed) return null;

  logger.warn("Public booking rate limit exceeded", { scope }, LOG_SOURCE);
  return NextResponse.json(
    { error: "Too many requests. Please try again later." },
    {
      status: 429,
      headers: { "Retry-After": String(result.retryAfterSeconds) },
    }
  );
}
