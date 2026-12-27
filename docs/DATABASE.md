# Database and data contracts

The [initial migration](../supabase/migrations/202612220001_tasks.sql) and [daily planning migration](../supabase/migrations/202612270001_daily_planning.sql) run in order. Supabase supplies `auth.users`, `auth.uid()` and roles. Confirm installed state separately.

## Phase 2 upgrade order

1. Rehearse both a clean install and a populated upgrade on isolated synthetic staging. Verify roles, owner identity, schema and function ownership. Compare old and new task IDs, versions, plan and deadline pairs, completion times and receipt replay. Exercise competing task and focus requests with separate sessions.
2. Before any authorized production change, verify independent encrypted backup and isolated recovery. Pause writes and drain in-flight requests. Record pre-change counts and check the initial migration is installed. Never rerun it on a populated project.
3. Apply only `202612270001_daily_planning.sql` once to an existing initial schema. It runs as a transaction. Check the schema cache exposes the new RPCs, reconcile prior values and confirm one imported event per previous completed row with a known completion timestamp. Verify RLS, grants and denial of direct writes. The old app can continue using its existing column projection and function signature.
4. Deploy the new app only after database verification. Confirm canonical origin and redirects, signed-out 401, owner access, isolation, saves, search, history, rollover and focus across devices. Reopen old tabs. Use only approved synthetic checks.
5. If the transaction fails, verify rollback before retrying. After commit, roll the application back to the previous build if needed, keep the additive schema and reload clients. Correct database defects with a reviewed **forward migration**. Never drop history or reset records to reverse a release.

## Current relational model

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
| `life_private.receipts.payload` | jsonb | No | Task input or a focus envelope with the expected version. |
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
    PROFILE ||--o{ HABIT : defines
    HABIT ||--o{ HABIT_SCHEDULE : versions
    HABIT_SCHEDULE ||--o{ HABIT_LOG : contextualizes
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
| Habits and goals | Effective schedule intervals, rest/skip status, corrected logs, goal units and baselines, dated milestones and progress entries. Link tasks and habits through stable IDs. |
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
