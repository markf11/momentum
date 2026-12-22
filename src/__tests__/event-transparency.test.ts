import ICAL from "ical.js";

import { convertVEventToCalendarEvent } from "@/lib/caldav-helpers";
import {
  isTransparentEvent,
  normalizeTransparency,
} from "@/lib/event-transparency";

function firstVevent(ics: string): ICAL.Component {
  const jcal = ICAL.parse(ics);
  const vcalendar = new ICAL.Component(jcal);
  const vevent = vcalendar.getFirstSubcomponent("vevent");
  if (!vevent) throw new Error("no VEVENT in fixture");
  return vevent;
}

describe("event transparency normalization", () => {
  it("normalizes provider free values to transparent", () => {
    expect(normalizeTransparency("TRANSPARENT")).toBe("transparent");
    expect(normalizeTransparency("free")).toBe("transparent");
  });

  it("normalizes non-free provider values to opaque", () => {
    expect(normalizeTransparency("busy")).toBe("opaque");
    expect(normalizeTransparency("tentative")).toBe("opaque");
    expect(normalizeTransparency("OPAQUE")).toBe("opaque");
  });

  it("falls back to legacy Outlook status only when transparency is absent", () => {
    expect(isTransparentEvent({ status: "free", transparency: null })).toBe(
      true
    );
    expect(isTransparentEvent({ status: "free", transparency: "opaque" })).toBe(
      false
    );
  });

  it("reads TRANSP:TRANSPARENT from CalDAV VEVENTs", () => {
    const event = convertVEventToCalendarEvent(
      firstVevent(`BEGIN:VCALENDAR
VERSION:2.0
BEGIN:VEVENT
UID:free-event@example.com
SUMMARY:Optional hold
DTSTART:20270105T150000Z
DTEND:20270105T160000Z
TRANSP:TRANSPARENT
END:VEVENT
END:VCALENDAR`)
    );

    expect(event.transparency).toBe("transparent");
  });
});
