export interface BookingConfirmationTemplateInput {
  guestName: string;
  title: string;
  formattedStart: string;
  manageUrl: string;
}

export interface BookingCancellationTemplateInput {
  guestName: string;
  title: string;
  formattedStart: string;
}

export interface HostBookingTemplateInput {
  guestName: string;
  guestEmail: string;
  title: string;
  formattedStart: string;
  note?: string | null;
}

export interface HostBookingRescheduledTemplateInput
  extends HostBookingTemplateInput {
  formattedPreviousStart: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function manageButton(manageUrl: string): string {
  return `<a href="${manageUrl}" style="display: inline-block; background-color: #4F46E5; color: white; padding: 12px 24px; text-decoration: none; border-radius: 4px; margin: 20px 0;">Manage booking</a>
    <p>If the button above doesn&apos;t work, copy and paste this link into your browser:</p>
    <p style="word-break: break-all; color: #4F46E5;">${manageUrl}</p>`;
}

function hostBookingDetails({
  guestName,
  guestEmail,
  title,
  formattedStart,
  note,
}: HostBookingTemplateInput): string {
  const safeGuestName = escapeHtml(guestName);
  const safeGuestEmail = escapeHtml(guestEmail);
  const safeTitle = escapeHtml(title);
  const noteHtml = note
    ? `<p><strong>Guest note:</strong></p><p style="white-space: pre-line;">${escapeHtml(note)}</p>`
    : "";

  return `
    <p><strong>${safeGuestName}</strong> (${safeGuestEmail})</p>
    <p>Booking: <strong>${safeTitle}</strong></p>
    <p>Time: ${formattedStart}</p>
    ${noteHtml}
  `;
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
    ${manageButton(manageUrl)}
  `;
}

/** Builds the HTML template for a booking rescheduled email. */
export function getBookingRescheduledTemplate({
  guestName,
  title,
  formattedStart,
  manageUrl,
}: BookingConfirmationTemplateInput): string {
  const safeGuestName = escapeHtml(guestName);
  const safeTitle = escapeHtml(title);

  return `
    <h1>Booking rescheduled</h1>
    <p>Hi ${safeGuestName},</p>
    <p>Your booking for <strong>${safeTitle}</strong> was rescheduled to ${formattedStart}.</p>
    <p>You can cancel or reschedule it again here:</p>
    ${manageButton(manageUrl)}
  `;
}

/** Builds the HTML template for a booking cancellation email. */
export function getBookingCancellationTemplate({
  guestName,
  title,
  formattedStart,
}: BookingCancellationTemplateInput): string {
  const safeGuestName = escapeHtml(guestName);
  const safeTitle = escapeHtml(title);

  return `
    <h1>Booking cancelled</h1>
    <p>Hi ${safeGuestName},</p>
    <p>Your booking for <strong>${safeTitle}</strong> at ${formattedStart} has been cancelled.</p>
    <p>This time has been released.</p>
  `;
}

/** Builds the HTML template for a host notification about a new booking. */
export function getHostBookingCreatedTemplate(
  input: HostBookingTemplateInput
): string {
  return `
    <h1>New booking</h1>
    ${hostBookingDetails(input)}
  `;
}

/** Builds the HTML template for a host notification about a rescheduled booking. */
export function getHostBookingRescheduledTemplate({
  formattedPreviousStart,
  ...input
}: HostBookingRescheduledTemplateInput): string {
  return `
    <h1>Booking rescheduled</h1>
    <p>Previous time: ${formattedPreviousStart}</p>
    ${hostBookingDetails(input)}
  `;
}

/** Builds the HTML template for a host notification about a cancelled booking. */
export function getHostBookingCancellationTemplate(
  input: HostBookingTemplateInput
): string {
  return `
    <h1>Booking cancelled</h1>
    ${hostBookingDetails(input)}
    <p>This time has been released.</p>
  `;
}
