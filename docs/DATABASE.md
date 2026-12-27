# Database and data contracts

The sole repository migration is [202612220001_tasks.sql](../supabase/migrations/202612220001_tasks.sql). This describes the schema it creates. Confirm deployed state separately before operational work. Supabase provides `auth.users`, `auth.uid()` and roles. The migration runs in a transaction; it is an initial install, unsafe to rerun as a reset.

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
    }
    PUBLIC_TASKS {
        uuid id PK
        uuid owner_id FK
        text title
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
| `life_private.owner.uid` | uuid | No | Unique FK → `auth.users(id)`. The verified owner's Auth UUID. |
| `public.tasks.id` | uuid | No | Primary key supplied by caller; stable across updates. |
| `public.tasks.owner_id` | uuid | No | FK → `auth.users(id)`, derived from `auth.uid()` in the write function. |
| `public.tasks.title` | text | No | SQL checks `length(trim(title))` from 1 through 120. |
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
| `life_private.receipts.payload` | jsonb | No | Submitted task item including the input version. |
| `life_private.receipts.created_at` | timestamptz | Yes | Default `now()`; function supplies `now()`. |

Both FKs have PostgreSQL's default `NO ACTION` behavior. Primary keys and the unique owner UUID create implicit unique B-tree indexes: `owner(singleton)`, `owner(uid)`, `tasks(id)`, `receipts(owner_id, request)`. No additional index is declared for owner filtering, completion status or history ordering. Foreign keys do not automatically index referencing columns.

### Ownership, functions and permissions

- `life_private` schema privileges are revoked from `PUBLIC`, `anon` and `authenticated`. No direct app grants or RLS policies are declared on its two tables. Keep this schema private.
- `public.tasks` has RLS enabled. The migration revokes all table privileges from those three roles and grants `SELECT` to `authenticated`. Policy `read_own` requires **both** `owner_id = auth.uid()` and `public.life_owner()`. No direct client insert, update or delete grant or write policy is provided.
- `public.life_owner() → boolean` is a stable SQL `SECURITY DEFINER` function checking whether `auth.uid()` matches the private registration. It checks UUID only. Google identity and verified email are enforced in the application.
- `public.save_task(item jsonb, request_id uuid) → boolean` is a PL/pgSQL `SECURITY DEFINER` function. Its explicit owner check and owner-scoped updates are essential because it executes with definer privileges. Both functions set an empty `search_path`, qualify relations, revoke execution from `PUBLIC` and `anon`, and grant execution to `authenticated`.
- These are functions exposed via RPC. There are no separate stored procedures, triggers, scheduled jobs or application-defined views in the migration. Review effective hosted grants, function ownership and privileged roles independently.

### Write contract

1. [Task validation](../lib/tasks.ts) requires a strict item with UUID, trimmed title, nullable date/time pairs, boolean `done` and nonnegative 32-bit version. Dates are ISO calendar dates excluding year zero. The change also carries a request UUID. [The API](../lib/task-api.ts) authorizes before dispatch. SQL enforces its own constraints; direct RPC callers do not pass through Zod.
2. The function derives user, version, task ID and completion state. A failed owner check raises `42501`. It attempts to insert a receipt keyed by `(owner_id, request)`.
3. On duplicate key, equal JSONB payload returns `true` immediately with no second mutation. A different payload raises `40001` (request mismatch). Replay confirms acceptance of the original action even if the task has changed since.
4. Version `0` attempts an insert at version `1`. An update must match task ID, caller UUID and supplied version. It replaces editable fields, increments version and stamps `updated_at`. No affected row, including a conflicting create ID, raises `40001` (stale edit). Exceptions roll back the new receipt with the write.
5. Completing sets `completed_at` to `now()` if absent. Further edits while done retain it. **Reopening clears it** and completing again stamps a new instant. There is no permanent completion or rescheduling log.
6. The API maps `42501` to 403 and `40001` to 409. After success it reads current state separately. If that read fails, retrying the same pending request is safe. A new request UUID represents another attempt subject to version checks.

### Queries and limitations

Active retrieval pages by ascending `id` with exact counts. Completed pages use descending `(updated_at, id)` and an exclusive cursor preserving microseconds. See [request lifecycle](ARCHITECTURE.md#database-access-and-pagination). Separate reads can disagree during concurrent writes; overlap is detected, absence can escape detection. The complete active response remains unbounded by client page size.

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
