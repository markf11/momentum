import { formatInTimeZone } from "@/lib/date-utils";
import { logger } from "@/lib/logger";

import { getBookingConfirmationTemplate } from "./templates/booking-confirmation";

const LOG_SOURCE = "BookingConfirmationEmail";

interface SendBookingConfirmationEmailProps {
  guestName: string;
  guestEmail: string;
  title: string;
  start: Date;
  timeZone: string;
  manageUrl: string;
}

/**
 * Sends an optional booking confirmation email. Returns false instead of
 * throwing when email is not configured or the provider rejects the send.
 */
export async function sendBookingConfirmationEmail({
  guestName,
  guestEmail,
  title,
  start,
  timeZone,
  manageUrl,
}: SendBookingConfirmationEmailProps): Promise<boolean> {
  try {
    if (!process.env.RESEND_API_KEY) {
      logger.info(
        "Booking confirmation email skipped because RESEND_API_KEY is not configured",
        { guestEmail },
        LOG_SOURCE
      );
      return false;
    }
    const formattedStart = formatInTimeZone(
      start,
      timeZone || "UTC",
      "EEEE, MMMM d, yyyy 'at' h:mm a zzz"
    );
    const html = getBookingConfirmationTemplate({
      guestName,
      title,
      formattedStart,
      manageUrl,
    });
    // Keep the import inside the try so a missing RESEND_API_KEY makes email
    // optional instead of breaking the booking route at module load time.
    const { EmailService } = await import("./email-service.open");
    await EmailService.sendEmail({
      from: EmailService.formatSender("Momentum"),
      to: guestEmail,
      subject: `Booking confirmed: ${title.replace(/[\r\n]+/g, " ")}`,
      html,
      text: `Your booking for ${title} is confirmed for ${formattedStart}. Manage it here: ${manageUrl}`,
    });
    return true;
  } catch (error) {
    logger.error(
      "Failed to send booking confirmation email",
      {
        error: error instanceof Error ? error.message : "Unknown error",
        guestEmail,
      },
      LOG_SOURCE
    );
    return false;
  }
}
