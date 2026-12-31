# Implementation roadmap

**Goal: a useful personal release by 1 January 2027.** Protect a small daily loop first: sign in securely, capture a task, distinguish a missed plan from a deadline, complete it and find it on the other device. Verify access and recovery before entrusting important records to the app. Add design and Today improvements only as they become dependable. The date is a target; correctness and data safety take precedence.

This roadmap sequences outcomes. [Requirements](PRD.md) describe scope, the [backlog](BACKLOG.md) splits it into work items, and the [changelog](CHANGELOG.md) records delivered changes. A phase can ship a smaller useful subset while advanced options stay in the backlog.

| Status | Use |
| --- | --- |
| Completed | Defined scope delivered with its stated evidence. Record environmental gaps separately. |
| In progress | Active work, exit checks outstanding. |
| Planned | Intended work with prerequisites to satisfy. |
| Deferred | Deliberately postponed until the value or prerequisites change. |
| Blocked | Cannot proceed; name the blocker and condition for resuming. |

## Foundation

### Phase 0 — Infrastructure · Completed

- **Objective and scope:** establish a deployed private planner. Includes Next.js, TypeScript, Tailwind, Supabase PostgreSQL and Auth, Google sign-in, owner-only controls, GitHub and Vercel.
- **Dependencies and boundary:** repository, hosting, Google and Supabase setup. One owner and task storage; no external productivity connections.
- **Acceptance and verification:** app shell, task flows, migration and auth routes are present in `a3766c7`. Deployment completion is owner-reported. Review configuration separately from source.
- **Risk and exit:** incorrect registration or redirects can block access. Foundation is available for audit; hosted security checks remain explicit work.

### Phase 0.1 — Engineering audit · Completed

- **Objective and scope:** assess architecture, authorization and reliability, especially data visibility, synchronization and failure handling.
- **Dependencies and boundary:** Phase 0 implementation. Review and recommendations only.
- **Acceptance and verification:** identify actionable reliability work. Completion is reported by the owner; the available Git history contains no separate audit artifact. Phase 0.2 provides evidence of follow-up work.
- **Risk and exit:** an audit alone cannot establish deployed safety. Carry findings into reliability changes and retain unresolved checks.

### Phase 0.2 — Foundation reliability · Completed

- **Objective and scope:** protect task visibility and writes. Page active and completed reads, coordinate requests, distinguish auth failures, handle conflicts, loading and stale results, improve IST handling, add regression coverage and CI.
- **Dependencies and boundary:** original task schema and versioned save function. No new SQL, continuous sync, offline cloud queue or reminders.
- **Acceptance and verification:** large synthetic collections, retries, stale edits, wrong identities and rollover cases have automated coverage. `c14da03` and the [historical test baseline](TESTING.md#evidence-levels) document implementation and prior verification.
- **Risk and exit:** implementation and automated checks complete. Phase 2 addresses REL-001 locally. Unbounded active responses and real hosted behavior remain open.

#### Outstanding hosted and device verification

Keep these separate from Phase 0.2's automated results. Follow [hosted acceptance](TESTING.md#hosted-acceptance) and the [restore procedure](SECURITY.md#backup-and-recovery).

| Evidence still needed | Tracking |
| --- | --- |
| Production OAuth, cookie renewal, expiry, sign-out and recovery | REL-003, REL-009 |
| Production owner isolation, effective grants and denied requests | REL-004 |
| Independent encrypted backup and isolated restore with identity reconciliation | REL-005 |
| Physical Android and Windows sync, competing edits and usable layouts | REL-006, REL-010 |

### Phase 0.3 — Permanent documentation · Completed

- **Objective and scope:** establish permanent working instructions, setup guidance and linked product, engineering, security and planning documents.
- **Dependencies and boundary:** audited repository state and owner requirements. Markdown only; preserve managed Next.js instructions and all runtime files.
- **Acceptance and verification:** check required files and relative links, current claims against source, consistency, secret safety, generated blocks, Git diff and untracked files.
- **Risk and exit:** proposals can be mistaken for shipped features. Documentation checks confirmed coverage, preserved instructions and a Markdown-only change set. Recheck affected claims when implementation changes.

## Daily use

### Phase 1 — Design system and application shell · Completed

- **Objective and scope:** implemented the owner-selected [Obsidian design](DESIGN_SYSTEM.md), dark and light themes, responsive navigation, accessible task editor and consistent access and recovery states.
- **Dependencies and boundary:** builds on Phase 0.3. Today, Inbox and All tasks retain their underlying filters, sorting, synchronization and storage. Priorities and reviews remain Phase 2 work.
- **Acceptance and verification:** [local results](TESTING.md#phase-1-local-verification) include all seven widths, capture, editing, completion, reopen, retry, keyboard, contrast, accessibility scans, performance samples and passing planner regressions.
- **Risk and exit:** implementation and local checks complete. Physical Android, TalkBack, hosted sessions and cross-device behavior remain open under REL-003, REL-004, REL-006 and REL-010. No deployment is implied.

### Phase 2 — Dashboard and Today · Completed

**Delivery:** the owner reports deployment and verification at `b2f4605`. DAY-001 and DAY-002 cover task attention, three daily selections, title-first capture, completion progress and dated review. [Local verification](TESTING.md#phase-2-local-verification) includes overlap, stale and empty states, focus, history and rollover. Keep separate device, recovery and security evidence for the checks above.

- **Objective and scope:** show urgent work, top three priorities, quick capture and the next useful action. Start with task data and a simple review.
- **Dependencies and boundary:** Phase 1, reliable task reads and date rules. Add other summaries only when their sources exist. No invented metrics or placeholder widgets.
- **Acceptance and verification:** answer the four Today questions in [module 1](PRD.md#1-command-center-and-today). Check empty, stale, overlapping missed/overdue and midnight cases. Time real capture and daily upkeep.
- **Risk and exit:** clutter and false empty states erode trust. Exit when the owner can plan and finish a day without duplicate entry.

### Phase 3 — Advanced tasks and calendar · In progress

**Local foundations:** TSK-001 history, TSK-002 metadata and search, and CAL-001 Monday-based task agenda with direct scheduling. Tags, recurrence, exceptions, structured work, calendar blocks, conflict warnings, monthly planning and external calendar work remain open.

- **Objective and scope:** add task history, search, organization, recurrence exceptions and accessible daily, weekly and monthly planning. Sequence external calendar projection separately.
- **Dependencies and boundary:** stable task IDs, time semantics, forward migrations and initial shell. Keep deadlines independent of plans. External writes require consent.
- **Acceptance and verification:** reschedule one occurrence without shifting its deadline or unrelated dates. Test restored history, recurrence boundaries, zones, overlaps, keyboard scheduling, conflicts and pagination.
- **Risk and exit:** series edits and sync can duplicate or hide work. Exit with traceable rescheduling, preserved completion evidence and a usable manual planner.

### Phase 4 — Habits and routines · In progress

**Owner reports deployment at `3df29e5`:** HAB-001 (four habit types, routines, effective daily/weekday rules, Today and retirement) and HAB-002 (dated corrections, streaks, consistency and heatmap). Independent hosted acceptance remains open. Weekly quotas, advanced schedules and task review summaries are deferred. Phase 3 scope is unchanged.

- **Objective and scope:** define schedules, group daily routines, log or correct occurrences, excuse skips and calculate consistency.
- **Dependencies and boundary:** date helpers, owner-isolated records and Today. Manual logging first; no dependency on FitTrack or notification delivery.
- **Acceptance and verification:** test schedule changes, planned rest, partial weeks, corrections and duplicate taps. Check every denominator against synthetic logs.
- **Risk and exit:** retroactive rules can misstate adherence. Exit when past schedules remain explainable and common completion takes one tap.

### Phase 5 — Goals and year-selectable vision board · In progress

GOL-001 and GOL-002 implemented locally. [Upgrade](DATABASE.md#phase-5-upgrade-order), hosted isolation, recovery and physical-device acceptance are outstanding. Private board imagery remains deferred.

- **Objective and scope:** define measurable targets, milestones, linked actions, reviews and a year-selectable vision board.
- **Dependencies and boundary:** tasks, habits and dated entries. Support arbitrary years; never auto-create personal examples.
- **Acceptance and verification:** trace a progress figure to a unit and dated entries. Test increasing and decreasing targets, zero baselines, duplicate evidence and year changes.
- **Risk and exit:** ambiguous units and circular dependencies can distort progress. Exit with an actionable next step and preserved past reviews.

### Phase 6 — Journal, reviews and personal timeline · In progress

JRN-001 and scoped REV-001 are implemented locally: seven private entry types, optional mood, append-only revisions, reversible archive, opt-in personal timeline, POST-body search and cursor paging, deliberate metadata/content export, and Morning/Day/Week/Month/Quarter/Year reflections with frozen, revisable task-habit-goal evidence. Morning stores no metrics and journal text never appears on Today or in evidence. [Upgrade](DATABASE.md#phase-6-upgrade-order), hosted acceptance and physical-device checks are outstanding. External AI, end-to-end encryption, future letters, media, sharing, notifications, Annual Wrapped, cross-module correlation and career/finance/FitTrack sources remain deferred or outside this phase.

- **Objective and scope:** add private entries, reflections, milestones and daily-to-annual reviews with an owner-controlled timeline.
- **Dependencies and boundary:** stable histories, privacy controls and recovery plan. Exclude external AI by default. Avoid automatic disclosure in summaries.
- **Acceptance and verification:** check backdating, revisions, period boundaries, frozen and refreshed evidence, denied access, export selection and omitted journal content. [Local results](TESTING.md#phase-6-local-verification) passed lint, typecheck, build, Node and browser suites; hosted checks remain open.
- **Risk and exit:** sensitive text can leak through derived views. Exit after verifying private writing, review and recovery paths on hosted infrastructure and real devices.

### Phase 7A — Installation, safe updates and offline recovery · In progress

- **Baseline:** the owner reports Phase 6 and 6.1 deployed through `75bba2e`, with 19/19 independent SQL checks passing. Earlier phase notes above describe their original local release gates.
- **SYS-002:** local implementation includes standalone installation, a network-only workspace, generic launch recovery, explicit per-window updates and reconnect reads. No offline cloud writes or database changes.
- **Exit:** [local Chromium evidence and device checklist](TESTING.md#phase-7a-verification). Verify HTTPS installation, OAuth, launch, upgrade, privacy and resume on Android Chrome and Windows Chrome/Edge before closing.

### Phase 7B — Notifications and reminder reliability · In progress

- **Objective and scope:** SYS-003 and the reminder subset of SYS-001 are deployed. Owner account → Reminders covers plans, deadlines, habits, reflections and weekly reviews. See [behavior](AUTOMATIONS.md) and [operations](REMINDERS.md). Recurring tasks and general automations remain separate.
- **Dependencies and boundary:** stable shell, reliable time rules, explicit permissions and feasible scheduling. Keep private responses out of caches. Offline cloud writes need a separate design.
- **Acceptance and verification:** owner confirmed Cloudflare minute scheduling, database heartbeat and receipt of a test notification. Phase 7B.1 covers concurrent edits at [final dispatch](AUTOMATIONS.md#delivery-and-interruption) locally. [Android Chrome, Windows Chrome/Edge and long-term reliability checks](TESTING.md#phase-7b-verification) remain open.
- **Risk and exit:** operating systems may suppress notifications. Exit with measured delivery behavior, visible failures and a documented fallback for critical deadlines.

## Connected modules and insight

### Phase 8 — Career and placement assistant · In progress

**CAR-001 implemented locally.** Independent applications, stage and activity history, offer comparison, onboarding, archive, task deadlines, Today and Upcoming. [Migration and rollback](DATABASE.md#phase-8-upgrade-order) and [local evidence](TESTING.md#phase-8-local-verification). Hosted migration, isolation, recovery and physical-device acceptance remain open. CAR-002 is deferred.

- **Objective and scope:** track separate applications, confirmed deadlines, stages, interview activity, documents and offers. Add reviewed Gmail suggestions only when feasible.
- **Dependencies and boundary:** tasks, calendar, privacy and optional reminder channels. Manual flow first; separate mail consent. No automatic applications.
- **Acceptance and verification:** simulate parallel companies, duplicate notices, ambiguous dates and amendments. Verify one event per confirmation and inspect source lineage.
- **Risk and exit:** uncertain dates and sensitive mail require review. Exit with a dependable manual pipeline and any enabled extraction safely reviewable.

### Phase 9 — FitTrack integration · In progress

**Phase 9A source contract confirmed.** FitTrack commit `f2fb9c1` and its pinned [integration contract](https://github.com/princekumardevs/fitness-app/blob/f2fb9c18402b88096ec2b726dc948691295890cb/docs/LIFEOS_INTEGRATION.md) were owner-confirmed on hosting: unauthorized GET 401, authorized GET 200, normal route with integration token 401, unsupported POST 405, schema 1, source `fittrack`, scope `server_only`, private no-store. FitTrack remains independent and authoritative.

**Phase 9B implemented locally (FIT-001).** Read-only current-day Health and compact Today summary, server-only credentials, strict contract validation, in-memory-only sync and explicit failure recovery. No browser storage, database migration, dependencies, FitTrack writes, automatic habit/task completion, goal changes, AI recommendations or historical review injection. Local verification is recorded in [testing](TESTING.md#phase-9b-local-verification); hosted Phase 9B acceptance, live token rotation and physical-device review remain pending. FIT-002 trends and history remain separate.

- **Objective and scope:** show authorized fitness and nutrition summaries with clear freshness in Today and reviews (current-day summary only in 9B).
- **Dependencies and boundary:** agreed read-only interface and separate credentials. FitTrack stays independent. No direct database access or duplicated logging.
- **Acceptance and verification:** use synthetic contract fixtures for missing values, units, provider outage, repeated sync and revocation. Verify permission boundaries before connection.
- **Risk and exit:** interface availability now confirmed; hosted consumer verification and a deliberate history contract remain pending. Exit when hosted 9B checks pass and failures keep tasks usable.

### UI/UX 2.0 — Midnight Iris · Design approved, release pending

The owner approved the final [Refined Balanced](DESIGN_SYSTEM.md) design for the existing modules. Scope covers navigation, capture, Today, weekly habit history, reading and editing, Health, account and recovery. The browser uses existing contracts. See [local checks](TESTING.md#midnight-iris-local-verification). Release acceptance still requires physical Android and Windows checks, authorized hosted verification and owner sign-off. Phase 9B remains open.

### Phase 10 — Learning management · Planned, paused

- **Objective and scope:** organize courses, DSA attempts, study sessions, revision and retention reviews.
- **Dependencies and boundary:** goals, tasks and duration semantics. Focus timer and advanced repetition can follow the first manual study log.
- **Acceptance and verification:** verify multiple attempts, hints, independent success, revision scheduling and cross-midnight sessions. Reconcile time across linked tasks.
- **Risk and exit:** inflated counts can mask weak retention. Exit when the owner can identify what to revise and why.

### Phase 11 — Personal finance · Planned

- **Objective and scope:** manage accounts, income, expenses, transfers, CSV imports, budgets and monthly reporting.
- **Dependencies and boundary:** exact monetary representation, owner isolation, verified backup and export. No banking credentials or automatic money movement.
- **Acceptance and verification:** reconcile synthetic statements, repeated imports, refunds, same-value transactions, transfers, paise rounding and month boundaries.
- **Risk and exit:** import collisions and double counting distort balances. Exit after exact reconciliation and private recovery verification.

### Phase 12 — Knowledge management · Planned

- **Objective and scope:** versioned Markdown, bookmarks, documents, source links and PostgreSQL full-text search.
- **Dependencies and boundary:** capture, storage limits, access controls and export. Defer semantic retrieval until measured gaps justify it.
- **Acceptance and verification:** retrieve a known source, restore a revision and test broken links, unsafe content, unauthorized search, indexing failures and representative corpus size.
- **Risk and exit:** private content can surface in snippets. Exit with accurate source-preserving retrieval and no cross-scope disclosure.

### Phase 13 — AI and automation · Planned

- **Objective and scope:** introduce bounded rules and optional source-backed proposals for repeated work.
- **Dependencies and boundary:** stable domain actions, permission controls, delivery history and reviewed provider terms. Keep manual paths and deterministic calculations.
- **Acceptance and verification:** test confirmation rejection, stale approval, duplicate triggers, untrusted documents, provider outages, spending caps and disabling rules.
- **Risk and exit:** unauthorized changes, disclosure and excess cost. Exit when every enabled action is traceable, stoppable and recoverable without AI.

### Phase 14 — Annual Wrapped and advanced analytics · Planned

- **Objective and scope:** compare periods, explain trends and assemble an optional annual retrospective across authorized modules.
- **Dependencies and boundary:** trustworthy dated evidence, consistent units and source-level permissions. Include only available sources. Never infer causation or fabricate missing history.
- **Acceptance and verification:** reconcile synthetic full and partial years, leap days, corrected records, changed schedules and excluded categories. Trace each total to its inputs.
- **Risk and exit:** incomplete evidence can mislead. Exit with reproducible, privacy-controlled reports that clearly state coverage and omissions.

Universal capture, focus sessions, project tracking, challenges and system controls have separate [backlog items](BACKLOG.md). Schedule them with related phases when useful; no additional release dates are committed.
