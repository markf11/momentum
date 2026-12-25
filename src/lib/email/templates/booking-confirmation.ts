export interface BookingConfirmationTemplateInput {
  guestName: string;
  title: string;
  formattedStart: string;
  manageUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Builds the HTML template for a booking confirmation email. */
export function getBookingConfirmationTemplate({
  guestName,
  title,
  formattedStart,
  manageUrl,
}: BookingConfirmationTemplateInput): string {
  const safeGuestName = escapeHtml(guestName);
  const safeTitle = escapeHtml(title);

  return `
    <h1>Booking confirmed</h1>
    <p>Hi ${safeGuestName},</p>
    <p>Your booking for <strong>${safeTitle}</strong> is confirmed for ${formattedStart}.</p>
    <p>You can cancel or reschedule it here:</p>
    <a href="${manageUrl}" style="display: inline-block; background-color: #4F46E5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; margin: 20px 0;">Manage booking</a>
    <p>If the button above doesn&apos;t work, copy and paste this link into your browser:</p>
    <p style="word-break: break-all; color: #4F46E5;">${manageUrl}</p>
  `;
}
