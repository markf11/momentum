import { newDate } from "@/lib/date-utils";
import { sendBookingConfirmationEmail } from "@/lib/email/booking-confirmation";
import { getBookingConfirmationTemplate } from "@/lib/email/templates/booking-confirmation";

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
