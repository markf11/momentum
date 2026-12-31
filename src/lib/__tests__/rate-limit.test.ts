import { NextRequest } from "next/server";

import { newDate } from "@/lib/date-utils";
import { prisma } from "@/lib/prisma";
import {
  clientIpForRateLimit,
  consumeRateLimit,
  enforcePublicBookingRateLimit,
} from "@/lib/rate-limit";

jest.mock("@/lib/prisma", () => ({
  prisma: { $queryRaw: jest.fn() },
}));
jest.mock("@/lib/logger", () => ({
  logger: { warn: jest.fn() },
}));

const mockQueryRaw = jest.mocked(prisma.$queryRaw);
const originalEnv = { ...process.env };

function request(headers: Record<string, string> = {}) {
  return new NextRequest("http://localhost/book/test", { headers });
}

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.TRUST_PROXY_HEADERS;
});

afterAll(() => {
  process.env = originalEnv;
});

describe("clientIpForRateLimit", () => {
  it("ignores spoofable forwarding headers by default", () => {
    expect(
      clientIpForRateLimit(
        request({
          "x-forwarded-for": "203.0.113.10",
          "x-real-ip": "198.51.100.20",
        })
      )
    ).toBe("unknown");
  });

  it("uses the first forwarded client IP when proxy headers are trusted", () => {
    process.env.TRUST_PROXY_HEADERS = "true";
    expect(
      clientIpForRateLimit(
        request({ "x-forwarded-for": "203.0.113.10, 10.0.0.1" })
      )
    ).toBe("203.0.113.10");
  });

  it("falls back to X-Real-IP and then unknown when trusted", () => {
    process.env.TRUST_PROXY_HEADERS = "true";
    expect(
      clientIpForRateLimit(request({ "x-real-ip": "198.51.100.20" }))
    ).toBe("198.51.100.20");
    expect(clientIpForRateLimit(request())).toBe("unknown");
  });
});

describe("consumeRateLimit", () => {
  it("allows requests within the fixed-window limit", async () => {
    mockQueryRaw.mockResolvedValueOnce([
      { count: 3, resetAt: newDate(Date.now() + 30_000) },
    ] as never);

    await expect(
      consumeRateLimit({ key: "test", limit: 5, windowMs: 60_000 })
    ).resolves.toEqual({ allowed: true, retryAfterSeconds: 0 });
  });

  it("rejects requests over the limit with a retry delay", async () => {
    mockQueryRaw.mockResolvedValueOnce([
      { count: 6, resetAt: newDate(Date.now() + 30_000) },
    ] as never);

    const result = await consumeRateLimit({
      key: "test",
      limit: 5,
      windowMs: 60_000,
    });

    expect(result.allowed).toBe(false);
    expect(result.retryAfterSeconds).toBeGreaterThan(0);
    expect(result.retryAfterSeconds).toBeLessThanOrEqual(30);
  });
});

describe("enforcePublicBookingRateLimit", () => {
  it("uses a hashed key and returns no response while allowed", async () => {
    process.env.TRUST_PROXY_HEADERS = "true";
    mockQueryRaw.mockResolvedValueOnce([
      { count: 1, resetAt: newDate(Date.now() + 30_000) },
    ] as never);

    const response = await enforcePublicBookingRateLimit(
      request({ "x-forwarded-for": "203.0.113.10" }),
      "availability"
    );

    expect(response).toBeNull();
    const key = mockQueryRaw.mock.calls[0]?.[1] as string;
    expect(key).toMatch(/^public-booking-availability:[a-f0-9]{64}$/);
    expect(key).not.toContain("203.0.113.10");
  });

  it("returns 429 with Retry-After when the limit is exceeded", async () => {
    mockQueryRaw.mockResolvedValueOnce([
      { count: 61, resetAt: newDate(Date.now() + 30_000) },
    ] as never);

    const response = await enforcePublicBookingRateLimit(
      request({ "x-forwarded-for": "203.0.113.10" }),
      "availability"
    );

    expect(response?.status).toBe(429);
    expect(Number(response?.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});
