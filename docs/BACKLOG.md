# Product and reliability backlog

Open work only. IDs are permanent: retain them in changes and [changelog](CHANGELOG.md) references, even when a row is closed or moved. Add new IDs without renumbering. Each row defines a testable slice; the module column links it conceptually to the [product requirements](PRD.md). Use [roadmap statuses](ROADMAP.md). Move an item to In progress when work starts, record a blocker if one arises and close only with verification evidence.

**Ordering:** P0 dependable core, P1 regular use, P2 valuable expansion, P3 optional experiments. These priorities guide product sequencing independently of incident severity. Resolve dependencies before dependent work. Start with hosted access, isolation and recovery, then practical cross-device use and the shell. Advanced requirements can be split into smaller items as their phases approach.

## Reliability and data stewardship

| ID | Title | Priority | Module | Status | Description and user value | Dependencies | Acceptance criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| REL-003 | Verify production auth and session recovery | P0 | Access | Planned | Exercise real OAuth, renewal, expiry and sign-out so the owner can regain access safely. | Authorized production check, staging rehearsal | Record successful owner sign-in, refresh, expired-session handling, retry, local sign-out and signed-out 401 without sensitive evidence. |
| REL-004 | Verify actual production owner isolation | P0 | Security | Planned | Check effective deployed grants, RLS and app denial to protect private tasks. | Approved owner and non-owner test arrangement | Verify owner access, anonymous denial, no non-owner rows or writes, denied direct mutations and inaccessible private schema. No admission changes to run the check. |
| REL-005 | Encrypted backup and isolated recovery | P0 | System | Planned | Safeguard records independently of the hosted project and prove they can be recovered. | Supported backup tooling, separate storage, authorized isolated target | Follow the [restore procedure](SECURITY.md#backup-and-recovery); reconcile identity, counts, versions and dates, access denial and synthetic replay. Record recovery point and duration. |
| REL-006 | Physical Android and cross-device testing | P1 | Planner | Planned | Verify the daily workflow on the owner's phone and Windows laptop beyond simulated tabs. | Isolated hosted setup, REL-003 for production checks | Exercise capture, edit, complete, reopen, resume, manual sync and conflict recovery in both directions. Record platform and outcome. |
| REL-007 | Data export and portability | P1 | System | Planned | Provide a structured owner export so important data remains usable outside LifeOS. | Inventory, authorization and versioned format | Reconcile counts, stable IDs, dates, links and completion data in a synthetic export; no credentials, private receipts or silent truncation. |
| REL-009 | Session expiration during unsaved edits | P1 | Access | Planned | Assess draft loss on expiry and design a safe recovery or warning path. Current denial unmounts drafts. | REL-003, privacy review | Cover expiry mid-edit, fresh sign-in and different identity. Private UI clears immediately on denial; any recovery requires verified ownership, and unrecoverable loss is explained. |
| REL-010 | Accessibility and keyboard navigation | P1 | Shell | In progress | [Local checks](TESTING.md#phase-1-local-verification) cover keyboard, focus, automated semantics, contrast, text resizing and touch sizes. Verify on hardware. | Current planner, design targets | Record keyboard, focus, TalkBack, contrast, zoom, touch and error-announcement results. Track failures with reproducible steps. |
| REL-002 | Mutation receipt retention policy | P2 | Database | Planned | Private payloads accumulate indefinitely. Bound sensitive retention while preserving safe retries. | Retry window, backup policy and replay semantics | Document retention and late-replay behavior. Test duplicate, mismatched and expired requests around any cleanup boundary; prevent duplicate effects. |
| REL-008 | Query performance as data grows | P2 | Database | Planned | Measure exact counts, history order, active response bytes and client memory before choosing indexes or paging changes. | Synthetic scale fixtures and representative query plans | Record latency and size at increasing volumes, agree a budget, justify any index or paging change and verify complete deterministic results. |

**REL-001 · Completed locally:** the [regression](../tests/api.test.mjs) reproduced zero rows before the fix. Full reads now check the owner's transactional revision and return retryable 503 on change. Recheck across real sessions under REL-006 after migration.

## Shell and daily planning

Phase 1 closed **UI-001** (owner selected Obsidian) and **UI-002** (responsive shell and planner). See [local verification](TESTING.md#phase-1-local-verification) and the [changelog](CHANGELOG.md). The remaining device checks stay under REL-006 and REL-010.

| ID | Title | Priority | Module | Status | Description and user value | Dependencies | Acceptance criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| INB-001 | Text-first universal capture | P1 | Inbox | Planned | Provide keyboard and mobile entry for unsorted text so ideas survive interruptions. | UI-002, private capture storage | Save title or text alone, find it, archive it and measure simple task capture under ten seconds. |
| INB-002 | Convert a capture once | P2 | Inbox | Planned | Route captured content to a supported destination without retyping it. | INB-001, destination validation | Repeated conversion creates one linked record. Failed conversion preserves the original. |
| TSK-002 | Find and organize work | P1 | Tasks | In progress | Priorities, categories, description, search and filters implemented locally. Tags remain. | UI-002, paging strategy | Keep older results discoverable and preserve plan and deadline meanings when adding tags. |
| TSK-003 | Recurrence and exceptions | P1 | Tasks | Planned | Remove repeated entry while allowing one occurrence to change. | TSK-001, series and zone model | Skip, move or complete one occurrence without duplicate generation or unintended series changes. |
| TSK-004 | Structured work and recovery | P2 | Tasks | Planned | Support subtasks, dependencies, templates, bulk changes and recoverable archive. | TSK-001, TSK-002 | Reject dependency cycles, preview affected items, restore archived tasks with history and report partial failures. |
| CAL-001 | Accessible planner and time blocks | P1 | Calendar | In progress | Task agenda covers tomorrow and Monday-based weeks locally. Monthly views, time blocks and conflict handling remain. | UI-002, task IDs and zone rules | Daily, weekly and monthly views agree. Drag and non-drag changes produce the same schedule and warn about conflicts. |
| CAL-002 | Dedicated Google calendar | P2 | Calendar | Planned | Project selected events to an existing reminder workflow. | CAL-001, separate OAuth review | One mapped event per confirmed occurrence; updates preserve zone and disconnect stops subsequent writes. |

**Completed locally:** DAY-001 (attention and dated focus), DAY-002 (progress and simple review) and TSK-001 (durable activity). See [evidence](TESTING.md#phase-2-local-verification). Cross-device verification remains under REL-006.

## Routines, goals and personal records

| ID | Title | Priority | Module | Status | Description and user value | Dependencies | Acceptance criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| HAB-001 | Versioned habit schedules | P1 | Habits | Completed locally | Four types, daily/weekday rules, routines, Today controls and retirement. | Forward migration, hosted acceptance pending | Check an occurrence in one tap; editing a schedule changes only the intended period. |
| HAB-002 | Corrections and consistency | P1 | Habits | Completed locally | Dated correction history, streaks, weekly/monthly counts and heatmap. | HAB-001, hosted acceptance pending | Correct a prior log and reconcile streak and consistency. Rest days never incur penalties. |
| HAB-003 | Advanced schedules and review | P2 | Habits | Deferred | Weekly quotas, other frequency rules and habit summaries in task Daily review. | Define quota and correction semantics first | Reconcile partial periods without changing prior expectations. |
| GOL-001 | Measurable goals and milestones | P1 | Goals | Completed locally | Numeric and milestone evidence, current source links, history and Today. | Phase 5 migration and hosted acceptance pending | [Checks](TESTING.md#phase-5-local-verification) cover reconciliation, corrections, ownership and actionable steps. |
| GOL-002 | Year-selectable vision board | P2 | Goals | Completed locally | Life areas, inclusive overlaps and year-specific vision. | GOL-001, hosted acceptance pending | Switch years without data loss or seeded examples; cards open the original goals. |
| GOL-003 | Private vision imagery | P3 | Goals | Deferred | Attach owner-selected images if useful. | Storage authorization, cost, deletion and backup review | Verify owner-only uploads and reads, file validation and recovery before enabling. |
| JRN-001 | Private journal and timeline | P2 | Journal | Planned | Preserve reflections, decisions and milestones with deliberate disclosure. | REL-005, privacy controls | Backdated entries appear on the correct date and are excluded from external AI by default. |
| FIT-001 | Read-only workout summary | P2 | Health | Planned | View scheduled workout, completion and last sync without logging twice. | Agreed FitTrack contract, separate consent | No database access or writes to FitTrack. Missing data stays unknown; a revoked connection stops access. |
| FIT-002 | Training and nutrition trends | P2 | Health | Planned | Review authorized weight, training, nutrition and recovery summaries alongside goals. | FIT-001, unit definitions | Repeated sync preserves one observation per source and distinguishes no evidence from zero. |
| FOC-001 | Persistent focus sessions | P2 | Focus | Planned | Time work or study through refreshes and interruptions. | Session timestamps, task links | Pause, reload and resume with correct elapsed time and one linked duration. |
| CHL-001 | Custom challenge calendar | P3 | Challenges | Deferred | Test a time-limited commitment without requiring points. | HAB-002, GOL-001, owner demand | Explain completion against dated rules and produce a final report with achievements disabled. |

## Career, learning and resources

| ID | Title | Priority | Module | Status | Description and user value | Dependencies | Acceptance criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| CAR-001 | Manual placement pipeline | P1 | Career | Planned | Keep separate opportunities, stages, deadlines, documents and offers per company. | Task links and private records | Update one of two simultaneous applications without changing the other; trace a deadline to its original reference. |
| CAR-002 | Reviewed Gmail suggestions | P2 | Career | Planned | Reduce manual extraction while protecting against uncertain dates. | CAR-001, CAL-001, separate mail authorization | Duplicate messages and amendments enter review once. No unconfirmed event or automatic application submission. |
| LRN-001 | Roadmaps and study sessions | P1 | Learning | Planned | Link course topics, resources, assignments and time to learning goals. | GOL-001, session model | Record a session once, find the next topic and reconcile study time. |
| LRN-002 | DSA attempts and revision | P1 | Learning | Planned | Distinguish independent solutions from hinted attempts and plan recall. | LRN-001 | Multiple attempts retain errors and hints, produce a revision date and report later independent performance separately. |
| FIN-001 | Exact personal ledger | P2 | Finance | Planned | Track accounts, spending, income and transfers without inflated totals. | REL-005, REL-007, exact monetary types | Balance synthetic accounts to the paise; owned transfers change neither total income nor total expense. |
| FIN-002 | Statement import and monthly review | P2 | Finance | Planned | Reduce entry through CSV preview and support budget and subscription review. | FIN-001 | Flag invalid rows, accept legitimate repeats, deduplicate reimports and reconcile monthly totals. |
| KNW-001 | Linked notes and resources | P2 | Knowledge | Planned | Preserve Markdown, bookmarks, documents, links and revision history. | Private storage and source metadata | Restore a revision, retain original references and reject unauthorized downloads. |
| KNW-002 | Full-text retrieval | P2 | Knowledge | Planned | Find known information before adopting semantic infrastructure. | KNW-001 | Search retrieves the expected source; restricted text never appears in results or snippets. |
| DEV-001 | Lightweight project hub | P2 | Projects | Planned | Link a personal roadmap, repository and next development task. | Task links | Navigate from a project to the next task or an external issue without creating a duplicate tracker. |
| DEV-002 | Read-only GitHub context | P3 | Projects | Deferred | Bring selected release or deployment signals into the hub if manual links fall short. | DEV-001, selected repository consent | A rename or repeat sync keeps one reference. Revocation hides private provider metadata. |

## Reviews, intelligence and system controls

| ID | Title | Priority | Module | Status | Description and user value | Dependencies | Acceptance criteria |
| --- | --- | --- | --- | --- | --- | --- | --- |
| REV-001 | Period reviews | P2 | Analytics | Planned | Explain daily through annual progress from available histories. | TSK-001, domain event history | Trace each figure to a period and source. Incomplete periods show coverage. |
| REV-002 | Annual Wrapped | P2 | Analytics | Planned | Review achievements and trends for any selected year. | REV-001, source permissions | Reconcile complete, partial and leap years. Missing categories stay unknown; associations make no causal claim. |
| AI-001 | Optional reviewed assistant | P3 | AI | Planned | Suggest structured actions or answers while retaining manual control. | Domain validation, consent and spending limits | Verify citations, confirmation, malicious document handling and full manual operation without a provider. |
| SYS-001 | Preferences and connected accounts | P1 | Settings | Planned | Expose defaults, privacy choices and connection health in one place. | UI-002, scoped preferences | Changing timezone preserves date-only fields. Disconnect stops authorized jobs and explains retained data. |
| SYS-002 | PWA installation and updates | P1 | System | Planned | Provide a dependable Android launch experience. | UI-002, cache policy | Install and update on Android, verify signed-out privacy and avoid stale private responses. |
| SYS-003 | Reliable reminder channels | P1 | System | Planned | Support opt-in reminders with quiet hours, delivery history and recovery. | SYS-001, SYS-002 for Web Push, scheduler review | Verify permission denial, retry, revocation, changed deadlines and expiry without duplicate alerts. |
| AUT-001 | Bounded automation rules | P2 | Automations | Planned | Reduce repeated operations with explicit permission and visible outcomes. | Domain events, SYS-001, [automation design](AUTOMATIONS.md) | Duplicate triggers act once. Disabled rules and revoked permissions stop pending actions. |
