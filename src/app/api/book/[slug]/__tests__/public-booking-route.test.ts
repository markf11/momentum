import { availabilityForBookingLink } from "@/lib/booking-availability";
import {
  sendBookingConfirmationEmail,
  sendHostBookingCreatedEmail,
} from "@/lib/email/booking-confirmation";
import { ensureLocalCalendar } from "@/lib/local-calendar";
import { prisma } from "@/lib/prisma";
import { enforcePublicBookingRateLimit } from "@/lib/rate-limit";
import { requestReplan } from "@/lib/replan-coordinator";
import { bookingCaptchaConfig, verifyBookingCaptcha } from "@/lib/turnstile";

jest.mock("@/lib/booking-availability", () => ({
  availabilityForBookingLink: jest.fn(),
}));
jest.mock("@/lib/email/booking-confirmation", () => ({
  sendBookingConfirmationEmail: jest.fn(),
  sendHostBookingCreatedEmail: jest.fn(),
}));
jest.mock("@/lib/local-calendar", () => ({ ensureLocalCalendar: jest.fn() }));
jest.mock("@/lib/rate-limit", () => ({
  enforcePublicBookingRateLimit: jest.fn(),
}));
jest.mock("@/lib/replan-coordinator", () => ({ requestReplan: jest.fn() }));
jest.mock("@/lib/turnstile", () => ({
  bookingCaptchaConfig: jest.fn(),
  verifyBookingCaptcha: jest.fn(),
}));

const tx = {
  $executeRaw: jest.fn(),
  calendarEvent: { create: jest.fn() },
  booking: { create: jest.fn(), findMany: jest.fn() },
};

jest.mock("@/lib/prisma", () => ({
  prisma: {
    bookingLink: { findFirst: jest.fn() },
    userSettings: { findUnique: jest.fn() },
    user: { findUnique: jest.fn() },
    notificationSettings: { findUnique: jest.fn() },
    $transaction: jest.fn(),
  },
}));

const mockFindFirst = jest.mocked(prisma.bookingLink.findFirst);
const mockFindUserSettings = jest.mocked(prisma.userSettings.findUnique);
const mockFindUser = jest.mocked(prisma.user.findUnique);
const mockFindNotificationSettings = jest.mocked(
  prisma.notificationSettings.findUnique
);
const mockTransaction = jest.mocked(prisma.$transaction);
const mockAvailability = jest.mocked(availabilityForBookingLink);
const mockEnsureLocalCalendar = jest.mocked(ensureLocalCalendar);
const mockRateLimit = jest.mocked(enforcePublicBookingRateLimit);
const mockRequestReplan = jest.mocked(requestReplan);
const mockSendEmail = jest.mocked(sendBookingConfirmationEmail);
const mockHostEmail = jest.mocked(sendHostBookingCreatedEmail);
const mockCaptchaConfig = jest.mocked(bookingCaptchaConfig);
const mockVerifyCaptcha = jest.mocked(verifyBookingCaptcha);

const link = {
  id: "link-1",
  userId: "user-1",
  title: "Intro call",
  durationMinutes: 30,
  horizonDays: 14,
  bufferBeforeMinutes: 15,
  bufferAfterMinutes: 10,
  active: true,
  workSchedule: null,
};

function jsonRequest(body: unknown) {
  return {
    json: async () => body,
    url: "http://localhost/api/book/slug-1",
  } as never;
}

function assertResponse<T>(response: T | undefined): T {
  if (response == null) throw new Error("expected a route response");
  return response;
}

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });

beforeEach(() => {
  jest.clearAllMocks();
  mockRateLimit.mockResolvedValue(null as never);
  mockFindFirst.mockResolvedValue(link as never);
  mockAvailability.mockResolvedValue([
    {
      start: new Date("2027-03-08T14:00:00Z"),
      end: new Date("2027-03-08T14:30:00Z"),
    },
  ] as never);
  mockEnsureLocalCalendar.mockResolvedValue({ id: "feed-1" } as never);
  mockFindUserSettings.mockResolvedValue({
    timeZone: "America/New_York",
  } as never);
  mockSendEmail.mockResolvedValue(true as never);
  mockHostEmail.mockResolvedValue(true as never);
  mockCaptchaConfig.mockReturnValue({
    required: false,
    siteKey: null,
    provider: null,
  });
  mockVerifyCaptcha.mockResolvedValue(true as never);
  mockFindUser.mockResolvedValue({ email: "host@example.com" } as never);
  mockFindNotificationSettings.mockResolvedValue({
    emailNotifications: true,
    eventInvites: true,
    eventUpdates: true,
    eventCancellations: true,
  } as never);
  tx.$executeRaw.mockResolvedValue(1 as never);
  tx.booking.findMany.mockResolvedValue([] as never);
  tx.calendarEvent.create.mockResolvedValue({ id: "event-1" } as never);
  tx.booking.create.mockResolvedValue({
    id: "booking-1",
    start: new Date("2027-03-08T14:00:00Z"),
    end: new Date("2027-03-08T14:30:00Z"),
  } as never);
  mockTransaction.mockImplementation((async (callback: unknown) =>
    (callback as (transaction: typeof tx) => unknown)(tx)) as never);
});

describe("public booking route", () => {
  it("books an available slot without requiring a note", async () => {
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(
        jsonRequest({
          start: "2027-03-08T14:00:00.000Z",
          guestName: "Guest",
          guestEmail: "guest@example.com",
        }),
        params("slug-1")
      )
    );

    expect(response.status).toBe(201);
    expect(tx.calendarEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        feedId: "feed-1",
        transparency: "opaque",
        travelBeforeMinutes: 15,
        travelAfterMinutes: 10,
        start: new Date("2027-03-08T14:00:00Z"),
        end: new Date("2027-03-08T14:30:00Z"),
      }),
    });
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.booking.findMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        eventId: { not: null },
      }),
      select: expect.objectContaining({
        start: true,
        end: true,
      }),
    });
    expect(tx.booking.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        linkId: "link-1",
        guestName: "Guest",
        guestEmail: "guest@example.com",
        note: null,
        eventId: "event-1",
        manageToken: expect.any(String),
      }),
    });
    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        guestEmail: "guest@example.com",
        timeZone: "America/New_York",
        manageUrl: expect.stringContaining("/booking/"),
      })
    );
    expect(mockHostEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        hostEmail: "host@example.com",
        guestEmail: "guest@example.com",
        timeZone: "America/New_York",
        note: null,
      })
    );
    expect(mockRequestReplan).toHaveBeenCalledWith("user-1");
  });

  it("does not send the host creation email when event invites are disabled", async () => {
    mockFindNotificationSettings.mockResolvedValueOnce({
      emailNotifications: true,
      eventInvites: false,
      eventUpdates: true,
      eventCancellations: true,
    } as never);
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(
        jsonRequest({
          start: "2027-03-08T14:00:00.000Z",
          guestName: "Guest",
          guestEmail: "guest@example.com",
        }),
        params("slug-1")
      )
    );

    expect(response.status).toBe(201);
    expect(mockHostEmail).not.toHaveBeenCalled();
    expect(mockSendEmail).toHaveBeenCalled();
  });

  it("rejects a concurrent overlapping booking inside the transaction", async () => {
    tx.booking.findMany.mockResolvedValueOnce([
      {
        start: new Date("2027-03-08T14:30:00Z"),
        end: new Date("2027-03-08T15:00:00Z"),
        event: { travelBeforeMinutes: 0, travelAfterMinutes: 0 },
      },
    ] as never);
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(
        jsonRequest({
          guestName: "Guest",
          guestEmail: "guest@example.com",
          start: "2027-03-08T14:00:00Z",
        }),
        params("slug-1")
      )
    );

    expect(response.status).toBe(409);
    expect(tx.calendarEvent.create).not.toHaveBeenCalled();
    expect(tx.booking.create).not.toHaveBeenCalled();
  });

  it("rejects booking creation when CAPTCHA verification fails", async () => {
    mockVerifyCaptcha.mockResolvedValueOnce(false as never);
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(
        jsonRequest({
          start: "2027-03-08T14:00:00.000Z",
          guestName: "Guest",
          guestEmail: "guest@example.com",
          captchaToken: "bad-token",
        }),
        params("slug-1")
      )
    );

    expect(response.status).toBe(403);
    expect(mockVerifyCaptcha).toHaveBeenCalledWith(
      "bad-token",
      expect.anything()
    );
    expect(mockFindFirst).not.toHaveBeenCalled();
    expect(mockAvailability).not.toHaveBeenCalled();
    expect(tx.calendarEvent.create).not.toHaveBeenCalled();
  });

  it("includes public CAPTCHA configuration in availability responses", async () => {
    mockCaptchaConfig.mockReturnValueOnce({
      required: true,
      siteKey: "site-key",
      provider: "turnstile",
    });
    const { GET } = await import("../route");

    const response = assertResponse(
      await GET(jsonRequest({}), params("slug-1"))
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.captcha).toEqual({
      required: true,
      siteKey: "site-key",
      provider: "turnstile",
    });
  });

  it("rejects rate-limited booking creation before loading the link", async () => {
    mockRateLimit.mockResolvedValueOnce({ status: 429 } as never);
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(
        jsonRequest({
          start: "2027-03-08T14:00:00.000Z",
          guestName: "Guest",
          guestEmail: "guest@example.com",
        }),
        params("slug-1")
      )
    );

    expect(response.status).toBe(429);
    expect(mockRateLimit).toHaveBeenCalledWith(expect.anything(), "create");
    expect(mockFindFirst).not.toHaveBeenCalled();
  });

  it("rejects a slot that is not currently available", async () => {
    const { POST } = await import("../route");

    const response = assertResponse(
      await POST(
        jsonRequest({
          start: "2027-03-08T15:00:00.000Z",
          guestName: "Guest",
          guestEmail: "guest@example.com",
        }),
        params("slug-1")
      )
    );

    expect(response.status).toBe(409);
    expect(mockTransaction).not.toHaveBeenCalled();
  });
});
