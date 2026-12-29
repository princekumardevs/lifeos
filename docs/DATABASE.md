# Database and data contracts

Run [tasks](../supabase/migrations/202612220001_tasks.sql), [daily planning](../supabase/migrations/202612270001_daily_planning.sql), [habits](../supabase/migrations/202612270002_habits.sql), [goals](../supabase/migrations/202612270003_goals.sql) and [journal/reviews](../supabase/migrations/202612270004_journal_reviews.sql) in order on a new project. Supabase supplies `auth.users`, `auth.uid()` and roles. Confirm installed state separately.

## Phase 8 upgrade order

1. Verify the six earlier migrations through Phase 7B, including dispatch eligibility, owner registration, PostgreSQL roles and function ownership. Rehearse on an isolated populated staging copy with synthetic fixtures. Before an authorized rollout verify an encrypted backup and isolated restore. Drain writes, record prior row inventories, task versions, frozen evidence, receipts and reminder state securely. Stop on drift.
2. Apply only [202612280002_career.sql](../supabase/migrations/202612280002_career.sql) once, transactionally. Allow a short DDL lock on `tasks` for the deadline guard. No backfill or seed. Reconcile prior tables, three empty RLS tables, trigger, qualified functions, effective grants, PostgREST visibility and owner/denial probes. Do not rerun Phase 7B or change the scheduler.
3. Deploy the matching app after separate approval. Refresh clients; verify access, independent roles, edits and replay, archive/restore, deadline amendments, an active linked task and suppression after cancellation. Check existing task-only changes and reminders. See [acceptance](TESTING.md#phase-8-local-verification).
4. On SQL failure verify transactional rollback. After commit revert the app to the prior build, reload clients and keep the schema, history, task projections and receipts intact. Old clients cannot change guarded deadlines; pause those edits and use a reviewed forward fix. Do not drop tables or restore over newer writes. Preview v4 is development-only; older builds opening v3 require an isolated browser profile.

### Career contract

- `career_applications` uses `(owner_id,id)` and one positive version. Its bounded profile includes optional organization and role, an ISO application day and references. Offer fields are independent, with exact decimal strings (up to 12 whole and two fractional digits), currency, document statuses and terms. Omitted amounts stay unknown. Stage transitions start on creation, append on actual changes and carry server instants. Archive is reversible.
- `career_activities` and `career_checks` use `(owner_id,application_id,id)` with composite parent keys. Activities keep status, optional date and IST minute, reference, prior details on amendment and an optional unique owner/task reference. Confirmed requires a day. Acceptance and joining dates live here. Checklists store requirement, status, optional confirmed due date and reference only.
- `save_career` checks `life_owner()`, derives identity, records `{career:item}` in private receipts, locks the application, checks versions and commits together. Exact retries return before effects. Stale versions or mismatched receipt payloads raise `40001`. New tasks and deadline changes use `save_task` in the same transaction. An active confirmed activity projects its day/time; all other states, archive and unlink clear the projection. The guard rejects competing direct deadline edits (`P0002`, task API 422). Unrelated task fields retain their existing semantics.
- `career_snapshot()` uses invoker permissions and one stable read. RLS grants authenticated registered owners SELECT only. Public, anonymous and service role access is revoked on the new objects. Include the three tables, trigger, functions, grants and private receipts in recovery; preserve owner mappings through both composite references.

## Phase 7B reminders

After journal/reviews, including on an existing Phase 7A installation, apply only [202612280001_reminders.sql](../supabase/migrations/202612280001_reminders.sql) once in one transaction. It creates five empty RLS tables and related functions and indexes, leaves prior schemas and rows in place and installs no schedule. Verify the existing singleton owner first. Rehearse backup, migration and rollback per [operations](REMINDERS.md).

| Table | Contract |
| --- | --- |
| `reminder_preferences` | One row per owner, optimistic version, enabled instant and per-category activation boundaries, times, lead and quiet interval. An absent row projects the disabled defaults. |
| `push_subscriptions` | Composite owner and device key, unique active SHA-256 endpoint fingerprint, activation and update instants. Up to 20 active. Revocation wipes endpoint and key material. |
| `reminder_occurrences` | Unique `(owner_id, category, local_day, source_id, due_at)`, revision and UTC expiry. Review sources use stable category UUIDs, tests use request IDs. No source content. |
| `reminder_deliveries` | Unique owner, occurrence and device. Composite foreign keys, sanitized outcome and reason, attempt count, token, dispatch marker and lease. Partial indexes for pending due times and expired leases. |
| `reminder_scheduler` | Owner's last attempt and last successful completion. Success within the preceding ten minutes is healthy. |

Direct grants to PUBLIC, anon, authenticated and service_role are revoked. Definer functions use an empty search path. Authenticated callers must satisfy `life_owner()` for `reminder_snapshot`, `save_reminder_settings`, `register_push_device`, `remove_push_device` and `queue_test_reminder`. The last four write idempotency receipts; registration receipts contain hashes, name and UUID only. Settings conflicts and request mismatches raise `40001`. The owner projection allows 20 devices and 50 recent delivery outcomes.

Only service_role can execute the worker RPCs as an application role: `reminder_worker_state`, `reminder_sync_occurrences`, `reminder_reconcile_occurrences`, `reminder_claim`, `reminder_begin_send`, `reminder_finish`, `reminder_heartbeat`. They derive the singleton owner. Heartbeats prune occurrences due more than 30 days ago and their deliveries, plus unreferenced subscriptions revoked over 30 days ago. Private receipts follow existing retention. Include these tables in encrypted backups. After restoring, keep scheduling stopped until stale subscriptions and possible duplicate deliveries have been reviewed.

Phase 7B.1 keeps the RPC signatures. Reconciliation and `reminder_begin_send` share `life_private.reminder_eligibility`, with no application-role execute grant. After locking the claimed delivery, begin-send reads the owner, subscription, occurrence, preferences and relevant source rows in one snapshot. `true` commits the dispatch marker and attempt before external I/O. On `false` the worker must neither send nor finish: SQL has settled the rejection or the worker lacks authority to start. A later sync can restore a source that becomes eligible again before reconciliation, limited to unattempted cancellations on eligible devices. See [interruption and delivery limits](AUTOMATIONS.md#delivery-and-interruption).

## Phase 6 upgrade order

1. Rehearse on synthetic staging from both an empty project and a populated Phase 5. Confirm PostgreSQL 15+, schema, roles, function ownership, independent encrypted backup and tested recovery. Obtain release authorization separately.
2. Pause writes and drain requests. Verify installed migrations and record counts, versions, checks of owner, revision, receipts, tasks, focus, activity, habits, rules, logs, corrections, goals, steps, observations, links and year statements securely. Stop on drift.
3. Apply **only `202612270004_journal_reviews.sql`**, once as one transaction. It creates two empty tables, indexes, policies and three functions; no seed or changes to earlier rows or functions. Check owner-only RLS, revoked direct writes and execute grants, and PostgREST visibility for `review_evidence`, `save_journal` and `read_journal`.
4. Deploy the matching app after verification. Refresh clients; check sign-in, isolation, private list/search/entry/review/export responses, revisions, archive/restore, timeline, review captures, refresh evidence, competing edits, lost-response replay and export content opt-in with approved synthetic records. Recheck tasks, habits and goals before resuming use.
5. On failure verify transactional rollback. After commit, roll the app back to Phase 5 if necessary, retain journal data, revisions and receipts, and repair via a reviewed forward migration.

## Journal and review contract

- `journal_entries` stores entries and period reflections together under `(owner_id,id)`. `day` is the entry date or IST period start; `kind` covers seven entry types and six review kinds. Review rows disallow title, mood, archive and timeline flags; non-Morning reviews require frozen JSON `evidence` and Morning forbids it. A partial unique index allows one review per `(owner_id,kind,day)`. `body` is a text array of 1 prompt for Week–Year, 3 for Morning and 4 for Day, with a combined 20,000-character limit. The index by date supports newest-first owner lists.
- `journal_revisions` stores `(owner_id,id,version)` snapshots of the prior row before each update. Every edit, archive/restore, timeline change and review refresh appends the previous state and increments the row version; no row is deleted. Revisions reference the entry with composite ownership.
- `save_journal(item, request_id)` records a `{journal:item}` private receipt, derives identity, validates fixed fields and canonical period starts, locks the entry and enforces version/identity/kind locks. New Day–Year reviews call `review_evidence`; edits keep the frozen snapshot unless `capture` is true, in which case fresh evidence is stored in a new version. Morning rejects capture. Archives and timeline changes are ordinary flag updates. Replays return before side effects; mismatches and stale versions raise `40001`.
- `review_evidence(first_day, period)` returns bounded JSON for one IST period: task aggregates from `task_activity` (distinct completed task IDs, completions, reopenings, reschedules), habit definitions with rules effective through the period end, habit logs through today, and goals with the latest observation revision per entry inside the range plus dated milestone completion events. It requires an owner and rejects non-period starts or future periods. Task titles and note text are omitted; habit/goal source names needed for the review remain.
  - Count each `done=true` event on its IST date, including milestones later reopened or archived. A goal starting after the period appears only if it has an in-period completion. The next action still uses the first open, unarchived milestone.
  - `STABLE` gives the separate source queries one snapshot per capture. With the default `VOLATILE`, successive queries at Read Committed could see different commits. `statement_timestamp()` anchors `captured` and the IST date to the start of the statement. Separate requests can see different snapshots.
  - `SECURITY INVOKER` preserves the caller's privileges. Direct reads use owner RLS; when called by the definer `save_journal`, the function still checks `life_owner()` and scopes sources to `auth.uid()`. Only initial saves and explicit refreshes store new evidence.
- `read_journal(q)` is an invoker function returning one of four strict projections: a list (max 21 rows, `(day,id)` cursor, filters and substring search in SQL), an entry with current or historical revision, a review with live current evidence and saved row/revision, or an export with metadata only by default and content only when requested. All queries require `life_owner()` and owner filters.
- RLS grants authenticated owner-only SELECT on both tables; direct writes are revoked. Only authenticated users receive execute grants on the three functions. Verify hosted grants and expose `save_journal`/`read_journal` only through the same-origin, private no-store journal API.

## Phase 5 upgrade order

1. Rehearse on synthetic staging from both an empty project and populated Phase 4. Confirm PostgreSQL 15+ (`UNIQUE NULLS NOT DISTINCT`), schema, roles, function ownership, independent encrypted backup and tested recovery. Obtain release authorization separately.
2. Pause writes and drain requests. Compare installed migrations and capture counts, versions and checks of owner, revision, receipts, tasks, focus, activity, habits, rules, logs and corrections securely. Stop on drift.
3. On Phase 4 apply **only `202612270003_goals.sql`**, once as one transaction. It builds a unique `(owner_id,id)` task index for the foreign key; allow time for the index build and write lock. No seed, record updates or replacements of earlier functions. Check unchanged data, five empty tables, owner-only RLS, revoked writes and PostgREST visibility/permissions for `goal_snapshot` and `save_goal`.
4. Deploy the matching app with existing settings after verification. Refresh clients; check sign-in, isolation, competing edits, lost-response replay, source links, history and statement persistence with approved synthetic records. Recheck tasks and habits before resuming use.
5. On failure verify transactional rollback. After commit, roll the app back to Phase 4 if necessary, retain new data and receipts, and repair via reviewed forward migration.

## Goal contract

- `goals` uses `(owner_id,id)` and one integer version. `save_goal` derives the owner, records `{goal: item}` in private receipts, locks the parent and compares its version before any child mutation. Replays return before changes; mismatches and stale edits raise `40001`. Goal writes leave planner revisions and habit versions alone.
- `goal_observations` appends `(owner_id,goal_id,seq)` rows with stable entry UUID, absolute value, IST day, note and write instant. `seq` is the new parent version. The latest revision per entry wins; sort by corrected day then original sequence. Dates run from goal start through today, including measurements after a deadline. Signed quantities support ±1 billion and three decimal places.
- `goal_milestones` has a per-goal UUID, name, date, order, archive flag and an ordered array of completion/reopening events appended only by the RPC. Observations or any such event permanently lock start, kind, baseline, target and unit. Archiving never deletes evidence.
- `goal_links` references one task or habit per row. Composite owner keys enforce identity even for the privileged writer. Unlink removes just that relationship. `goal_visions` has a separate version per owner and calendar year (1–9999); clearing the text retains the version.

## Phase 4 upgrade order

1. Rehearse the full sequence and a populated Phase 2 upgrade in isolated staging with synthetic data. Verify authorization, independent encrypted backup and restore, function ownership, concurrent clients and PostgREST exposure. Obtain separate release approval.
2. Pause writes, drain requests and record counts, owner mapping, planner revision and sample task versions, focus, events and receipts securely. Confirm the first two migrations are installed. Stop on schema divergence.
3. On Phase 2 apply **only `202612270002_habits.sql`**, once, transactionally. No seed, task DDL, owner change or backfill. Reconcile existing data and revision, confirm four empty tables, RLS, SELECT-only owner access, grant restrictions, anonymous and non-owner denial, and schema cache visibility for `habit_day` and `save_habit`.
4. Deploy the reviewed app after database verification, preserving the four environment settings. Refresh tabs. Verify sign-in/out, denial and an approved synthetic habit creation, correction, retry and competing edit on Android and Windows. Recheck planning and focus before resuming normal use.
5. On SQL failure verify rollback. After commit, revert the application to Phase 2 if needed, retain tables, logs and receipts and use a reviewed forward migration for fixes. Never rerun old SQL or drop data to roll back the app.

## Habit contract

- `habits` uses `(owner_id,id)` and a version, fixed type and start, current name/description, routine, order and exclusive retirement date. `habit_rules` adds inclusive `effective` to that key. The latest applicable row supplies ISO weekdays (1–7), target and unit. New rows start today or later. Changes use the later of tomorrow and start; repeated edits replace only a pending rule. Retirement tomorrow can cancel a future start.
- `habit_logs` has one versioned row per owner, ID and day, with timestamp. `amount` carries a nonnegative numeric value; positive targets and amounts support up to three fractional places and a maximum of one billion. Duration uses `min`. Explicit outcomes are `done`, `failed`, `excused`, `unlogged` (undo retains the version). Rest is derived. The write RPC checks the applicable schedule and IST date, including when correcting a retired habit.
- `habit_corrections` references the log and adds prior version to the key. Each replacement copies the old result and amount and stamps the correction. First historical entry records prior absence as version 0. History, log and `life_private.receipts` insert commit together. A `{habit: item}` envelope separates task and focus payloads. Replay returns before side effects; mismatched reuse raises `40001`.
- `save_habit` derives identity, checks `life_owner()` and locks the habit before checking versions. Competing creates use the unique key. Each date has independent log versions; definition edits compare the habit version. A concurrent rule edit cannot change a loggable day's target. One stable invoker `habit_day` statement reads the entire projection under RLS. Habit writes leave `planner_revision` unchanged. No task pages depend on habit state.

## Phase 2 upgrade order

1. Rehearse both a clean install and a populated upgrade on isolated synthetic staging. Verify roles, owner identity, schema and function ownership. Compare old and new task IDs, versions, plan and deadline pairs, completion times and receipt replay. Exercise competing task and focus requests with separate sessions.
2. Before any authorized production change, verify independent encrypted backup and isolated recovery. Pause writes and drain in-flight requests. Record pre-change counts and check the initial migration is installed. Never rerun it on a populated project.
3. Apply only `202612270001_daily_planning.sql` once to an existing initial schema. It runs as a transaction. Check the schema cache exposes the new RPCs, reconcile prior values and confirm one imported event per previous completed row with a known completion timestamp. Verify RLS, grants and denial of direct writes. The old app can continue using its existing column projection and function signature.
4. Deploy the new app only after database verification. Confirm canonical origin and redirects, signed-out 401, owner access, isolation, saves, search, history, rollover and focus across devices. Reopen old tabs. Use only approved synthetic checks.
5. If the transaction fails, verify rollback before retrying. After commit, roll the application back to the previous build if needed, keep the additive schema and reload clients. Correct database defects with a reviewed **forward migration**. Never drop history or reset records to reverse a release.

## Task relational model

```mermaid
erDiagram
    AUTH_USERS ||--o| PRIVATE_OWNER : registers
    AUTH_USERS ||--o{ PUBLIC_TASKS : owns
    AUTH_USERS {
        uuid id PK
    }
    PRIVATE_OWNER {
        boolean singleton PK
        uuid uid FK,UK
        bigint revision
    }
    PUBLIC_TASKS {
        uuid id PK
        uuid owner_id FK
        text title
        text description
        text priority
        text category
        date planned
        text time
        date cutoff
        text deadline
        boolean done
        timestamptz completed_at
        integer version
        timestamptz updated_at
    }
    PRIVATE_RECEIPTS {
        uuid owner_id PK
        uuid request PK
        jsonb payload
        timestamptz created_at
    }
```

Names above represent schema-qualified tables below. Only the referenced identity key is shown for `auth.users`. Receipts are intentionally drawn without a relationship line: the function supplies the owner UUID, but the schema declares **no receipt foreign key**, including to tasks.

### Tables and constraints

| Table and column | SQL type | Null allowed | Constraint or meaning |
| --- | --- | --- | --- |
| `life_private.owner.singleton` | boolean | No | Primary key, default `true`, `check(singleton)` permits only true. At most one registration. |
| `life_private.owner.uid` | uuid | No | Unique FK → `auth.users(id)`. The verified owner’s Auth UUID. |
| `life_private.owner.revision` | bigint | No | Starts at zero. Each new accepted task or focus mutation increments it in the same transaction. |
| `public.tasks.id` | uuid | No | Primary key supplied by caller; stable across updates. |
| `public.tasks.owner_id` | uuid | No | FK → `auth.users(id)`, derived from `auth.uid()` in the write function. |
| `public.tasks.title` | text | No | SQL checks `length(trim(title))` from 1 through 120. |
| `public.tasks.description` | text | Yes | Optional details, up to 2,000 characters. |
| `public.tasks.priority` | text | No | `none` (default), `low`, `medium`, `high`, `urgent`. |
| `public.tasks.category` | text | Yes | Free text, up to 40 characters. No assignment during upgrade. |
| `public.tasks.planned` | date | Yes | Intended work day. |
| `public.tasks.time` | text | Yes | Plan time, 24-hour `HH:MM`; requires `planned` when present. |
| `public.tasks.cutoff` | date | Yes | External deadline date. |
| `public.tasks.deadline` | text | Yes | Deadline time, same format; requires `cutoff` when present. |
| `public.tasks.done` | boolean | No | Completion state; supplied explicitly. |
| `public.tasks.completed_at` | timestamptz | Yes | Timestamp of current completion, maintained by the function. |
| `public.tasks.version` | integer | No | Positive stored version. Zero is the creation signal in input only. |
| `public.tasks.updated_at` | timestamptz | No | Default `now()`; refreshed on successful update. |
| `life_private.receipts.owner_id` | uuid | No | First part of primary key. |
| `life_private.receipts.request` | uuid | No | Second part of primary key; client mutation identifier. |
| `life_private.receipts.payload` | jsonb | No | Task input, focus or habit envelope with the expected version. |
| `life_private.receipts.created_at` | timestamptz | Yes | Default `now()`; function supplies `now()`. |

`public.task_activity` stores a generated ID, owner and task FKs, kind, timestamp, and old/new plan date and time on rescheduling. The activity indexes support task lookup and the dated completion subset. Only the old row’s trustworthy `completed_at` on completed tasks is imported. No old edits, reopenings or reschedules are inferred.

`public.daily_focus` has one row per `(owner_id, day)`, a version and up to three distinct task UUIDs. The only permitted writer checks task ownership and current IST date, accepts an active task for selection and allows removal after completion. Version-zero creates use the unique key; subsequent updates check version, membership and capacity in the update predicate. Empty rows retain version history. A selection never edits the task.

### Ownership, functions and permissions

- `life_private` schema privileges are revoked from `PUBLIC`, `anon` and `authenticated`. No direct app grants or RLS policies are declared on its two tables. Keep this schema private.
- `public.tasks` has RLS enabled. The migration revokes all table privileges from those three roles and grants `SELECT` to `authenticated`. Policy `read_own` requires **both** `owner_id = auth.uid()` and `public.life_owner()`. No direct client insert, update or delete grant or write policy is provided.
- `public.life_owner() → boolean` is a stable SQL `SECURITY DEFINER` function checking whether `auth.uid()` matches the private registration. It checks UUID only. Google identity and verified email are enforced in the application.
- `public.save_task(item jsonb, request_id uuid) → boolean` is a PL/pgSQL `SECURITY DEFINER` function. Its explicit owner check and owner-scoped updates are essential because it executes with definer privileges. Both functions set an empty `search_path`, qualify relations, revoke execution from `PUBLIC` and `anon`, and grant execution to `authenticated`.
- Both planning tables use the same authenticated owner-only SELECT policy as tasks. Direct writes are revoked. `save_focus` and `planner_revision` use definer privileges with empty search path and owner checks. `planner_day` and `search_completed` use invoker privileges with RLS. All RPCs revoke anonymous and public execution. Verify hosted grants independently.

### Write contract

1. [Task validation](../lib/tasks.ts) requires a strict item with UUID, trimmed title, nullable date/time pairs, boolean `done` and nonnegative 32-bit version. Dates are ISO calendar dates excluding year zero. The change also carries a request UUID. [The API](../lib/task-api.ts) authorizes before dispatch. SQL enforces its own constraints; direct RPC callers do not pass through Zod.
2. The function derives user, version, task ID and completion state. A failed owner check raises `42501`. It attempts to insert a receipt keyed by `(owner_id, request)`.
3. On duplicate key, equal JSONB payload returns `true` immediately with no second mutation. A different payload raises `40001` (request mismatch). Replay confirms acceptance of the original action even if the task has changed since.
4. Version `0` attempts an insert at version `1`. An update must match task ID, caller UUID and supplied version. It replaces editable fields, increments version and stamps `updated_at`. No affected row, including a conflicting create ID, raises `40001` (stale edit). Exceptions roll back the new receipt with the write.
5. Omitted metadata preserves stored values; explicit null clears description or category. Completing stamps `completed_at`; further edits while done retain it. Reopening clears the current timestamp. Completion, reopening and actual changes to either plan field create separate events in the same transaction, even when two transitions share a save. Identical retries return before any side effect. Focus uses the same receipt namespace with a distinct envelope.
6. The API maps `42501` to 403 and `40001` to 409. After success it reads current state separately. If that read fails, retrying the same pending request is safe. A new request UUID represents another attempt subject to version checks.

### Queries and limitations

Active retrieval pages by ascending `id` with exact counts. Completed pages use descending `(updated_at, id)` and an exclusive cursor preserving microseconds. Full reads check the revision before and after paging. This relies on all application writes using the granted functions. The complete active response, a single day's completions and one task's history remain unbounded by client page size. See [request lifecycle](ARCHITECTURE.md#database-access-and-pagination).

Times are local text interpreted as IST by the app. There is no per-task zone, creation timestamp, archive marker or constraint tying `done` to `completed_at` outside the function. Receipt JSON contains historical private content indefinitely and lacks a cleanup policy. It is unsuitable as an activity ledger. The development IndexedDB store has different guarantees; see [preview differences](ARCHITECTURE.md#preview-differences). Track gaps in [reliability work](BACKLOG.md).

## Conceptual future model

**Proposal only.** These relationships describe possible domains and cardinalities. They grant no access and imply no migrations. A profile would extend the single verified identity. All top-level records must be owner-scoped; children must inherit or validate the same owner. Repeated ownership edges are omitted for readability.

```mermaid
erDiagram
    PROFILE ||--o{ TASK : owns
    TASK ||--o{ TASK_HISTORY : records
    RECURRENCE ||--o{ TASK : generates
    RECURRENCE ||--o{ RECURRENCE_EXCEPTION : overrides
    TASK ||--o{ CALENDAR_MAPPING : projects
    INTEGRATION ||--o{ CALENDAR_MAPPING : identifies
    PROFILE ||--o{ GOAL : pursues
    GOAL ||--o{ MILESTONE : contains
    GOAL ||--o{ GOAL_ENTRY : measures
    CAREER_OPPORTUNITY ||--o{ APPLICATION : receives
    PROFILE ||--o{ APPLICATION : tracks
    PROFILE ||--o{ LEARNING_SESSION : studies
    PROFILE ||--o{ FINANCIAL_TRANSACTION : records
    PROFILE ||--o{ NOTE : writes
    PROFILE ||--o{ JOURNAL_ENTRY : reflects
    PROFILE ||--o{ INTEGRATION : authorizes
    PROFILE ||--o{ AUTOMATION_RULE : enables
    AUTOMATION_RULE o|--o{ NOTIFICATION : requests
    PROFILE ||--o{ NOTIFICATION : receives
```

| Domain | Data to preserve when designing a migration |
| --- | --- |
| Profile, tasks, recurrence | Locale preferences; immutable task events with old/new plan and completion instants; series rules, original occurrence keys, exceptions and source zones. |
| Goals | Goal units and baselines, dated milestones and progress entries. Link tasks and habits through stable IDs. |
| Calendar and integrations | Provider account, external identifiers, versions, sync cursor, last success, consent and revocation state. Isolate credentials from readable records. |
| Career and learning | Opportunity sources, company-specific application stages, confirmed deadlines, session duration, topic and revision outcomes. |
| Finance | Account, amount in integer paise, currency, booking date, transfer group and import identity. |
| Knowledge and journal | Versioned content and source references; distinct privacy controls and dates for journal entries. |
| Rules and notifications | Rule version, execution key, consent, channel, schedule, attempts and delivery outcome. |

## Change rules

- Store instants as timezone-aware timestamps, exchange them in UTC, retain source IANA zones for local schedules and keep date-only values as dates. Handle future years and Monday-based weeks without hardcoded year ranges.
- Validate untrusted input and returned shapes. Enforce critical invariants and owner isolation at the database boundary, including joins and privileged functions. Use integer minor units or exact fixed precision for money.
- Preserve records, past schedules and event history. Prefer recoverable archive or soft deletion when useful. Define explicit retention for sensitive auxiliary copies. Never silently truncate values or result sets.
- Use stable pagination with a unique tie-breaker. Select indexes from realistic query plans and measurements; test both latency and write cost.
- Never edit applied migrations. Add ordered, backward-compatible forward migrations. Rehearse on isolated synthetic data, check permissions and existing records, and plan recovery before rollout. Destructive production changes require explicit authorization. See [testing](TESTING.md) and [recovery](SECURITY.md#backup-and-recovery).
