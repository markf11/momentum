# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Reduced production dependency audit findings from 38 to 5 with zero criticals by removing unused Auth.js/Azure MSAL dependencies, applying compatible security updates, upgrading bcrypt, Resend, googleapis, Zod, and form resolvers, and adapting Zod validation-error handling; remaining Next.js 16 and BullMQ 6 major migrations are explicitly deferred pending dedicated validation
- Added provider error-log sanitization for Google/Outlook OAuth, token refresh, and calendar API failures: raw HTTP client error objects are no longer written to logs because they can contain authorization headers, OAuth client secrets, or token payloads; logs retain only safe type/status/code metadata
- Added authenticated encryption at rest for Google/Outlook tokens and CalDAV passwords stored in provider accounts, including transparent decryption for provider clients, a startup migration for legacy plaintext rows, optional independent `MOMENTUM_CREDENTIALS_KEY` key material, and removal of legacy task-provider credential fields from the provider-list API response
- Added production security headers, including a content-security policy scoped to the application and Cloudflare Turnstile, frame denial, nosniff, strict-origin referrer policy and restrictive permissions policy
- Added optional Cloudflare Turnstile protection for public booking creation: guests complete the widget when configured, and the server verifies the token, booking action, and exact frontend hostname before checking availability or writing a booking
- Added database-backed rate limiting for public booking endpoints: availability and guest-management reads are limited to 60 requests per minute per client, booking creation to 10 requests per 10 minutes, and guest-management writes to 20 requests per 10 minutes, with hashed client keys and Retry-After responses
- Added per-link booking buffers: booking links can reserve up to 240 minutes before or after meetings, buffers are stored as travel padding on confirmed booking events so they block both future bookings and auto-scheduled tasks, and rescheduling preserves the booking's original padding
- Added optional host booking notifications: hosts with an account email receive Resend emails when guests create, reschedule, or cancel bookings, including guest contact details and notes, respecting host notification preferences, and without making booking actions depend on email delivery
- Added guest booking lifecycle notifications: successful reschedules and first-time cancellations now send optional Resend emails without blocking or failing the booking action, while stale concurrent reschedules or cancellations do not duplicate notifications; the current booking time is also no longer offered as a rescheduling slot
- Added booking lifecycle management: new bookings include secure guest management links, guests can cancel or reschedule from a public management page, rescheduling preserves the original booking duration, cancellations delete the local event and release the time, and optional Resend confirmation emails include the management link when configured
- Added local-first booking links: users can create and manage shareable public links in Settings, guests can book open 15-minute-boundary slots, bookings become busy local calendar events that tasks re-plan around, and overlapping public bookings are rejected even across concurrent requests
- Added flexible recurring task cadences: tasks can repeat a chosen number of times per week or month without fixed days, the scheduler places each occurrence on a distinct day and treats the period end as its deadline, and completing a scheduled occurrence reduces that period's remaining count
- Added per-event travel time: calendar events can reserve up to 24 hours before or after the visible event time, that padding blocks auto-scheduled tasks (including recurring event occurrences), and local events expose travel-time fields in the event editor
- Added task dependencies for non-recurring tasks: tasks can be blocked by user-owned non-recurring tasks, dependents start only after blockers finish, cycles and cross-user references are rejected, completed/deleted blockers count as satisfied, and failed blockers surface a clear blocked warning
- Added named weekly work schedules: reusable availability templates can be managed in Auto-Schedule settings and assigned per task, so personal, evening, weekend, or other tasks can use different working hours while unassigned tasks keep the default schedule
- Added free/busy transparency for calendar events: Google, Outlook, and CalDAV sync now store whether an event is free, free events do not block auto-scheduling, and local events can be marked as busy or free in the event editor
- Added optional single-user mode (`MOMENTUM_SINGLE_USER=true`) for trusted local-only installs: login and first-run setup are bypassed, one existing or automatically created local user owns the data, and login-only UI is hidden
- Added a default local "Momentum" calendar for every user so events can be created and edited without connecting an external calendar first
- Import tasks from CalDAV servers (Baikal, Nextcloud, Fastmail, etc.): a connected CalDAV account's task collections (calendars that expose `VTODO`) can be mapped to a project and their tasks imported into FluidCalendar. Import is one-way for now - title, description, due/start dates, status, priority, and recurrence are read from the server, and an external-owned field cleared upstream (e.g. a completed task reopened) is cleared locally too so the import mirrors the server (#144)
- Create a multi-day all-day event by dragging the mouse across multiple days on the all-day row, like Google Calendar; the New Event modal opens pre-filled as an all-day event spanning the selected days (#79)
- Added `.github/copilot-instructions.md` with repository-wide guidance for GitHub Copilot's coding agent (setup, commands, architecture, SAAS/open-source separation, code-style conventions)
- Show the application version in a footer on every page, linking to the project's GitHub page (#111)
- Added a button to mark tasks as completed directly from the task quick view popup
- Added visual indicator for externally synced tasks in task list view
- Added Stripe configuration file (`src/lib/stripe.saas.ts`) for SAAS payment processing
- Lifetime access purchase feature
  - Added Stripe integration for one-time payments
  - Implemented early bird 50% discount for first 50 purchases
  - Added lifetime access status tracking for users
  - Created webhook handler for Stripe events
  - Added server actions and API routes for purchase flow
- Lifetime access subscription plan with special early bird pricing
- Server actions for handling lifetime access purchases
- Early bird discount for first 50 lifetime subscribers ($200 instead of $400)
- Lifetime Access subscription plan with early bird pricing
  - Early bird offer: $200 for first 50 subscribers
  - Regular price: $400 after early bird period
  - Includes all Pro features with perpetual access
- Lifetime subscription success page with modern design and animations
- New reusable PageHeader component for consistent page headers
- Enhanced payment success flow with session verification
- New success page for lifetime subscription purchases
- API endpoint to verify Stripe checkout sessions
- Refactored the lifetime subscription success page (`src/app/(saas)/subscription/lifetime/success/page.tsx`) to use the new pattern for `searchParams` and `params` as Promise types, updating usages accordingly.
- Added a password setup page at /subscription/lifetime/setup-password for new users after successful payment (SAAS only).
- Updated the 'Set Up Your Account' button on the lifetime success page to redirect to the password setup page.
- The 'Set Up Your Account' button now sends name and email in query params to the password setup page, which displays them if present.
- Implemented backend API route and service for password setup at /subscription/lifetime/setup-password/api (SAAS only).
- Added client service to call the backend API for password setup.
- Integrated password setup form with the backend using Tanstack Query, including loading, error, and success states.
- Made `/subscription/lifetime/success` route public in middleware so it no longer requires authentication after successful payment.
- Made `/subscription/lifetime/setup-password` route public in middleware so users can set their password after payment without authentication.
- Enhanced lifetime subscription success page with automatic user verification and redirection
- Added subscription status verification and automatic updates for existing users
- Improved payment verification with early bird discount detection
- Updated LifetimeSuccessPage and LifetimeSuccessClient to show 'Go to login' or 'Go to Calendar' for existing users after successful lifetime subscription payment, based on whether the user is logged in or not. The setup button is now only shown for new users.
- Added a dismissible "Buy Lifetime Access" banner at the top of the main calendar/dashboard view for SAAS users who have not purchased lifetime access. The banner links to /beta for payment.
- The "Upgrade to Lifetime Access" banner is now only shown if the user does not have a lifetime subscription. Added `/api/subscription/lifetime/status` endpoint for this check.
- Fixed "Upgrade to Lifetime Access" banner to remain hidden initially until verification confirms user doesn't have lifetime access, preventing banner flash for lifetime subscribers
- Added Asia/Karachi to the timezone options in user settings
- Improved calendar rendering performance with Server Components
  - Added server-side pre-fetching of calendar feeds and events data
  - Modified client components to hydrate with server-fetched data
  - Reduced client-side data loading operations and API calls
  - Eliminated loading delay for initial calendar view rendering
- Updated application logo to use SVG format instead of PNG for better quality
  - Replaced inline SVG calendar icons with the logo.svg file
  - Updated favicon configuration to use the SVG logo
  - Added SVG icon support in metadata
  - Made logo background transparent for better display on different colored backgrounds
  - Optimized logo viewBox for better visibility at small sizes in browser tabs
  - Added explicit size hints in metadata for better browser rendering
  - Added logo to main navigation bar with app name for better branding

### Changed

- Public booking rate limiting and Turnstile remote-IP forwarding now ignore spoofable forwarded client headers unless `TRUST_PROXY_HEADERS=true` is explicitly enabled for a reverse proxy that strips or overwrites them; otherwise rate limits use the safe aggregate `unknown` bucket
- Deleting a booking link now cancels its active bookings instead of orphaning their calendar events: the events are removed in the deletion transaction, tasks re-plan around the released time, and guests receive best-effort cancellation emails when Resend is configured
- Removed the hardcoded fallback NextAuth secret; deployments must configure `NEXTAUTH_SECRET` instead of relying on a publicly visible default
- Auto-scheduling now treats events on every enabled external calendar as busy time, ignores all-day events and Momentum's own pushed task-block copies, and re-plans after external calendar syncs, event edits, or calendar enable/delete changes
- Pushed Google task blocks are now maintained as one event per scheduled chunk and reconciled after each re-plan instead of one event spanning the first chunk start to the last chunk end
- Upgraded the runtime from Node.js 20 to Node.js 22 (LTS): updated `.nvmrc`, both Docker base images, bumped `@types/node` to v22, and added an `engines.node >=22.11.0` constraint to `package.json`
- Removed "Upcoming:" prefix from due dates in task views to reduce confusion with the "upcoming" label used for tasks with future start dates
- Updated future task detection to consider tasks as "upcoming" only if they are scheduled for tomorrow or later
- Added new `isFutureDate` utility function in date-utils
- Improved date formatting in task views to consistently show "Upcoming" label for future tasks
- Fixed task overdue check to not mark today's tasks as overdue
- Modified auto-scheduling to exclude tasks that are in progress, preventing them from being automatically rescheduled
- Updated User model to track lifetime access status
- Added new LifetimeAccessPurchase model for purchase tracking
- Updated success URL in checkout session to include session ID
- Improved UX for payment success confirmation
- Updated lifetime subscription checkout to use Stripe price IDs instead of inline product data
- Added new environment variables:
  - `STRIPE_LIFETIME_EARLY_BIRD_PRICE_ID`: Price ID for early bird lifetime access
  - `STRIPE_LIFETIME_REGULAR_PRICE_ID`: Price ID for regular lifetime access
- Updated verifyPaymentStatus to include additional payment information
- Improved error handling and logging in subscription flow
- Improved SAAS/open source code separation:
  - Renamed subscription-related files to include `.saas.ts` extension:
    - `/src/lib/actions/subscription.ts` → `/src/lib/actions/subscription.saas.ts`
    - `/src/lib/services/subscription.ts` → `/src/lib/services/subscription.saas.ts`
    - `/src/lib/hooks/useSubscription.ts` → `/src/lib/hooks/useSubscription.saas.ts`
    - `/src/app/api/subscription/lifetime/route.ts` → `/src/app/api/subscription/lifetime/route.saas.ts`
    - `/src/app/api/subscription/lifetime/status/route.ts` → `/src/app/api/subscription/lifetime/status/route.saas.ts`
    - `/src/app/api/subscription/lifetime/verify/route.ts` → `/src/app/api/subscription/lifetime/verify/route.saas.ts`
    - `/src/app/(saas)/subscription/lifetime/success/page.tsx` → `/src/app/(saas)/subscription/lifetime/success/page.saas.tsx`
  - Updated all imports referencing these files to use the new paths
  - Created separate implementations of components with SAAS-specific code:
    - Split `LifetimeAccessBanner` into `.saas.tsx` and `.open.tsx` versions
    - Modified Calendar component to use dynamic imports based on `isSaasEnabled` flag
    - Removed direct SAAS imports from common components

### Fixed

- Fixed recurring calendar events only rendering on their first occurrence: local recurring series now expand into later calendar ranges at their timezone-correct wall-clock times, while stored provider instances remain authoritative and malformed rules still show their first occurrence
- Fixed guest-facing public booking and booking-management pages rendering without the application's global styles
- Fixed the narrow-screen week calendar becoming an unreadable squeezed grid: the sidebar now overlays instead of consuming most phone-width screens, starts closed on small screens, can be closed from the overlay or backdrop, and the week grid keeps a minimum readable width with horizontal scrolling
- Fixed manual auto-scheduling leaving the Tasks list empty or incomplete when the store did not already contain every task; the complete schedule response is now treated as authoritative, including tasks whose auto-schedule toggle is off
- Fixed updating plain non-recurring Google events through the recurring-instances API first, which could prevent pushed task blocks from being updated
- Fixed the open calendar keeping stale scheduled task blocks after a calendar was enabled, disabled, or deleted until the page was manually reloaded
- Fixed deleting a single occurrence of a recurring Google Calendar event removing the wrong instance: single-occurrence deletes re-queried Google for the "next upcoming" instance (`timeMin: now`, `maxResults: 1`) and deleted that, so deleting a past or non-next row could silently delete a different (often future) occurrence. Single-mode deletion now targets the clicked occurrence directly. Affects all calendar views and pushed task blocks (#199)
- Fixed the Tasks list so sorting by the Priority or Energy column orders rows by meaning (low < medium < high) instead of alphabetically by label; tasks with no priority/energy (including the "None" priority) sort to the end (#131)
- Fixed CalDAV connection failures (unreachable server, DNS error, connection refused/timeout, or an untrusted/self-signed TLS certificate) being reported as "Failed to authenticate with CalDAV server. Please check your credentials." When the underlying failure is a network/TLS problem, the Test Connection, Connect, and calendar-discovery flows now return a connection-oriented error ("Could not connect to the CalDAV server. Please check the server URL, your network/firewall, and the server's TLS certificate.") with an HTTP 502, while genuine credential rejections still show the credentials message with HTTP 401. This stops sending users with Radicale/Nextcloud/Baikal down the wrong debugging path (#122, #117, #115)
- Fixed being unable to connect a second CalDAV server when its username matched one already connected: the account uniqueness constraint was `(userId, provider, email)` and CalDAV stores the login username in `email`, so two different CalDAV servers sharing a username collided and the second connection failed with a misleading "Incorrect credentials" error. CalDAV account identity now includes the server URL (`(userId, provider, email, caldavUrl)` with `NULLS NOT DISTINCT`), so multiple CalDAV servers can be connected even with the same username; OAuth providers (Google/Outlook) are unaffected and still allow only one account per email. Re-adding the exact same server now returns a clear "already connected" message instead of a credentials error (#145)
- Fixed the Docker quick-start being unreachable on `http://localhost:3000` when the operator's `.env` contained an unrelated `PORT` (e.g. `PORT=80`) or `HOSTNAME` (e.g. `localhost`): `docker-compose.yml` forwarded the whole `.env` into the app container, and the Next.js standalone server binds to `HOSTNAME:PORT`, so the app bound to the wrong address/port while compose still published `3000:3000`. The `app` service now pins `PORT=3000` and `HOSTNAME=0.0.0.0`, so the published port always reaches a listening server; the README quick-start documents that `PORT`/`HOSTNAME` in `.env` do not change where the app binds (#151)
- Fixed connecting a personal Microsoft account (outlook.com / hotmail.com / live.com, Microsoft 365 Personal/Family) to Outlook failing with `profile-fetch-failed` after a successful sign-in; these accounts return `mail: null` from Microsoft Graph, so the account email now falls back to `userPrincipalName`. The "Connect Outlook" button is also no longer disabled when no Tenant ID is set (tenant is optional and defaults to `common`), and the Outlook redirect URI in the README, `docs/_old/outlook.md`, and the self-hosting checklist is corrected to the path the app actually uses (`/api/calendar/outlook`) (#97)
- Corrected the Google Calendar OAuth setup instructions so the README and the in-app System Settings panel agree: both now document the two required redirect URIs (`/api/auth/callback/google` for sign-in and `/api/calendar/google` for calendar connect), and the README adds troubleshooting for the common `redirect_uri_mismatch`/"Invalid Redirect" failures (`NEXTAUTH_URL` must match the public URL; bare private IPs and `.local` hosts are rejected by Google) (#76)
- Fixed CalDAV events created or updated in FluidCalendar appearing at the wrong time in other calendar clients (Thunderbird, Home Assistant) when their timezone differs from the server's. Timed events are now serialized with an explicit timezone (`DTSTART;TZID=<zone>` plus a generated `VTIMEZONE`, falling back to UTC `Z` when no timezone is known) instead of floating local time, so recurring events also keep their wall-clock time across DST and the `TZ` environment-variable workaround is no longer needed (#135)
- Fixed creating and updating all-day events on CalDAV servers (Baikal, Nextcloud) failing with an error; the generated iCalendar no longer emits an invalid duplicated `VALUE=date;VALUE=DATE` parameter on `DTSTART`/`DTEND` (#100)
- Fixed the "Hide upcoming tasks" filter on the Tasks list so it hides exactly the tasks marked "Upcoming"; it now uses the same day-granularity rule as the "Upcoming" badge instead of an instant comparison that also hid tasks starting later today (#109)
- Auto-Schedule settings time dropdowns (Working Hours and energy-level ranges) now honor the 12h/24h preference from General settings instead of always showing 24-hour times (#129)
- Improved all-day event UI by removing time selection when "All day" is checked, showing only date picker instead
- Fixed Google Calendar event deletion by adding missing userId parameter for authentication
- Fixed Outlook task sync issues with recurring tasks
- Fixed Caldav feed failing to add when syncToken is an integer
- Fixed: Updated Stripe checkout session success_url in lifetime subscription API to use double curly braces ({{CHECKOUT_SESSION_ID}}) so users are redirected to the success page after payment.
- Fixed lifetime subscription error toast to show the actual error message ("User already has lifetime access") instead of generic "request failed with status code 400" message.
- Fixed name input in account setup page after payment to allow users to enter their complete name without the input disappearing after first character.
- Fixed infinite login redirect loop in staging environment by:
  - Correcting the login URL from "/login" to "/auth/signin" in lifetime success page
  - Adding explicit handling in middleware to redirect "/login" to the correct authentication route
  - Preventing redirect loops between /auth/signin and /setup pages by improving middleware and setup check logic
  - Adding special handling in middleware to detect and break circular redirects
- Fixed edge case where sign-in button remained visible after user logged in by adding proper session loading state handling in UserMenu component
- Fixed calendar page authentication to use JWT tokens instead of session-based authentication, maintaining consistency with the rest of the application
- Fixed authentication in subscription API routes by replacing session-based auth with JWT tokens:
  - Updated `/api/subscription/lifetime/status` to use getToken instead of getServerSession
  - Updated `/api/subscription/lifetime/verify` to use getToken instead of getServerSession
  - Updated `/subscription/lifetime/success` page to use JWT token authentication
- Fixed all linting errors related to usage of 'any' in API routes for subscription lifetime status and verify endpoints.
- Refactored usage of getToken in (saas) subscription lifetime success page and API routes to use NextRequest and proper cookie handling.
- Replaced console.log with logger.error in (common)/calendar/page.tsx for proper logging.

### Removed

## [1.5.0]

### Changed

- **Startup behavior change for self-hosters:** Docker containers now stop with a nonzero exit status if Prisma client generation or database migrations fail, instead of starting the app anyway. After upgrading, a container with a failed migration may stop or restart repeatedly. Inspect the Prisma error in the container logs, back up the database, repair the reported migration or connection issue, and restart the container. Startup will resume once preparation succeeds.

### Fixed

- Bundle the locked Prisma CLI and engines in self-hosted images so startup does not require registry or CDN access.
- Google task completion timestamps now persist when completed tasks are imported or refreshed, and clear when tasks are reopened in Google.

## [1.3.0] 2025-03-25

### Added

- Comprehensive bidirectional task synchronization system with support for Outlook
  - Field mapping system for consistent task property synchronization
  - Recurrence rule conversion for recurring tasks
  - Intelligent conflict resolution based on timestamps
  - Support for task priorities and status synchronization
- Password reset functionality with email support for both SAAS and open source versions
- Smart email service with queued (SAAS) and direct (open source) delivery options
- System setting to optionally disable homepage and redirect to login/calendar
- Daily email updates for upcoming meetings and tasks (configurable)
- Resend API key management through SystemSettings

### Changed

- Enhanced task sync manager for true bidirectional synchronization
- Improved date and timezone handling across calendar and task systems
- Moved sensitive credentials from environment variables to SystemSettings
- Replaced Google Fonts CDN with self-hosted Inter font
- Updated API routes to follow NextJS 15 conventions
- Split task sync route into SAAS and open source versions
  - Moved background job-based sync to `route.saas.ts`
  - Created synchronous version in `route.open.ts` for open source edition

### Fixed

- Multiple task synchronization issues:
  - Prevented duplicate task creation in Outlook
  - Fixed task deletion synchronization
  - Resolved bidirectional sync conflicts
  - Fixed task mapping and direction issues
- All-day events timezone and display issues
- Various TypeScript and linter errors throughout the task sync system

### Removed

- Legacy one-way Outlook task import system and related components
- OutlookTaskListMapping model in favor of new TaskListMapping
- RESEND_API_KEY from environment variables

## [1.2.3]

### Added

- Added task start date feature to specify when a task should become active
  - Tasks with future start dates won't appear in focus mode
  - Auto-scheduling respects start dates, not scheduling tasks before their start date
  - Visual indicators for upcoming tasks in task list view
  - Filter option to hide upcoming tasks
  - Ability to sort and filter by start date
- Added week start day setting to Calendar Settings UI to allow users to choose between Monday and Sunday as the first day of the week
- Expanded timezone options in user settings to include a more comprehensive global list fixes #68
- Bulk resend invitations functionality for users with INVITED status
- Added "Resend Invitation" button to individual user actions in waitlist management

### Changed

- Updated email templates to use "FluidCalendar" instead of "Fluid Calendar" for consistent branding
- Refactored task scheduling logic into a common service to reduce code duplication
  - Created `TaskSchedulingService` with shared scheduling functionality
  - Updated both API route and background job processor to use the common service
- Improved SAAS/open source code separation
  - Moved SAAS-specific API routes to use `.saas.ts` extension
  - Renamed NotificationProvider to NotificationProvider.saas.tsx
  - Relocated NotificationProvider to SAAS layout for better code organization
  - Updated client-side code to use the correct endpoints based on version

### Fixed

- Fixed type errors in the job retry API by using the correct compound unique key (queueName + jobId)
- Fixed database connection exhaustion issue in task scheduling:
  - Refactored SchedulingService to use the global Prisma instance instead of creating new connections
  - Updated CalendarServiceImpl and TimeSlotManagerImpl to use the global Prisma instance
  - Added proper cleanup of resources in task scheduling API route
  - Resolved "Too many database connections" errors in production

### Technical Debt

- Added proper TypeScript types to replace `any` types
- Added eslint-disable comments only where absolutely necessary
- Fixed linter and TypeScript compiler errors
- Improved code maintainability with better type definitions
- Added documentation for the job processing system
- Standardized error handling across the codebase

### Removed

- Separate one-way sync methods in favor of a more efficient bidirectional approach

## [1.2.1] 2025-03-13

### Added

- Added login button to SAAS home page that redirects to signin screen or app root based on authentication status
- Added SessionProvider to SAAS layout to support authentication state across SAAS pages
- Added pre-commit hooks with husky and lint-staged to run linting and type checking before commits

### Changed

- Removed Settings option from the main navigation bar since it's already available in the user dropdown menu
- Improved dark mode by replacing black with dark gray colors for better visual comfort and reduced contrast

### Fixed

- Fixed event title alignment in calendar events to be top-aligned instead of vertically centered
- Removed minimum height constraint for all-day events in WeekView and DayView components to improve space utilization
- Made EventModal and TaskModal content scrollable on small screens to ensure buttons remain accessible

## [1.2.0] 2025-03-13

### Added

- Added background job processing system with BullMQ
  - Implemented BaseProcessor for handling job processing
  - Added DailySummaryProcessor for generating and sending daily summary emails
  - Added EmailProcessor for sending emails via Resend
  - Created job tracking system to monitor job status in the database
- Added admin interface for job management
  - Created admin jobs page with statistics and job listings
  - Added ability to trigger daily summary emails for testing
  - Implemented toast notifications for user feedback
- Added Toaster component to the saas layout and admin layout
- Added Redis configuration for job queues
- Added Prisma schema updates for job records
- Added worker process for background job processing
  - Created worker.ts and worker.cjs for running the worker process
  - Added run-worker.ts script for starting the worker
- Added Kubernetes deployment configuration for the worker
- Added Docker configuration for the worker
- Added date utilities for handling timezones in job processing
- Added maintenance job system for database cleanup
  - Implemented MaintenanceProcessor for handling system maintenance tasks
  - Added daily scheduled job to clean up orphaned job records
  - Created cleanup logic to mark old pending jobs as failed
- Centralized email service that uses the queue system for all email sending
- Task reminder processor and templates for sending task reminder emails
- Email queue system for better reliability and performance

### Fixed

- Fixed TypeScript errors in the job processing system:
  - Replaced `any` types with proper type constraints in BaseProcessor, job-creator, and job-tracker
  - Added proper type handling for job data and results
  - Fixed handling of undefined values in logger metadata
  - Added proper error handling for Prisma event system
  - Fixed BullMQ job status handling to use synchronous properties instead of Promise-returning methods
  - Added proper null fallbacks for potentially undefined values
  - Fixed type constraints for job data interfaces
  - Added proper type casting with eslint-disable comments where necessary
- Fixed meeting and task utilities to use proper date handling
- Fixed worker deployment in CI/CD pipeline
- Fixed job ID uniqueness issues by implementing UUID generation for all queue jobs
  - Resolved unique constraint violations when the same job ID was used across different queues
  - Replaced console.log calls with proper logger usage in worker.ts
- Fixed job tracking reliability issues
  - Reordered operations to create database records before adding jobs to the queue
  - Improved error handling and logging for job tracking operations
  - Added automated cleanup for orphaned job records
- Improved error handling in email sending process
- Reduced potential for rate limiting by queueing emails

### Changed

- Updated job tracking system to be more robust:
  - Improved error handling in job tracker
  - Added better type safety for job data and results
  - Enhanced logging with proper null fallbacks
  - Improved job status detection logic
  - Changed job creation sequence to ensure database records exist before processing begins
  - Added daily maintenance job to clean up orphaned records
- Updated GitHub workflow to include worker deployment
- Updated Docker Compose configuration to include Redis
- Updated package.json with new dependencies for job processing
- Updated tsconfig with worker-specific configuration
- Refactored date utilities to be more consistent
- Improved API routes for job management
- Enhanced admin interface with better job visualization
- Refactored all direct email sending to use the queue system
- Updated waitlist email functions to use the new email service

### Security

- Added Stripe webhook signature verification
- Secure handling of payment processing
- Protected routes with authentication checks

## [0.1.0] - 2024-04-01

### Added

- Initial release
