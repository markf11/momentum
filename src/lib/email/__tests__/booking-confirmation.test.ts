import { newDate } from "@/lib/date-utils";
import {
  sendBookingCancellationEmail,
  sendBookingConfirmationEmail,
} from "@/lib/email/booking-confirmation";
import {
  getBookingCancellationTemplate,
  getBookingConfirmationTemplate,
  getBookingRescheduledTemplate,
  getHostBookingCreatedTemplate,
} from "@/lib/email/templates/booking-confirmation";

jest.mock("@/lib/logger", () => ({
  logger: { info: jest.fn(), error: jest.fn() },
}));

describe("booking confirmation email", () => {
  it("escapes guest-controlled HTML in the template", () => {
    const html = getBookingConfirmationTemplate({
      guestName: '<img src=x onerror="alert(1)">',
      title: '<script>alert("x")</script>',
      formattedStart: "Monday, March 8, 2027 at 9:00 AM EST",
      manageUrl: "http://localhost/booking/token",
    });

    expect(html).not.toContain('<img src=x onerror="alert(1)">');
    expect(html).not.toContain('<script>alert("x")</script>');
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
  });

  it("escapes guest-controlled HTML in lifecycle templates", () => {
    const input = {
      guestName: "<b>Guest</b>",
      title: "<em>Call</em>",
      formattedStart: "Monday, March 8, 2027 at 9:00 AM EST",
      manageUrl: "http://localhost/booking/token",
    };

    const rescheduled = getBookingRescheduledTemplate(input);
    const cancelled = getBookingCancellationTemplate(input);

    expect(rescheduled).toContain("Booking rescheduled");
    expect(rescheduled).toContain("&lt;b&gt;Guest&lt;/b&gt;");
    expect(rescheduled).toContain(input.manageUrl);
    expect(cancelled).toContain("Booking cancelled");
    expect(cancelled).toContain("&lt;em&gt;Call&lt;/em&gt;");
    expect(cancelled).not.toContain("<em>Call</em>");
  });

  it("escapes guest-controlled HTML in host notification templates", () => {
    const html = getHostBookingCreatedTemplate({
      guestName: "<b>Guest</b>",
      guestEmail: "guest+<script>@example.com",
      title: "<em>Call</em>",
      formattedStart: "Monday, March 8, 2027 at 9:00 AM EST",
      note: '<img src=x onerror="alert(1)">',
    });

    expect(html).toContain("New booking");
    expect(html).toContain("&lt;b&gt;Guest&lt;/b&gt;");
    expect(html).toContain("guest+&lt;script&gt;@example.com");
    expect(html).toContain("&lt;em&gt;Call&lt;/em&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
    expect(html).not.toContain('<img src=x onerror="alert(1)">');
  });

  it("returns false instead of throwing when email preparation fails", async () => {
    await expect(
      sendBookingCancellationEmail({
        guestName: "Guest",
        guestEmail: "guest@example.com",
        title: "Intro call",
        start: newDate("2027-03-08T14:00:00Z"),
        timeZone: "Not/AZone",
      })
    ).resolves.toBe(false);
  });

  it("returns false without throwing when Resend is not configured", async () => {
    const original = process.env.RESEND_API_KEY;
    delete process.env.RESEND_API_KEY;

    await expect(
      sendBookingConfirmationEmail({
        guestName: "Guest",
        guestEmail: "guest@example.com",
        title: "Intro call",
        start: newDate("2027-03-08T14:00:00Z"),
        timeZone: "UTC",
        manageUrl: "http://localhost/booking/token",
      })
    ).resolves.toBe(false);

    if (original === undefined) {
      delete process.env.RESEND_API_KEY;
    } else {
      process.env.RESEND_API_KEY = original;
    }
  });
});
