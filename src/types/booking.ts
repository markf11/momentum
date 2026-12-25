export interface BookingLinkWorkSchedule {
  id: string;
  name: string;
}

export interface BookingLink {
  id: string;
  userId: string;
  title: string;
  slug: string;
  durationMinutes: number;
  horizonDays: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  workScheduleId?: string | null;
  workSchedule?: BookingLinkWorkSchedule | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicBookingSlot {
  start: string;
  end: string;
}
