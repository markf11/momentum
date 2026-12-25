import { formatInTimeZone } from "@/lib/date-utils";
import { logger } from "@/lib/logger";

import {
  getBookingCancellationTemplate,
  getBookingConfirmationTemplate,
  getBookingRescheduledTemplate,
} from "./templates/booking-confirmation";

const LOG_SOURCE = "BookingEmail";

interface BookingEmailProps {
  guestName: string;
  guestEmail: string;
  title: string;
  start: Date;
  timeZone: string;
}

interface SendBookingManageEmailProps extends BookingEmailProps {
  manageUrl: string;
}

interface SendBookingEmailProps {
  guestEmail: string;
  subject: string;
  html: string;
  text: string;
}

function subjectSafe(value: string): string {
  return value.replace(/[\r\n]+/g, " ");
}

function formattedBookingTime(start: Date, timeZone: string): string {
  return formatInTimeZone(
    start,
    timeZone || "UTC",
    "EEEE, MMMM d, yyyy 'at' h:mm a zzz"
  );
}

async function sendBookingEmail({
  guestEmail,
  subject,
  html,
  text,
}: SendBookingEmailProps): Promise<boolean> {
  try {
    if (!process.env.RESEND_API_KEY) {
      logger.info(
        "Booking email skipped because RESEND_API_KEY is not configured",
        { guestEmail, subject },
        LOG_SOURCE
      );
      return false;
    }
    // Keep the import inside the try so a missing RESEND_API_KEY makes email
    // optional instead of breaking the booking route at module load time.
    const { EmailService } = await import("./email-service.open");
    await EmailService.sendEmail({
      from: EmailService.formatSender("Momentum"),
      to: guestEmail,
      subject,
      html,
      text,
    });
    return true;
  } catch (error) {
    logger.error(
      "Failed to send booking email",
      {
        error: error instanceof Error ? error.message : "Unknown error",
        guestEmail,
        subject,
      },
      LOG_SOURCE
    );
    return false;
  }
}

async function sendPreparedBookingEmail(
  guestEmail: string,
  prepare: () => Omit<SendBookingEmailProps, "guestEmail">
): Promise<boolean> {
  try {
    return await sendBookingEmail({ guestEmail, ...prepare() });
  } catch (error) {
    logger.error(
      "Failed to prepare booking email",
      {
        error: error instanceof Error ? error.message : "Unknown error",
        guestEmail,
      },
      LOG_SOURCE
    );
    return false;
  }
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
}: SendBookingManageEmailProps): Promise<boolean> {
  return sendPreparedBookingEmail(guestEmail, () => {
    const formattedStart = formattedBookingTime(start, timeZone);
    return {
      subject: `Booking confirmed: ${subjectSafe(title)}`,
      html: getBookingConfirmationTemplate({
        guestName,
        title,
        formattedStart,
        manageUrl,
      }),
      text: `Your booking for ${title} is confirmed for ${formattedStart}. Manage it here: ${manageUrl}`,
    };
  });
}

/**
 * Sends an optional guest email after a booking is rescheduled. Returns false
 * instead of throwing when email is not configured or the provider rejects it.
 */
export async function sendBookingRescheduledEmail({
  guestName,
  guestEmail,
  title,
  start,
  timeZone,
  manageUrl,
}: SendBookingManageEmailProps): Promise<boolean> {
  return sendPreparedBookingEmail(guestEmail, () => {
    const formattedStart = formattedBookingTime(start, timeZone);
    return {
      subject: `Booking rescheduled: ${subjectSafe(title)}`,
      html: getBookingRescheduledTemplate({
        guestName,
        title,
        formattedStart,
        manageUrl,
      }),
      text: `Your booking for ${title} was rescheduled to ${formattedStart}. Manage it here: ${manageUrl}`,
    };
  });
}

/**
 * Sends an optional guest email after a booking is cancelled. Returns false
 * instead of throwing when email is not configured or the provider rejects it.
 */
export async function sendBookingCancellationEmail({
  guestName,
  guestEmail,
  title,
  start,
  timeZone,
}: BookingEmailProps): Promise<boolean> {
  return sendPreparedBookingEmail(guestEmail, () => {
    const formattedStart = formattedBookingTime(start, timeZone);
    return {
      subject: `Booking cancelled: ${subjectSafe(title)}`,
      html: getBookingCancellationTemplate({
        guestName,
        title,
        formattedStart,
      }),
      text: `Your booking for ${title} at ${formattedStart} has been cancelled.`,
    };
  });
}
