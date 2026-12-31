# LifeOS changelog

Entries follow project phases and available Git evidence. Phase labels describe work; they do not imply a package release or Git tag. Add meaningful changes under Unreleased, then move them to the applicable delivered phase. Keep outstanding work in the [backlog](BACKLOG.md).

## Unreleased

### Midnight Iris — Refined Balanced · design approved, release pending

- Replaced the Obsidian presentation across the workspace, editors, account, installation and recovery. Added a labelled tablet rail, grouped desktop sidebar and a phone dock with Tasks, central capture and More.
- Today pairs active work with week context and supporting modules. Expand **Completed today** to reopen a task. Inbox and All tasks retain paged history.
- Added schedule-aware weekly habit symbols. **Retry history** requests only the unavailable dates. Desktop Today reserves space while the first habit read is pending to reduce movement of Health and Journal.
- Updated Goals and Vision, Journal dates and search disclosure, Career events and Health metric layout. No new dependencies, migrations, API contracts or stored private data. [Verification and acceptance](TESTING.md#midnight-iris-local-verification).
- Compacted phone Today and Daily review, labelled focus selections and removed repeated task labels where the section supplies the context. Phone Goals now folds search and filters together. Calendar dates use short month names, habit controls distinguish unlogged and completed work, and Health separates the plan, recorded state and measurements.
- Moving within a loaded habit week fetches the selected date and reuses successful dates from that week. Explicit refresh still rechecks all applicable dates.

### Phase 9B.1 — Health recovery · local

- FIT-001: **Retry Health** becomes available when FitTrack’s `Retry-After` period ends, including after leaving and returning or reconnecting during the wait. Expiry sends no request and restores no health values.
- A client timeout while reading the response body now shows the timeout message. Malformed JSON still shows an invalid summary. [Regression evidence](TESTING.md#phase-9b1-local-verification).

### Phase 9B — Read-only FitTrack Health · local

- FIT-001: Health destination and compact Today summary show connection state, scheduled workout versus recorded state, Hybrid block, weekly completed sessions and unique training days, latest weight with date, and daily metrics with calorie confirmation. Missing and zero remain distinct; no target or recommendation UI.
- Server-only `POST /api/fittrack` validates exact origin, owner, empty body, HTTPS configuration and 64-hex token, then calls the fixed v1 endpoint with redirect rejection, no-store, timeout and size limits. Strict schema and IST date checks protect private in-memory values; failures are sanitized and clear client data. No dependency, migration, database table, FitTrack change or stored health data. [Local verification](TESTING.md#phase-9b-local-verification); hosted acceptance pending.
- Phase 9A source acceptance is owner-confirmed against FitTrack `f2fb9c1`: unauthorized 401, authorized 200, ordinary route 401, POST 405, schema 1, source `fittrack`, scope `server_only`, private no-store. This does not establish Phase 9B deployment.

### Phase 8 — Career and placement assistant · local

- CAR-001: manual applications and stage histories, recruitment dates and amendments, offer comparison, onboarding checklists and reversible archive. Confirmed actions appear in Today and Upcoming. Optional linked task deadlines use existing reminder settings.
- Added [one forward migration](DATABASE.md#phase-8-upgrade-order) and preview task database v4. No new credentials, dependencies, workers or external writes. CAR-002 deferred. [Verification](TESTING.md#phase-8-local-verification) separates local checks from outstanding hosted acceptance.

### Phase 7B — Production operations documented

- Owner confirmed Cloudflare minute scheduling, Supabase PostgreSQL heartbeat and actual test notification receipt. Vercel serves Next.js and Supabase Edge dispatches VAPID Web Push. [Device and sustained reliability checks](TESTING.md#phase-7b-verification) remain open.
- Recorded the owner-confirmed [Worker source](../ops/cloudflare-reminder-scheduler/worker.js) with the project reference generalized. The [operator guide](REMINDERS.md) covers endpoint configuration and the Cloudflare Workers Free deployment. Supabase Cron via `pg_net` was never activated because the managed HTTP tables had `PUBLIC SELECT` grants the database role could not safely revoke. Cloudflare is the sole scheduler.

### Phase 7B.1 — Final dispatch reliability · local

- SYS-003: `reminder_begin_send` rechecks current eligibility and quiet hours before it records an attempt. Obsolete work is cancelled, quiet work is deferred or skipped, and unrelated edits preserve valid deliveries. The worker leaves denied claims to the database. [Dispatch limits](AUTOMATIONS.md#delivery-and-interruption) still apply.
- Updated only the unapplied Phase 7B migration and its worker. No scheduler activation or hosted changes.

### Phase 7B — Smart reminders and Web Push · local

- SYS-003 and scoped SYS-001 add off-by-default reminders for tasks, habits and reviews, overnight quiet hours, browser registration, device tests, delivery history and scheduler health. The existing service worker handles generic notifications and same-origin clicks.
- One [forward migration](DATABASE.md#phase-7b-reminders), a Deno Edge Function with a pinned Web Push dependency and a separately installed minute schedule. [Setup and rollback](REMINDERS.md) require operator authorization.

### Phase 7A — Installation, safe updates and offline recovery · local

- SYS-002 adds the LifeOS manifest and branded PNGs, contextual installation, explicit per-window updates and a generic offline launch screen. The worker uses no Cache Storage. Open editors show connection loss and reconnect triggers reads only.
- Confirmed sign-out clears the workspace and signals other listening tabs. No database, provider, dependency or environment changes. [Verification and outstanding physical checks](TESTING.md#phase-7a-verification).

## Owner-reported deployment through `75bba2e`

Phases 6 and 6.1 were reported deployed with independent SQL verification 19/19. The original local entries below describe their pre-deployment state.

### Phase 6.1 — Journal reliability · local

- Corrected the unapplied Phase 6 migration and local preview. Live and explicitly refreshed reviews retain milestone completions after archive and before the goal's planned start. Archived steps remain ineligible as next actions. Frozen evidence and prior revisions stay intact.
- Each SQL evidence capture uses one statement snapshot and timestamp. [Database contract](DATABASE.md#journal-and-review-contract) · [Local checks](TESTING.md#phase-61-local-verification).

### Phase 6 — Journal and reviews · local

- **JRN-001:** private entries with fixed date/type, optional title and mood, append-only revisions, reversible archive, opt-in personal timeline, body-only search, filters, cursor paging, lazy metadata/content export and Today links that never copy journal text.
- **REV-001 (scoped):** Morning, Day, Week, Month, Quarter and Year reflections with IST period starts, canonical prompts, Morning without evidence, frozen task/habit/goal snapshots on Day–Year reviews, explicit Refresh evidence revisions and combined consistency.
- **Security:** `POST /api/journal` requires the owner and exact origin with private no-store responses; search terms and writing stay in POST bodies; RLS, revoked direct writes and owner-filtered invoker functions; export excludes content unless explicitly selected; session loss clears the workspace and open draft.
- **Local evidence:** [verification](TESTING.md#phase-6-local-verification) passed lint, typecheck, build, 58 Node tests and 29 Chromium tests, including all previous cases. Reviewed synthetic journal captures across four widths and the light-theme export.
- **Upgrade:** [202612270004_journal_reviews.sql](DATABASE.md#phase-6-upgrade-order) after Phase 5 and before the app. No dependency or environment changes. Hosted acceptance, production migration and physical-device checks remain open. Future letters, media, external AI, sharing, notifications, Annual Wrapped and cross-module correlation remain out of scope.

### Phase 5 — Goals and vision board · local

- **GOL-001:** measurable goals, dated corrections, milestone history, source links, filters, individual review, archiving and Today milestones.
- **GOL-002:** year navigation, independent statements and life area cards linking to the same goals across years.
- **Local evidence:** [verification](TESTING.md#phase-5-local-verification) passed lint, typecheck, build, 51 Node and 24 Chromium tests. Reviewed 48 synthetic goal screenshots.
- **Upgrade:** [202612270003_goals.sql](DATABASE.md#phase-5-upgrade-order) after Phase 4 and before the app. No dependency or environment changes. Hosted acceptance remains open.

## Phase 4 release · owner-reported deployment at `3df29e5`

### Phase 4 — Habits and routines

- **HAB-001:** daily and weekday schedules, groups, display order, four log types, future starts, effective rule changes, retirement and separate Today controls.
- **HAB-002:** dated corrections, strict streaks, weekly and monthly consistency, inspectable calendar and explicit missing, failed, partial, rest and excused states.
- **Local evidence:** [verification](TESTING.md#phase-4-local-verification) passed lint, typecheck, build, 42 Node tests and 20 browser tests, including the existing 47 cases.
- **Upgrade:** [202612270002_habits.sql](DATABASE.md#phase-4-upgrade-order) before the app. No new configuration or dependencies. Weekly quotas, advanced schedules and task review integration remain deferred.

## Phase 2 release · owner-reported deployment at `b2f4605`

### Phase 2 — Daily planning

- **DAY-001, DAY-002:** distinct deadline, focus, schedule, missed and completion sections, up to three dated selections, progress and simple daily review. Title-only capture and the Obsidian shell remain available.
- **Authentication:** normalized validated application origins, preserving exact browser-origin checks. The owner reports Google sign-in working after correcting the production setting. No hosted verification was performed here.
- **REL-001:** reproduced a concurrent reopen disappearing from both reads. Revision checks now reject mixed full snapshots with retryable 503.
- **Local evidence:** [verification](TESTING.md#phase-2-local-verification) passed lint, typecheck, production build, 32 Node and 15 browser tests. Hosted and physical-device checks remain open.

### Phase 3 — Foundations only

- **TSK-001, TSK-002:** task activity, optional description and category, priority, filters, paged completed search, fast rescheduling and preview v3.
- **CAL-001:** Monday-based Upcoming agenda with separate deadlines and date-specific capture. Recurrence, monthly planning, time blocks and calendar integration remain open.
- **Upgrade:** apply the [forward migration](DATABASE.md#phase-2-upgrade-order) before deploying. No hosted changes, new dependencies or production data operations.

### Phase 1 — Obsidian planner

- **Added:** owner-selected [Obsidian](DESIGN_SYSTEM.md) tokens, a remembered light option, shared LifeOS identity, Lucide icons, collapsible desktop sidebar, mobile navigation, account menu and reachable capture (UI-001, UI-002).
- **Changed:** Today identifies due and overdue tasks before remaining plans in the original order. Inbox and All tasks use the same rows. The native modal editor adapts to a phone sheet with field validation, discard confirmation, save recovery and conflict feedback. Access, loading and stale states share the new styling. The idle Next.js development indicator is disabled to keep mobile navigation accessible in preview.
- **Testing:** [local verification](TESTING.md#phase-1-local-verification) passed lint, typecheck, production build, 23 Node tests and 9 browser tests. Reviewed synthetic phone and laptop captures and checked contrast, focus, reflow and local Web Vitals.
- **Boundary:** no schema, OAuth, backend, storage migration or deployment changes. REL-001 and the existing hosted and device checks remain open.

### Phase 0.3 — Permanent documentation

- **Added:** linked product, design, architecture, data, testing, privacy, integration, automation, planning and decision documents in the [documentation index](../README.md#documentation-index).
- **Changed:** Windows setup, operational guidance and agent standards. Preserved both managed Next.js instruction blocks.
- **Security:** documented existing access boundaries, unverified hosted controls and a proposed independent recovery procedure.
- **Testing:** verified the document inventory, relative links, source and schema references, managed instructions and Git scope. Application suites and builds were outside this documentation check.
- **Scope:** documentation only. No runtime fix, schema, configuration, test-suite or deployment change.

## Phase 0.2 — Foundation reliability

Evidence: commit `c14da03`, compared with `a3766c7`. The application was already using versioned writes and mutation receipts. This phase changed the application and verification layers without a SQL migration.

- **Added:** active keyset pagination, separate completed history with an older-page cursor, visible sync time, manual refresh, retry, loading and stale states, and a GitHub Actions CI workflow.
- **Changed:** saves return fresh task data after the write. A sync controller coordinates focus, reads, saves and late responses. Preview storage upgrades existing records to an indexed format. The task editor and planner lifecycle are separate components.
- **Fixed:** the old 1,000-row combined read could hide unfinished tasks behind newer completions. Count-aware reads now handle lower page caps. Missed plans remain visible in Today. Deadline sorting and date-only IST rollover have regression coverage. A failed first read no longer presents a successful empty day.
- **Security:** differentiated missing sessions, denied access, internal failures and unavailable services. Added explicit cookie options, private response headers and a distinct origin error for task saves. Confirmed access loss clears private workspace state.
- **Testing:** expanded domain, simulated API, sync, in-memory SQL and preview browser coverage. The [historical baseline](TESTING.md#evidence-levels) records prior reported results; it is not a new test run.
- **Known limitations:** separate reads can temporarily omit a reopened task. The whole active list still travels in one response. Receipts have no expiry. Reload or access loss discards drafts. Production auth, isolation, device checks and recovery remain open.

## Phase 0.1 — Engineering audit

Owner-reported completion of engineering, architecture and reliability review. The available Git history has no separate audit commit or report. The next commit contains reliability improvements. No independent code release or test result is attributed to the audit.

## Phase 0 — Infrastructure

Evidence: initial commit `a3766c7` and owner-reported deployment context.

- **Added:** Next.js App Router, React, TypeScript, Tailwind, IST task planning with Today, Inbox and All, separate plans and deadlines, create/edit/complete/reopen flows, a local IndexedDB preview and Supabase cloud access.
- **Security:** Google OAuth, verified email and registered owner checks, task RLS, private registration, request receipts, version-checked saves and origin validation.
- **Testing:** initial Node date validation and PGlite owner/replay checks plus a Playwright capture and reload case.
- **Known limitations:** initial cloud retrieval capped a combined list at 1,000 rows. The initial application had no reminder delivery or general offline cloud synchronization.

The project is hosted on Vercel with source in GitHub. Local history alone does not establish current hosted settings or a deployment date.
