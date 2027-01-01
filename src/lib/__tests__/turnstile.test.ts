import { NextRequest } from "next/server";

import { bookingCaptchaConfig, verifyBookingCaptcha } from "@/lib/turnstile";

jest.mock("@/lib/logger", () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn() },
}));

const originalEnv = { ...process.env };
const originalFetch = global.fetch;

function requestWithIp(ip?: string): NextRequest {
  return {
    headers: {
      get: (name: string) => (name === "x-forwarded-for" ? (ip ?? null) : null),
    },
  } as NextRequest;
}

beforeEach(() => {
  process.env = { ...originalEnv };
  delete process.env.TURNSTILE_SITE_KEY;
  delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  delete process.env.TURNSTILE_SECRET;
  delete process.env.TURNSTILE_HOSTNAMES;
  delete process.env.TRUST_PROXY_HEADERS;
  global.fetch = jest.fn();
});

afterAll(() => {
  process.env = originalEnv;
  global.fetch = originalFetch;
});

describe("booking Turnstile verification", () => {
  it("passes without a token when CAPTCHA is not configured", async () => {
    await expect(
      verifyBookingCaptcha(undefined, requestWithIp())
    ).resolves.toBe(true);
    expect(bookingCaptchaConfig()).toEqual({
      required: false,
      siteKey: null,
      provider: null,
    });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("verifies the token, booking action, hostname, and client IP", async () => {
    process.env.TURNSTILE_SITE_KEY = "site-key";
    process.env.TURNSTILE_SECRET = "secret";
    process.env.TURNSTILE_HOSTNAMES = "book.example.com";
    process.env.TRUST_PROXY_HEADERS = "true";
    jest.mocked(global.fetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        action: "booking",
        hostname: "book.example.com",
      }),
    } as Response);

    await expect(
      verifyBookingCaptcha("token", requestWithIp("198.51.100.10, 10.0.0.1"))
    ).resolves.toBe(true);

    const [url, init] = jest.mocked(global.fetch).mock.calls[0];
    expect(url).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify"
    );
    expect(init?.method).toBe("POST");
    expect((init?.body as URLSearchParams).get("secret")).toBe("secret");
    expect((init?.body as URLSearchParams).get("response")).toBe("token");
    expect((init?.body as URLSearchParams).get("remoteip")).toBe(
      "198.51.100.10"
    );
  });

  it("omits the client IP when proxy headers are not trusted", async () => {
    process.env.TURNSTILE_SITE_KEY = "site-key";
    process.env.TURNSTILE_SECRET = "secret";
    process.env.TURNSTILE_HOSTNAMES = "book.example.com";
    jest.mocked(global.fetch).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        action: "booking",
        hostname: "book.example.com",
      }),
    } as Response);

    await expect(
      verifyBookingCaptcha("token", requestWithIp("198.51.100.10"))
    ).resolves.toBe(true);

    const [, init] = jest.mocked(global.fetch).mock.calls[0];
    expect((init?.body as URLSearchParams).get("remoteip")).toBeNull();
  });

  it.each([
    [{ success: false, action: "booking", hostname: "book.example.com" }],
    [{ success: true, action: "login", hostname: "book.example.com" }],
    [{ success: true, action: "booking", hostname: "other.example.com" }],
  ])("rejects non-matching siteverify result %o", async (result) => {
    process.env.TURNSTILE_SITE_KEY = "site-key";
    process.env.TURNSTILE_SECRET = "secret";
    process.env.TURNSTILE_HOSTNAMES = "book.example.com";
    jest.mocked(global.fetch).mockResolvedValue({
      ok: true,
      json: async () => result,
    } as Response);

    await expect(verifyBookingCaptcha("token", requestWithIp())).resolves.toBe(
      false
    );
  });

  it("fails closed when hostnames are missing for a configured widget", async () => {
    process.env.TURNSTILE_SITE_KEY = "site-key";
    process.env.TURNSTILE_SECRET = "secret";

    await expect(verifyBookingCaptcha("token", requestWithIp())).resolves.toBe(
      false
    );
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
