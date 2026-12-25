import { formatInTimeZone } from "@/lib/date-utils";
import { logger } from "@/lib/logger";

import {
  getBookingCancellationTemplate,
  getBookingConfirmationTemplate,
  getBookingRescheduledTemplate,
  getHostBookingCancellationTemplate,
  getHostBookingCreatedTemplate,
  getHostBookingRescheduledTemplate,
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

interface HostBookingEmailProps extends BookingEmailProps {
  hostEmail: string;
  note?: string | null;
}

interface HostBookingRescheduledEmailProps extends HostBookingEmailProps {
  previousStart: Date;
}

interface SendBookingEmailProps {
  recipientEmail: string;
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

function noteText(note?: string | null): string {
  return note ? `\n\nGuest note:\n${note}` : "";
}

async function sendBookingEmail({
  recipientEmail,
  subject,
  html,
  text,
}: SendBookingEmailProps): Promise<boolean> {
  try {
    if (!process.env.RESEND_API_KEY) {
      logger.info(
        "Booking email skipped because RESEND_API_KEY is not configured",
        { recipientEmail, subject },
        LOG_SOURCE
      );
      return false;
    }
    // Keep the import inside the try so a missing RESEND_API_KEY makes email
    // optional instead of breaking the booking route at module load time.
    const { EmailService } = await import("./email-service.open");
    await EmailService.sendEmail({
      from: EmailService.formatSender("Momentum"),
      to: recipientEmail,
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
        recipientEmail,
        subject,
      },
      LOG_SOURCE
    );
    return false;
  }
}

async function sendPreparedBookingEmail(
  recipientEmail: string,
  prepare: () => Omit<SendBookingEmailProps, "recipientEmail">
): Promise<boolean> {
  try {
    return await sendBookingEmail({ recipientEmail, ...prepare() });
  } catch (error) {
    logger.error(
      "Failed to prepare booking email",
      {
        error: error instanceof Error ? error.message : "Unknown error",
        recipientEmail,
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

/**
 * Sends an optional host notification for a newly created booking. Returns
 * false instead of throwing when email is unavailable or preparation fails.
 */
export async function sendHostBookingCreatedEmail({
  hostEmail,
  guestName,
  guestEmail,
  title,
  start,
  timeZone,
  note,
}: HostBookingEmailProps): Promise<boolean> {
  return sendPreparedBookingEmail(hostEmail, () => {
    const formattedStart = formattedBookingTime(start, timeZone);
    return {
      subject: `New booking: ${subjectSafe(title)}`,
      html: getHostBookingCreatedTemplate({
        guestName,
        guestEmail,
        title,
        formattedStart,
        note,
      }),
      text: `${guestName} <${guestEmail}> booked ${title} for ${formattedStart}.${noteText(note)}`,
    };
  });
}

/**
 * Sends an optional host notification after a guest reschedules a booking.
 * Returns false instead of throwing when email is unavailable or preparation fails.
 */
export async function sendHostBookingRescheduledEmail({
  hostEmail,
  guestName,
  guestEmail,
  title,
  start,
  previousStart,
  timeZone,
  note,
}: HostBookingRescheduledEmailProps): Promise<boolean> {
  return sendPreparedBookingEmail(hostEmail, () => {
    const formattedStart = formattedBookingTime(start, timeZone);
    const formattedPreviousStart = formattedBookingTime(
      previousStart,
      timeZone
    );
    return {
      subject: `Booking rescheduled: ${subjectSafe(title)}`,
      html: getHostBookingRescheduledTemplate({
        guestName,
        guestEmail,
        title,
        formattedStart,
        formattedPreviousStart,
        note,
      }),
      text: `${guestName} <${guestEmail}> rescheduled ${title} from ${formattedPreviousStart} to ${formattedStart}.${noteText(note)}`,
    };
  });
}

/**
 * Sends an optional host notification after a guest cancels a booking.
 * Returns false instead of throwing when email is unavailable or preparation fails.
 */
export async function sendHostBookingCancellationEmail({
  hostEmail,
  guestName,
  guestEmail,
  title,
  start,
  timeZone,
  note,
}: HostBookingEmailProps): Promise<boolean> {
  return sendPreparedBookingEmail(hostEmail, () => {
    const formattedStart = formattedBookingTime(start, timeZone);
    return {
      subject: `Booking cancelled: ${subjectSafe(title)}`,
      html: getHostBookingCancellationTemplate({
        guestName,
        guestEmail,
        title,
        formattedStart,
        note,
      }),
      text: `${guestName} <${guestEmail}> cancelled ${title} at ${formattedStart}.${noteText(note)}`,
    };
  });
}
