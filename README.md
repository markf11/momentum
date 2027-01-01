# Momentum

A self-hosted, open-source auto-scheduler in the style of [Motion](https://www.usemotion.com/), with no AI. You add tasks with a duration, deadline and priority; Momentum places them into your free time and re-plans automatically when anything changes.

> **Work in progress.** Not ready for real use yet. The new scheduler is being built; external calendar sync is not part of the first milestone.

## Why

Motion's core scheduler is a set of deterministic rules, yet it costs $29–49/month with no free plan, and most of that price now pays for AI features. Momentum keeps the scheduler and drops the rest.

## How scheduling works

- **Order:** ASAP tasks first, then earliest deadline, then priority (High → Medium → Low). Tasks without a deadline come last.
- **Hard deadlines are real constraints.** If a task can't be finished in time, it's flagged — never silently scheduled late.
- **Chunking:** a task goes in one block if a gap fits it; otherwise it's split across gaps and days (30-minute minimum chunk). Chunks always add up to the full duration.
- **Rolling 31-day window.** A task with no room anywhere in it is flagged *can't fit*.
- **Drag = lock.** A task you move by hand stays put; everything else re-plans around it.
- **Re-plans on every change**, debounced, inside the app — no extra services.
- Work hours per weekday plus optional named schedules per task, an optional break rule, and one timezone per user (DST-safe).
- Recurrence: fixed RRULE cadences plus flexible "3 times per week/month" cadences. Flexible instances can use any distinct day in their period, are due at the end of that week or month, and completions reduce the current period's remaining count.
- Dependencies: a non-recurring task can be blocked by other non-recurring tasks and starts only after they finish. Completed or deleted blockers are satisfied; blockers that cannot be scheduled surface a blocked warning.
- Travel time: local events can block extra time before and after the visible event for travel, including on recurring occurrences.
- Booking links: public links let guests choose an open slot. Availability follows the host's work hours or a named schedule, busy/free events, travel time and booking-link buffers, locked task blocks, and existing bookings; movable auto-scheduled task blocks can still move. A confirmed booking becomes a busy local event and tasks re-plan around it. Booking events block scheduling even if their feed is later disabled or omitted from "calendars to consider".

The full set of design decisions is in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Roadmap

- **Now:** standalone calendar inside the web app — local events and tasks, new scheduler, "Needs attention" view, and local-first booking links.
- **Later:** Google Calendar sync hardening (events two-way, tasks one-way out as blocks), external-provider booking push, other providers.

## Running locally

Requires **Node 22** (newer Node versions break a dependency) and PostgreSQL.

```bash
npm ci
cp .env.example .env        # set DATABASE_URL and NEXTAUTH_SECRET
npx prisma migrate deploy
npm run dev
```

Open http://localhost:3000 and complete the first-run setup to create your account.

### Optional single-user mode

For a trusted local-only install, set `MOMENTUM_SINGLE_USER=true` in `.env` to skip the login screen. Momentum reuses the first existing admin/user (or the user named by `MOMENTUM_SINGLE_USER_EMAIL`) and creates a local admin on first launch if the database is empty.

Do not enable this on any instance reachable by other machines or the internet: anyone who can reach the app can read and change its calendars, tasks, settings, and connected-provider tokens. Login remains the default and is required for multi-user or network-exposed installs.

### Booking links

Create links under **Settings → Booking**. Anyone with a link can see the offered open slots and book one, so treat the URL as a shared capability. Slots are generated in the host's timezone on 15-minute boundaries, using either the default auto-schedule hours or an optional named work schedule. Links can reserve up to 240 minutes before or after each meeting; the visible booking plus both buffers must fit inside an open availability interval, and confirmed events store that padding as travel time so it blocks auto-scheduled tasks as well as later bookings. Editing link buffers affects future availability, while existing bookings keep the padding already stored on their events and rescheduling preserves it. Confirmed bookings are stored only in Momentum's local calendar for now; they are not pushed back to Google/Outlook/CalDAV, and CAPTCHA is optional. Public booking endpoints use database-backed fixed-window rate limits: availability and guest-management reads allow 60 requests per minute per client, booking creation allows 10 requests per 10 minutes, and guest-management writes allow 20 requests per 10 minutes. For accurate per-client limits behind a reverse proxy, configure the proxy to strip or overwrite client-supplied X-Forwarded-For/X-Real-IP values and set `TRUST_PROXY_HEADERS=true`; otherwise those spoofable headers are ignored and clients share the safe aggregate `unknown` bucket. Concurrent overlapping bookings, including overlapping buffer time, are rejected in the database transaction.

Optional bot protection uses Cloudflare Turnstile. Set `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`, and `TURNSTILE_HOSTNAMES` (a comma-separated list of exact public booking hostnames, for example `calendar.example.com`). When configured, guests must complete the widget before booking creation and Momentum verifies the token server-side, including the `booking` action and hostname. For local testing, include `localhost` in `TURNSTILE_HOSTNAMES`; do not include localhost in a production deployment's hostname allowlist. Without these settings booking creation remains protected only by rate limiting.

Each new booking has a secure management link shown on the confirmation page. Guests can use it to cancel or reschedule; rescheduling keeps the original booking duration and excludes the current booking from availability, while cancellation deletes the local event and releases the time. Deleting a booking's local calendar event also releases that time and effectively cancels the booking locally. Deleting a booking link cancels its active bookings: their local calendar events are removed, the public link stops working, and guests receive best-effort cancellation emails when Resend is configured. If `RESEND_API_KEY` and `RESEND_FROM_EMAIL` are configured, Momentum sends the guest an initial confirmation email containing the management link plus emails after successful management-link rescheduling or first-time cancellation. Set `NEXT_PUBLIC_APP_URL` to the public app URL so emailed links point at the right host. If the host account has an email address, Momentum also sends the host optional notifications when guests create, reschedule, or cancel bookings, respecting the host's email/event notification settings.

### Provider credential encryption

Google/Outlook tokens and CalDAV passwords are encrypted with authenticated encryption before they are written to PostgreSQL, and Momentum transparently decrypts them when a provider client needs them. When the server starts it runs a small idempotent migration that encrypts legacy plaintext `ConnectedAccount` and `TaskProvider` credential rows in place.

Set `MOMENTUM_CREDENTIALS_KEY` to dedicated key material generated with `openssl rand -base64 32`. Keep it stable and backed up: changing or losing it makes existing encrypted provider credentials unreadable, requiring affected accounts to be reconnected. If it is blank, Momentum derives the credential key from `NEXTAUTH_SECRET`; in that fallback mode the NextAuth secret must also remain stable.

### Reverse proxy and security headers

Momentum ignores `X-Forwarded-For` and `X-Real-IP` by default because directly exposed clients can forge them. Set `TRUST_PROXY_HEADERS=true` only when the instance sits behind a reverse proxy that strips or overwrites those headers with the real client address. This setting is also used for the optional Turnstile `remoteip` field. Terminate HTTPS at the proxy or before the app, redirect HTTP to HTTPS, and configure HSTS there once HTTPS is stable.

Production responses include baseline security headers: a content-security policy that permits the app and Cloudflare Turnstile, nosniff, frame denial, strict-origin referrer policy, and restrictive permissions policy. HSTS is left to the HTTPS-terminating proxy because enabling it before HTTPS is stable can make a hostname hard to use.

## Credits and licence

Momentum is a fork of [FluidCalendar](https://github.com/dotnetfactory/fluid-calendar) by Emad Ibrahim, which provides the app shell, calendar UI and data model. FluidCalendar's code is used under the MIT licence; its notice is kept in [`LICENSE.FluidCalendar-MIT`](LICENSE.FluidCalendar-MIT) and its original README in [`docs/FLUIDCALENDAR-README.md`](docs/FLUIDCALENDAR-README.md).

Momentum as a whole is licensed under the **GNU AGPL v3.0** — see [`LICENSE`](LICENSE).
