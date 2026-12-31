# Architecture

LifeOS is a **modular monolith**: one Next.js application with a server boundary for private requests, a React planner and one application database in Supabase. Tasks, habits, goals, journal and reviews share the workspace and authentication. [Decisions](DECISIONS.md) explains the trade-offs; [database](DATABASE.md) defines storage and [security](SECURITY.md) defines trust boundaries.

## Current system

```mermaid
flowchart LR
  U["Android or Windows browser"] --> P["Next.js App Router /"]
  P --> C["React planner and sync controller"]
  C -->|Configured| R["Route Handlers"]
  C -->|Unconfigured development only| L["IndexedDB preview"]
  R --> S["Server Supabase client"]
  S --> A["Supabase Auth"]
  A <-->|OAuth via browser| G["Google identity"]
  S --> D["Supabase Data API"]
  D -->|SELECT with RLS| T["Tasks, activity and daily focus"]
  D -->|RPC| F["Owner and save functions"]
  F --> T
  F --> H["Habits, rules, logs and corrections"]
  F --> B["Goals, milestones, observations, links and year statements"]
  F --> J["Journal entries, revisions and review evidence"]
  F --> V["Private owner and receipts"]
  R -->|Read-only summary| FT["FitTrack API"]
```

The browser follows OAuth redirects. The planner makes same-origin task, habit, goal and journal requests; the Supabase client runs in Route Handlers. The diagram shows logical calls. React runs in the browser after hydration; Vercel hosts the Next.js app. GitHub Actions verifies repository changes independently of the hosting platform. Hosting settings, environment contents and live schema cannot be inferred from a successful build.

### Technology inventory

| Layer | In use | Boundary |
| --- | --- | --- |
| UI | Next.js 16 App Router, React 19, Tailwind CSS 4, custom CSS, Lucide React | Dynamic root page and client workspace with the [Midnight Iris design system](DESIGN_SYSTEM.md). |
| Contracts | Strict TypeScript, Zod 4 | Shared task, habit, goal, journal, review, write, cursor and response shapes. |
| Data | `@supabase/ssr`, `@supabase/supabase-js`, Supabase Auth, PostgreSQL, RLS, SQL migrations | Cookie-backed user client; database RPC for writes. No ORM. |
| Preview | Browser IndexedDB | Independent development data only. |
| Verification | Node test runner, PGlite, Playwright, ESLint, TypeScript, GitHub Actions | Synthetic local coverage; see [testing](TESTING.md). |

See [package manifest](../package.json), [lockfile](../package-lock.json) and [TypeScript options](../tsconfig.json). The [Edge Function](../supabase/functions/reminders/index.ts) has its own Deno configuration and lockfile. Calendar/Gmail, pgvector and a general automation engine remain outside the implementation.

### Reminders

The authenticated cloud workspace loads [reminder settings](../app/reminders.tsx) on demand using same-origin `POST /api/reminders`. Only an opaque device UUID is saved in local storage. Subscriptions come from PushManager. The server validates the subscription and calls owner RPCs. The app never needs a privileged database key. Updates are blocked while preferences are dirty or a mutation is in flight.

Vercel hosts the Next.js app. One Cron Trigger runs [lifeos-reminder-scheduler](../ops/cloudflare-reminder-scheduler/worker.js) every minute on Cloudflare Workers Free. The Worker POSTs to the authenticated Supabase Edge Function. Supabase PostgreSQL supplies the clock and authoritative rows through service-only RPCs. The [engine](../supabase/functions/_shared/reminder-engine.ts) derives due instants, rechecks eligibility and records per-device results. Edge sends encrypted VAPID Web Push outside transactions; the browser service worker handles display and clicks even when the app is closed. See [endpoint configuration and operations](REMINDERS.md) and [delivery states](AUTOMATIONS.md).

### Installation and updates

The App Router publishes the [manifest](../app/manifest.ts) at `/manifest.webmanifest`. In production [PWA controls](../app/pwa.tsx) register [the worker](../app/sw.js/route.ts) at `/sw.js` with root scope and `updateViaCache: "none"`. Next prerenders its script once per build with a build timestamp. This makes UI-only releases detectable without a version API. Browser update checks are supplemented by checks on visible return, focus or reconnect, at most once per minute.

The worker intercepts only same-origin navigation GETs to the exact launch URL. It fetches the original request with `no-store`, preserving HTTP responses. A network exception returns a self-contained 503 with a link back to `/`. Push and notification-click listeners use fixed copy and same-origin windows. No Cache Storage operations, precaching or background sync. Installation depends on the browser; no worker is required for normal online use.

On first activation the worker claims clients. A replacement waits for old windows to close or an explicit activation message. Only a requesting tab with no open dialog, save, unresolved mutation or offline signal reloads on controller change. Other tabs keep their document and receive a reload action. A failed check, registration or activation offers retry. A ten-second activation timeout cancels the reload request.

## Career and placement tracking

[Career](../app/career.tsx), Today and Upcoming share [useCareer](../app/use-career.ts) and the existing module request controller inside Workspace. [POST /api/career](../lib/career-api.ts) verifies the owner, validates `{}` or a change, calls `save_career` on writes and validates the stable `career_snapshot` result. Keep one in-memory snapshot of applications, histories, requirements and linked tasks. Search, counts and comparison run locally; [career rules](../lib/career.ts) derive agenda items with stable source keys. The full projection includes private details even on Today, although summaries omit notes and pay. Measure response and history growth under REL-008.

One activity can link one task. New links take an open task version or create an unplanned task. The database projects confirmed dates through the task writer, preserving plans and completion. Career refreshes the task controller after activity or archive saves. Upcoming uses the task row for a matching active task deadline, otherwise the activity itself. Existing task reminder activation, suppression and final dispatch rules apply unchanged. A linked task can be completed independently. Career adds no fields to frozen reviews or push payloads.

[Preview](../lib/local-career.ts) adds a `career` store and unique multi-entry task index to `lifeos-local-v1` v4. The same IndexedDB transaction checks application versions and receipts, updates affected task records and saves the new application. A task-only write cannot edit a linked deadline. No preview data is merged into cloud mode.

## Goals and linked actions

[Goals](../app/goals.tsx) and Today use [goal state](../app/use-goals.ts) inside the authenticated workspace. Goals and habits share [request handling](../app/use-module.ts) for superseded reads, resume, retries, conflicts and access loss, with independent state. [POST /api/goals](../lib/goal-api.ts) accepts `{}` or a change, calls `save_goal` for writes and validates `goal_snapshot`. The snapshot includes goals, all evidence and revisions, linked tasks and vision statements. Goal filters, charts, board years and progress use [pure rules](../lib/goals.ts) locally. One response must fit memory and hosting limits, including on Today. See REL-008.

Task options use active and paged completed rows; linked tasks are returned even beyond those pages. Prefer the higher source version. Habit information comes from the current habit read and can fail independently. Open the existing task editor or habit history by ID. No source completion updates goal evidence. [Preview](../lib/local-goals.ts) uses `lifeos-goals` v1 with transactional records and receipts. It reads stable source IDs from the original stores separately; there is no cross-database transaction or source deletion.

## Journal, reviews and personal timeline

[Journal](../app/journal.tsx) and the compact Today journal links use [workspace state](../app/use-journal-workspace.ts) and [useJournal](../app/use-journal.ts). [POST /api/journal](../lib/journal-api.ts) authorizes the owner, validates a list, entry, review or export query plus an optional change, calls `save_journal` for writes and reads one `read_journal` result. [Journal rules](../lib/journal.ts) define strict item, query, request and result schemas and reject snapshots that do not match the request; [review rules](../lib/reviews.ts) define periods, prompts, IST ranges, evidence summaries and combined consistency.

`useJournalWorkspace` owns tab, filters, entry/review selection and export state. Entries list non-review records using a date range, type, archived flag, search term and `(day,id)` cursor; SQL returns at most 21 rows and the first 20 render with a look-ahead for more. Search stays in the POST body. Entry detail can show any saved revision; editing locks date and type and appends prior versions. Timeline lists only entries explicitly flagged for it. Today links open entries, morning reflection or evening review without copying journal text into Today or task review summaries.

A review's day is its IST period start (Monday week, calendar month, quarter, year; a single day for Day and Morning). Morning has three private prompts and stores no evidence. Day has four prompts and Week through Year one; saving a new review captures the current evidence snapshot, editing writing keeps the stored snapshot, and Refresh evidence (`capture: true`) appends a revision with fresh evidence. The snapshot records task aggregates from `task_activity` (distinct completed tasks, completions, reopenings, reschedules), habit definitions, applicable dated rules and logs filtered through the shared consistency rules, and goal observations (latest revision per entry whose corrected date falls in the period) plus completed milestones. Evidence excludes future days and unresolved today, and Morning never captures metrics. Habit names and goal details needed for review remain in the private snapshot; task titles and journal writing are never included.

Export is lazy: opening the Export tab does not query, Prepare export sets the applied options and runs the query, and results hide whenever form options differ. Metadata responses include dates, types, moods, flags, versions and capture times only; entry text, review writing and evidence appear only when Include content is explicitly selected. No export request occurs on typing or option changes.

Development uses separate IndexedDB storage [local-journal](../lib/local-journal.ts) `lifeos-journal` v1 with `entries`, `revisions` and `receipts` stores and local evidence calculation. Cloud errors never switch to preview.

## Habit reads and synchronization

The task controller gates the private workspace. Once open, [useHabits](../app/use-habits.ts) manages independent loading, refresh, errors, retries and drafts on Today and Habits. An unavailable habit service leaves task actions usable. Manual refresh, focus, resume, IST rollover and successful writes refresh the visible projection. Superseded reads cannot overwrite newer results. Current 401 or access-denied 403 from either transport clears the entire workspace. Origin mismatch preserves drafts.

`POST /api/habits` takes a selected day, optional detail ID and optional change in JSON. [Habit API](../lib/habit-api.ts) validates the request, uses the owner session for `save_habit` if needed and reads `habit_day` in one SQL statement. A read failure after commit can be retried with the same change UUID. A conflict refreshes data and leaves the editor for reconciliation. [Habit rules](../lib/habits.ts) validate the projection and compute date-specific statuses and ratios.

Daily reads return definitions, relevant schedule versions and one date of logs. Detail includes the selected month and week for one habit, corrections for the inspected day and two lifetime streak totals. SQL expands elapsed schedule intervals for this aggregate only; no future materialization. Definition count, lifetime compute and one day's correction count can grow. Measure on staging before expanding analytics.

Development uses [separate IndexedDB storage](../lib/local-habits.ts) `lifeos-habits` v1. A readwrite transaction covers receipts, definitions with inline rules, logs and corrections. One readonly snapshot reads the day's index plus the inspected habit's history for a local streak calculation. Cloud errors never cause a switch to preview.

## Request lifecycle and responsibilities

| Entry point | Current responsibility |
| --- | --- |
| [Root page](../app/page.tsx), [layout](../app/layout.tsx) | Force dynamic rendering at `/`, select mode, map sign-in notices and set robots metadata. No task payload in the initial page. |
| [Identity](../app/identity.tsx) | Shared access screen, mark and theme switch. The layout reads the one-year `lifeos-theme` cookie for first paint; only `light` overrides dark. This preference confers no access. |
| [Planner](../app/planner.tsx), [task list](../app/task-list.tsx) | Render one responsive workspace, filters, sync and access states. Group already-sorted rows; memoize unchanged rows across clock ticks. |
| [Editor](../app/task-editor.tsx) | Native modal dialog with in-memory form fields, validation, discard confirmation, save recovery and focus restoration. |
| [Planner hook](../app/use-planner.ts), [sync](../lib/sync.ts) | Manage lifecycle, clock, request ordering, retries and state transitions. |
| [Task rules](../lib/tasks.ts) | Contracts, date semantics, view predicates and active sorting. Keep these rules independent of React and transport. |
| [Server helpers](../lib/server.ts), [access](../lib/access.ts) | Configuration presence, SSR client and cookie adapter, authorization, error mapping and private headers. |
| [Task route](../app/api/tasks/route.ts), [task API](../lib/task-api.ts) | Guard the HTTP boundary, authorize, validate, read pages or call the mutation function. |
| [Habit](../app/api/habits/route.ts), [goal](../app/api/goals/route.ts) and [journal](../app/api/journal/route.ts) routes | Use the same origin, authorization, validation, private headers and error mapping for their module projections. |
| [Journal UI](../app/journal.tsx), [editor](../app/journal-editor.tsx), [feedback](../app/journal-feedback.tsx) | Render entries, timeline, reviews and lazy export; native modal keeps drafts so retries remain safe. |
| [Preview adapters](../lib/local.ts) | Substitute an IndexedDB transaction for the network request in local mode for tasks, habits, goals and journal. |
| [FitTrack contract](../lib/fittrack.ts), [route adapter](../lib/fittrack-api.ts) and [route](../app/api/fittrack/route.ts) | Validate the strict v1 summary, same-origin owner request and server-only HTTPS configuration before one bounded upstream GET. |
| [Health hook](../app/use-health.ts) and [views](../app/health.tsx) | Hold private summaries in memory, deduplicate reads, clear on loss or date mismatch and render Health plus Today's compact summary. |

1. On `GET /`, `ready` requires all four [server settings](../README.md). If incomplete in development, select preview. Outside development, show setup incomplete. Configured mode always uses cloud requests, including on a developer laptop.
2. The client opens in loading state. On visible mount the hook sets the clock and asks the controller to load. Authenticated access is determined by the API. A page shell alone grants no access.
3. The controller validates the returned snapshot before rendering. Active ordering uses deadline date/time, descending priority, plan date/time and ID. Absent dates/times sort last. Today partitions this list by due date, focus, plan and missed plan; the scheduled group sorts by time first. The weekly agenda uses the relevant time then ID. Completed pages retain server order.

### Authentication

`POST /auth` checks readiness and exact `Origin`. [Sign-in](../app/auth/route.ts) starts Google OAuth via Supabase, using the app callback. Google redirects to Supabase, which redirects to [GET /auth/callback](../app/auth/callback/route.ts). The handler exchanges the PKCE code for a session, verifies `getUser()`, Google provider, confirmed owner email and `life_owner()`, then redirects with 303. Access denial at callback triggers local sign-out. Failure redirects use fixed notices. Posting a `logout` field signs out the local session. The workspace requests `Prefer: return=minimal` and treats only a private 204 as confirmed. It clears access and sends a content-free sign-out signal to other tabs via BroadcastChannel where supported. Ordinary form posts retain the redirect flow.

Each task request creates a server client using the request cookie jar. The adapter writes refreshed cookies when supplied by Supabase. Both reads and writes repeat authorization. The database independently enforces UUID ownership. [Security](SECURITY.md) covers the different guarantees at each layer.

### Database access and pagination

- The planner sends `POST /api/tasks` with a validated `query` (IST date, optional filters or activity task ID), optional `before` cursor or a change. This keeps search terms out of URLs. Legacy GETs and writes without a query retain the earlier response projection. Active rows use `done=false`, ascending immutable `id`, `id > last`, requests of up to 1,000 and exact remaining counts. Short pages can still have successors. Missing counts, impossible count/page combinations or a non-advancing active cursor fail explicitly.
- Completed rows use `done=true`, descending `(updated_at, id)`, up to 30 per page. `GET /api/tasks?updated_at=…&id=…` validates the cursor and reads strictly older tuples. Keep PostgreSQL timestamp precision. Completed history is ordered by **update**, so editing a completed task can move it.
- `planner_day` returns the owner's revision, focus and latest recorded completion per task for one IST day, including currently reopened items. Active, recent and optional per-task activity reads follow in parallel. A final `planner_revision` must match the opening revision. A changed revision or duplicate between active and completed returns retryable 503 (REL-001). Separate cursor reads remain live, so edits can change later pages. Refresh for current ordering.
- Full responses contain `active`, `completed`, `next`, plus `daily` for planner queries and `history` when requested. Active search uses the complete snapshot. Completed search uses typed `search_completed` RPC parameters with literal substring matching before paging. Only validated timestamps and UUIDs enter the PostgREST cursor expression. Calendar-day completions come from events, independent of history page position.

### Task mutation

```mermaid
sequenceDiagram
  participant UI as Planner
  participant Sync as Sync controller
  participant API as POST /api/tasks
  participant DB as Supabase
  UI->>Sync: Submit task with id and version
  Sync->>API: Send item and request UUID
  API->>API: Check configuration and origin
  API->>DB: Verify user and owner
  API->>API: Validate change
  API->>DB: save_task or save_focus(item, request_id)
  alt Accepted or identical replay
    DB-->>API: true
    API->>DB: Read active and recent completed pages
    API-->>Sync: Snapshot or read failure
  else Stale edit or request mismatch
    DB-->>API: SQLSTATE 40001
    API-->>Sync: 409
    Sync->>API: Refresh latest tasks
  end
  Sync-->>UI: Confirm save or retain authorized draft with feedback
```

The planner assigns a permanent UUID when it opens a new draft; toggling uses the existing task ID and version. The controller assigns a separate request UUID and reuses it only for an identical pending change. The [database function](DATABASE.md#write-contract) commits the receipt and write together. The subsequent read can fail after commit. An unconfirmed save therefore needs a safe retry. A successful full response replaces loaded history with the first page. A conflict refreshes stored data; the owner reconciles edits manually.

### Synchronization, caching and failure handling

- `focus`, `pageshow` and visible `visibilitychange` update the clock and request a read unless busy or within three seconds of the previous focus request. The 15-second visible timer also refreshes on IST date rollover. Manual refresh can supersede a read. There is no background polling or real-time subscription.
- The controller aborts superseded reads and checks request identity even when cancellation is ignored. Saves supersede reads and block competing work. Disposal invalidates pending responses. An older-history read appends unseen IDs without advancing **Last sync**. Only a successful full read or save advances it.
- Cloud fetch uses `cache: "no-store"`; task and auth handlers return private, no-store responses including handled failures and redirects. Current cloud data and drafts live in memory. An `online` event requests fresh authorized task and visible module reads even within the focus debounce period. A read waits for any in-flight save in that module. Only an explicit retry can resend a failed change.
- First-load failure offers retry without a false empty day. A failed refresh keeps the last list and warns that it may be stale. Failed saves can be retried while pending. A genuine access loss unmounts private UI, including drafts, and clears pending state.
- **Health uses a separate read-only lifecycle.** `useHealth` is enabled only for the visible Today or Health destination in configured, online mode. One in-flight request is reused across navigation and refresh; focus/resume reads are throttled to three seconds and no polling runs. A 429 sets a bounded local retry delay. A successful full read replaces the snapshot; any source failure, malformed response, date mismatch, offline transition, leaving the authorized workspace or IST rollover clears private values. A late response cannot restore state after cleanup because its request controller is checked and discarded on day/tab cleanup. Sign-out unmounts the workspace and aborts pending reads. The last successful refresh time remains as memory metadata, including after a later failed attempt.
- **FitTrack boundary.** `POST /api/fittrack` requires exact configured origin, confirmed Google owner and registered owner UUID, then requires no query or body content. Authorization precedes body validation and all FitTrack traffic. The server validates `FITTRACK_API_URL` as a root HTTPS origin and the token as 64 hex characters, then sends one bearer GET to the fixed `/api/v1/integrations/lifeos/summary` path with `cache: "no-store"`, credentials omitted, redirects rejected and an eight-second deadline. Up to 16 KiB of JSON is accepted with strict nested keys, enums, integer/number bounds, millisecond UTC timestamps and IST-date coherence. Sanitized status/error-code responses distinguish configuration (503), credential rejection (502), rate limiting (429 with bounded Retry-After), timeout (504), network/source (502/503), unsupported version (502), invalid payload (502) and date mismatch (502). No upstream text or headers are forwarded, and credentials are never logged. Invalid responses or source unavailability clear the client snapshot. Upstream 401 maps to a private FitTrack credential error, not a LifeOS 401, so it cannot trigger sign-out. A current-day snapshot is not a transactional history or a device synchronization watermark.

| Task HTTP status | Interpretation and handling |
| --- | --- |
| 400 | Invalid change or cursor; correct input. |
| 401 | Missing or invalid session; return to sign-in. |
| 403 | Denied identity or permission; clear access. A write tagged `X-LifeOS-Error: origin` instead blocks saving while preserving the open workspace. |
| 409 | Stale edit, duplicate create ID or mismatched replay; refresh and review. |
| 500 | Unexpected failure or invalid service result; do not assume success. |
| 503 | Incomplete configuration, upstream unavailability, throttling or detected overlap; check setup or retry. |

### Preview differences

IndexedDB `lifeos-local-v1`, version 4, stores `tasks`, `requests`, `focus`, `activity` and `career`. The `byState` index uses state, update time and ID. First open upgrades v1 tasks with an epoch ordering placeholder; it conveys no completion time. v2 rows retain their ordering. Close blocking old tabs. One transaction checks versions and stores events and serialized receipts. Legacy boolean receipts can confirm only request identity. Preview uses browser timestamps, scans completed cursors for matches and never merges with the cloud. Habits use `lifeos-habits` v1, goals `lifeos-goals` v1 and journal `lifeos-journal` v1; each keeps its own receipts and never deletes source records.

## Growth plan

**Proposed structure**, introduced only as modules justify it:

```text
app/                  pages, layouts, HTTP handlers and composition
components/ui/        shared interaction primitives and tokens
modules/
  tasks/              domain rules, use cases, adapters and task views
  today/              projections of authorized module data
  habits/             schedules, occurrences and corrections
lib/                  genuinely shared access, time and validation utilities
integrations/         server-only provider adapters
supabase/migrations/  ordered SQL changes
tests/                cross-module and browser regressions
```

Keep each domain responsible for validating and writing its records. Today and analytics read projections with provenance and freshness. Link records by stable identifiers; avoid copying independent editable versions. Google owns identity, Supabase Auth manages app sessions and LifeOS owns planner state. FitTrack remains authoritative for fitness and nutrition. Future adapters should request narrow permissions, normalize provider data and fail independently; see [integrations](INTEGRATIONS.md).

There are no application background jobs today. Add [scheduled or event-driven work](AUTOMATIONS.md) only with replay protection, bounded retries and visible failures. Consider database scheduling or an isolated function for a demonstrated need. Keep deployment and operations small; microservices, Kubernetes and a message broker add no current benefit.

**Measure before scaling.** Track query plans and latency on synthetic growing collections, exact-count cost, bytes per snapshot, client memory, rendering time and receipt volume. The current active loop aggregates everything before returning. Evaluate a consistent read and query-specific indexes, then bounded client pagination if necessary. Preserve access checks, visibility of older active tasks and deterministic cursors. Check current Vercel and Supabase quotas before depending on capacity.
