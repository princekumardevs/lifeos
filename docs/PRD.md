# LifeOS 2027 · Product requirements

## Product and owner

LifeOS is a private personal operating system for one owner. The first major milestone is 2027. The product should remain useful through changes in studies, work, health and finances over many years. All years must work automatically.

The owner moves between an Android smartphone for quick actions and a Windows laptop for planning, study and development. Current interests include engineering education, placements, software projects, training and personal finance. These inform requirements; they are not records to create. Defaults are Asia/Kolkata, INR and a Monday week start. The planner currently uses IST; currency and week preferences belong to future features.

**Release boundary:** the owner reports Phase 4 deployed at `3df29e5`. Phases 5 goals and 6 journal/reviews are implemented locally pending review, migrations and hosted acceptance. Development also supports an isolated preview. Module status describes repository scope.

## Problems and outcomes

| Responsibility | Problem to solve | Desired outcome |
| --- | --- | --- |
| Capture | Ideas and commitments arrive while the owner is busy. | Record the minimum immediately and organize later. |
| Organize | Deadlines, plans and references are scattered across tools. | Link to a single authoritative record of each fact. |
| Execute | A long list hides what matters now. | See what needs attention and complete common actions in one tap. |
| Analyze | Counts can hide missed plans, inconsistent habits and weak retention. | Review historical outcomes with source, period and missing data visible. |
| Automate | Re-entering information and checking for changes consume time. | Delegate predictable work with consent, review and recovery. |

### Success criteria

These are targets to measure on representative devices and synthetic or owner-approved workflows. No usability or performance result is implied.

- Time a simple capture from the open app to confirmed save: **under ten seconds** with only title or text required. Check on Android and with a desktop keyboard.
- Time routine capture, organization and review over a representative week: **under five minutes of daily maintenance**, excluding execution of the activities themselves. Completing a common item takes one tap.
- From Today, the owner can identify urgent commitments, the next action, today's schedule and neglected work without visiting every module. Remove widgets that do not change a decision.
- Reschedule, retry, interrupt and resume work across devices without a silent deadline change, duplicate action or discarded unfinished item. Verify owner isolation, recoverability and export completeness before relying on sensitive records.
- A manual path remains usable when AI or an optional integration is unavailable. Target zero recurring infrastructure cost initially; recheck actual costs and quotas before expanding.

### Non-functional requirements

- **Integrity:** stable identifiers, validated writes, explicit conflicts, deterministic pagination and calculations, recoverable history and visible sync state. Store instants in UTC, dates as dates and imported source timezones separately. Keep one authority per data type.
- **Privacy:** one owner, least privilege, isolated environments and exportable owner data. Minimize retention of auxiliary copies. Respect per-module authorization throughout search, notifications, backups and AI. See [security](SECURITY.md).
- **Usability:** Android-first responsive UI, excellent desktop keyboard use, WCAG 2.2 AA target, concise feedback and purposeful defaults. Avoid duplicate entry, setup friction and decorative statistics. See [design and performance targets](DESIGN_SYSTEM.md).
- **Longevity:** one developer should understand, test and deploy small changes. Reuse existing applications where appropriate. Add infrastructure only when a measured need warrants it. Keep core actions independent of AI and optional providers.

### Representative journeys

1. **Today, available:** capture a registration task on Android with a preparation day and separate deadline. Move the plan on Windows, refresh the phone, confirm the deadline is unchanged and complete the task. If edits compete, reconcile the latest version.
2. **Morning and evening, planned:** review a deadline and a missed plan, choose three priorities, block time, check a habit and finish with an evening review. A rest day should not count as a miss.
3. **Opportunity, planned:** review a possible deadline from email against its source. Confirm the date, create one linked event and compare a later amendment before accepting it.
4. **Long-term review, planned:** inspect goal progress, independent learning results and a read-only fitness summary. Open source entries, correct a log, export a period and see which days lack evidence.

## Priority and scope

| Product priority | Meaning | Module index |
| --- | --- | --- |
| P0 | Essential for dependable core functionality. | [Today](#1-command-center-and-today), [Tasks](#3-task-management), [Settings and system](#18-settings-and-system) |
| P1 | Important for regular personal usage. | [Inbox](#2-universal-inbox), [Calendar](#4-calendar-and-planning), [Habits](#5-habits-and-routines), [Goals](#6-goals-and-vision-board), [Career](#8-career-and-placements), [Learning](#9-learning-management) |
| P2 | Valuable expansion. | [Health](#7-health-and-fitness), [Finance](#10-finance), [Knowledge](#11-knowledge-management), [Journal](#12-journal-and-memories), [Projects](#13-projects-and-developer-hub), [Analytics](#14-analytics-and-reviews), [Focus](#15-focus-and-time-management) |
| P3 | Optional or experimental. | [Challenges](#16-personal-challenges), [AI assistant](#17-personal-ai-assistant) |

Priority guides release order for the smallest useful capability. Advanced features may ship later. Issue severity describes the impact of an observed fault and is assessed separately. The [roadmap](ROADMAP.md) sequences work; the [backlog](BACKLOG.md) identifies individual deliverables and dependencies.

## Module requirements

### 1. Command Center and Today

**P0 · Status:** Today groups due and overdue deadlines, daily focus, scheduled work, missed plans and actual completions. The owner can choose up to three tasks per IST date, capture work and open a daily review. The local habit checklist loads independently, and compact journal links open private writing without showing journal text.

**Purpose and workflow.** Answer “What requires my attention?”, “What should I do next?”, “What is happening today?” and “What am I neglecting?” Open a compact daily overview, identify urgent items and important deadlines, select up to three priorities, then act or capture something quickly.

**Core and expansion.** Keep overdue deadlines separate from missed plans. Show today's schedule, upcoming events and daily progress as sources become available. Keep habit progress distinct and offer links to the journal, morning reflection and evening review without copying private text. Add a workout summary and learning targets later.

**Data and boundaries.** Read dated task, calendar, habit, FitTrack and learning projections with source IDs, completion state and freshness. Store priority selections and layout choices separately. Respect source visibility and keep sensitive details out of summaries by default. Today's compact Health summary shows scheduled work, recorded state and available steps/sleep; it does not block other modules when unavailable.

**States and acceptance.** On verified emptiness offer capture. On failure show retry or stale status per source; a failed read must never declare the day clear. At midnight recalculate relevant work without moving plans. An item both overdue and missed appears once with both reasons; opening it reaches the authoritative record. Omit unavailable widgets until useful.

### 2. Universal Inbox

**P1 · Status:** Inbox supports title-only capture, organizing, searching and scheduling tasks without a plan date, including deadline-only commitments. General capture and conversion are planned.

**Purpose and workflow.** Avoid losing an idea while deciding where it belongs. Capture title or text from a reachable mobile input or keyboard shortcut, then categorize, convert, search or archive later.

**Core and expansion.** Support tasks, notes, ideas, bookmarks, career opportunities, questions, expenses, shopping items and learning resources. Start with text and explicit destination selection. Later suggest classifications with optional AI.

**Data and boundaries.** Keep original text, capture time, source, chosen category, processing state and destination ID. Destination modules own converted records. Treat uncategorized content as private; classification must obey the destination's privacy controls.

**States and acceptance.** A clean inbox offers one capture action. Invalid or failed conversion retains the original and explains what is missing. Ambiguous input stays unclassified. Retrying a conversion creates at most one destination record, and the owner can trace it back to the capture.

### 3. Task Management

**P0 · Status:** tasks support description, priority and free-text category, fast rescheduling, completion and reopening. Inbox and All tasks filter active work and search paged completions. Task history preserves recorded completions, reopenings and plan changes. Reopening clears the current completion timestamp only.

**Purpose and workflow.** Keep commitments visible even when plans change. Capture a title, optionally set plan and deadline independently, schedule preparation, complete in one tap or reopen and review.

**Core and expansion.** Add subtasks, priorities, categories, tags, dependencies, estimated and actual duration, links, attachments, reminders, search and filters. Provide Tomorrow, Upcoming, Completed, Overdue, Calendar, Kanban and Archived views alongside existing views. Extend with recurring tasks, occurrence exceptions, templates, bulk actions, activity history, archive and restore.

**Data and boundaries.** Keep a permanent ID, title, intended date/time, external deadline date/time, status, version and completion instants. Preserve historical completion, reopening and rescheduling events needed by reviews. Link tasks to calendar blocks, goals, projects, career and focus sessions. Restrict attachments, titles and reminder details to authorized surfaces.

**States and acceptance.** Offer add on confirmed empty results; distinguish failed load, stale refresh, save uncertainty and edit conflict. Never silently discard unfinished work. A missed plan can have a future deadline; rescheduling must never silently modify that deadline. A date-only deadline expires at the next local midnight. Reopening must preserve historical evidence once history ships. Reject dependency cycles; changing or skipping one recurrence must leave unrelated occurrences intact. Retries and concurrent edits must not duplicate or overwrite work silently.

### 4. Calendar and Planning

**P1 · Status:** Upcoming provides a Monday-first weekly task agenda with plans and independent deadlines. Time blocks, month views, events and Calendar integration are planned.

**Purpose and workflow.** Turn intended work into a feasible schedule. Plan tomorrow or a Monday-based week, place tasks into time blocks, resolve conflicts and inspect daily, weekly or monthly views.

**Core and expansion.** Manage scheduled activities, events, recurring events, reminders and conflict warnings. Provide form and keyboard alternatives for all drag-and-drop scheduling. Later suggest free time and optionally project confirmed events into a dedicated Google Calendar.

**Data and boundaries.** Store event ID, start/end or all-day dates, source timezone, series and exceptions, linked task, provider mapping and sync state. Calendar owns blocks; tasks and career own their deadlines. Minimize external event details.

**States and acceptance.** Offer scheduling on an empty day. Show unsynced changes and retry on provider failure. Preserve all-day values across zones, handle daylight-saving transitions and overlapping blocks, and distinguish moving one occurrence from a series. Moving a task block leaves its deadline intact. Keyboard and touch can reach the same result.

### 5. Habits and Routines

**P1 · Status:** HAB-001 and HAB-002 deployed per owner report. Independent hosted acceptance pending.

**Purpose and workflow.** Help the owner build consistency without logging an activity twice. Define a target and schedule, group it into morning or evening routines, log or excuse today's occurrence, then review and correct history.

**Core.** Boolean and avoidance require explicit outcomes. Numeric and duration (minutes) record achieved quantities, including above target. Zero is unsuccessful. Daily or selected ISO weekdays, four routine groups and display order cover this increment. Type and start are fixed. New habits start today or later. Target, unit, weekday changes and permanent retirement start tomorrow at the earliest. Metadata changes immediately. Weekly quotas, advanced recurrence, integrations and habit summaries inside task Daily review remain deferred. Phase 7B adds optional reminders on eligible days.

**Calculations.** Use Asia/Kolkata days, Monday weeks and calendar months containing the selected date. Count completed scheduled days through today. Rest and excused skips are neutral; elapsed partial, failed or missing days reset the run. Today can extend the run but cannot break it before midnight. Longest is the largest run across all elapsed history including today. Retirement freezes the final run. Consistency is completions over eligible days, rounded to a whole percentage; exclude rest, excuses, future dates and unresolved today (partial or unlogged). Explicit failure counts immediately. Display N/A for 0/0. Today’s checklist includes still-open scheduled work in its count and stays separate from task progress.

**Examples.** With Monday complete, Tuesday rest, Wednesday excused, Thursday complete and Friday partial today, streak and longest are 2, consistency 2/2. An explicit Friday failure makes it 2/3 while the streak stays 2 until midnight. On Saturday with no further action it is 0 current, 2 longest, 2/3. Correcting Friday to done yields 3, 3 and 3/3. A target increase from 10 to 20 on Saturday keeps Friday’s 12 a success. A week of only rest and excuses is N/A.

**Data and boundaries.** Preserve effective-dated schedules, target units, occurrence dates, values, source IDs and corrections. Link Today, goals and optional FitTrack completion signals. Keep health-derived details scoped to authorized habits.

**States and acceptance.** Offer a first habit or show a rest day explicitly. Failed logging stays unconfirmed and retryable. A planned rest day never breaks a streak or lowers consistency; distinguish excused, missing and failed days. Changing a schedule leaves prior expectations intact. A corrected entry recalculates affected results without losing the change history.

### 6. Goals and Vision Board

**P1 · Status:** GOL-001 and GOL-002 implemented locally. Hosted acceptance pending.

**Purpose and workflow.** Turn aspirations into measurable actions. Define a baseline, target, deadline and milestones, link tasks and habits, record progress and review the next step.

**Scope.** Name, category (including free text), optional description and motivation, display order, start and optional target date. Week (Monday first), month, quarter and year shortcuts fill ordinary inclusive dates. Custom intervals may span years. The board includes archived and reached goals whenever start ≤ 31 December and the target date is absent or ≥ 1 January of the selected year. Switching years changes the view; each statement belongs to one year. Progress is current. Past board views do not freeze historical metadata.

**Measurement.** Numeric progress = `(current − baseline) / (target − baseline)`. Baseline and target differ. Use signed values within ±1 billion with up to three decimals. Current starts at the labelled baseline. Keep the latest correction for each observation, then use the latest date and last original entry on that date. Compare absolute values. Example: 0 → 10 at 12 is 120%; 80 → 70 at 82 is −20%. Clamp only the bar. Milestone progress = completed / unarchived steps, unavailable for zero eligible steps. Reopening and corrections can reverse attainment. Archive state is separate. Start and measurement lock permanently on first observation or completion; archive and create a replacement for a different measure.

**Review.** Show dated evidence, prior values and transition history, upcoming steps by display order and current task/habit status. Links survive completion and retirement. Source actions do not count toward measurements. Today shows the next milestone for up to three started, active goals. Private images, dependencies, external sources and broader analytics remain outside this increment.

**Synthetic tests only:** 20 strict pull-ups, first clean muscle-up, continuous 5 km run, complete a GenAI curriculum, build an AI SaaS, graduate from engineering college or start a first full-time job. Never seed these into production.

### 7. Health and Fitness

**P2 · Status:** read-only current-day summary implemented locally; hosted Phase 9B acceptance pending. [FitTrack](https://github.com/princekumardevs/fitness-app) remains the authority for fitness and nutrition.

**Purpose and workflow.** Check training alongside daily plans without duplicate logging. View today's scheduled workout, completion, current phase and last successful synchronization; open FitTrack for the original record.

**Core and expansion.** Add body weight and trends, nutrition and protein progress, training consistency, personal records, calisthenics skills, running progress and recovery summaries. Consider sleep, Android Health Connect, digestion, health reminders and treatment tracking later. Medical diagnosis is excluded.

**Data and boundaries.** Use separate credentials and a read-only contract for authorized summaries, units, source dates and freshness. No direct FitTrack database access or duplicate fitness entry. Share only permitted projections with Today, habits, goals and reviews.

**States and acceptance.** Distinguish connected, not configured, loading, temporarily unavailable, no resolved plan, missing measurements and service failure. Show the measurement date for weight and the source date; never treat missing as zero, scheduled work as performed or a rest-day workout as impossible. Show calorie confirmation explicitly. Source dates must match the current IST day. Clear private values on authorization loss, sign-out, failure, day rollover or revocation; never persist them in browser storage, caches, URLs, database tables, analytics or logs. Repeat requests are deduplicated in memory and explicit refresh recovers. Historical reviews keep frozen evidence and never receive live fitness values.

### 8. Career and Placements

**P1 · Status:** CAR-001 implemented locally. Hosted migration and acceptance pending. CAR-002 Gmail suggestions deferred.

**Manual workflow.** Each role or cycle has a separate application with optional profile, dated stages, editable requirements and repeated activities. Selection, offer status, written offer, LOI, onboarding and joining remain independent. Compare exact recorded terms with INR as default, leaving unknowns blank on entry. Acceptance and joining dates are activities. Only explicitly confirmed activities and open requirements with confirmed due dates enter Upcoming; Today shows three from today onward. A linked task uses the activity's confirmed deadline and existing reminder preferences. Archive preserves history and removes dates from the active schedule. Store references only; exclude credentials, identity numbers and document files.

**Purpose and workflow.** Avoid missed placement deadlines and mixed-up company processes. Record a campus or off-campus opportunity, verify eligibility and registration details, plan assessments and interviews, compare offers and follow joining steps.

**Core and expansion.** Maintain companies, roles, CTC, salary breakdown, location, eligibility, registration URLs and deadlines, assessment dates, interview rounds, offers, document checklists, background verification, onboarding and joining dates. Add resume versions, preparation tasks, interview experience journal and references to original communications.

**Stages.** Discovered, Interested, Ignored, Applied, Assessment, Interview, Selected, Rejected, Withdrawn, Offer received, Offer accepted, Background verification, Onboarding and Joined. Preserve dated transitions for each application; allow different paths and multiple parallel companies.

**Data and boundaries.** Link opportunities and applications to tasks, calendar events and restricted documents. Future separately authorized Gmail processing may detect relevant messages, extract structured details and deadlines, identify duplicates and propose amendments. Keep provenance, confidence and review status. Minimize retained mail and protect salary and identity information.

**States and acceptance.** Offer manual entry when empty or disconnected. Show uncertain dates and conflicting amendments for review against the source. A repeated email cannot duplicate an application or event. Only confirmed information creates an event; amendments retain the earlier reference. Never silently accept uncertain deadlines or automatically submit applications.

### 9. Learning Management

**P1 · Status:** planned.

**Purpose and workflow.** Reveal what the owner can recall and solve independently. Choose a roadmap, study a lesson, time a session, record an attempt, schedule revision and reassess without hints.

**Core and expansion.** Organize courses, topics, lessons, goals, resources, notes and assignments. Add project-based learning, study timer, flashcards, spaced repetition, assessments, progress analytics and learning heatmaps. Cover data structures and algorithms (DSA), generative AI, web development, backend engineering, system design, cloud computing, DevOps, computer science fundamentals and communication skills.

**Data and boundaries.** Link sessions, goals, focus time, projects, knowledge notes and tasks. For DSA record problem name, platform, problem URL, difficulty, pattern, attempts, time spent, hints used, mistakes, independent solution status and revision date. Keep assessment results and private notes owner-only.

**States and acceptance.** Offer a first topic; distinguish no assessment from a low score. Preserve interrupted sessions and flag invalid durations. Multiple attempts on the same problem retain their outcomes. Reports separate completion, later retention and independent solutions; a linked timer counts once.

### 10. Finance

**P2 · Status:** planned.

**Purpose and workflow.** Understand where money goes and what is available for future purchases. Add accounts, categorize income and expenses, transfer between owned accounts, reconcile a statement and review monthly spending.

**Core and expansion.** Support budgets, recurring transactions, subscriptions, savings goals, emergency fund, salary breakdown, purchase planning and CSV statement imports. Later track investments, net worth and financial reports.

**Data and boundaries.** Store amounts in integer paise or equivalent exact fixed precision, currency, dates, category, account, linked transfer legs and import provenance. Share selected aggregates with goals and reviews. Never store banking passwords, PINs or OTPs. Minimize statement retention.

**States and acceptance.** Distinguish an unconfigured account from a verified zero balance. Preview imports and flag malformed, ambiguous or duplicate rows before confirmation. Reimporting the same statement adds no duplicates. Two legitimate same-value purchases can be distinguished. Owned transfers affect account balances without increasing income or expense totals.

### 11. Knowledge Management

**P2 · Status:** planned.

**Purpose and workflow.** Recover useful information and its origin. Save a Markdown note, bookmark, document, PDF, idea or code snippet; collect, tag, link, search and revisit it.

**Core and expansion.** Manage resources, linked notes, collections and version history. Start search with PostgreSQL full-text search. Evaluate semantic search only for demonstrated retrieval gaps, then pgvector and retrieval-augmented generation, then optional cross-document AI assistance.

**Data and boundaries.** Keep content, revisions, source URLs, authorship where known, file references, tags and links to Inbox, learning and projects. Authorize every search result, derived index and source excerpt. Treat uploaded text as untrusted.

**States and acceptance.** Distinguish an empty library from no matches or an indexing error. A failed import leaves existing revisions available. Broken links retain provenance. Search opens the right version and source; inaccessible material cannot appear in snippets or AI context.

### 12. Journal and Memories

**P2 · Status:** JRN-001 implemented locally; migration and hosted acceptance pending.

**Purpose and workflow.** Preserve personal context that metrics miss. Record a dated journal entry, reflection, decision, lesson, life event, achievement or personal milestone with an optional mood, then revisit selected entries on a private timeline, search, filter and export deliberately.

**Core.** Entries use one of seven non-review types, an optional title and mood from a fixed set, private text and an opt-in timeline flag. Entry date and type lock after saving. Each edit keeps an append-only prior snapshot and increments the version; archiving and restoring are reversible flag changes and there is no permanent delete. The personal timeline shows only entries explicitly placed on it. Search terms, date range, type and archived filter run through same-origin POST requests with cursor paging. Export stays idle until requested, defaults to metadata only (dates, types, moods, versions, archive/timeline flags and capture times), and includes entry text, writing or review evidence only when the owner explicitly selects content. Morning, evening and period reflections with frozen evidence are covered in [Analytics and Reviews](#14-analytics-and-reviews). Future letters, media attachments, linked goal entries and year-end collections remain outside this increment.

**Data and boundaries.** Preserve entry date, written and edited instants, text, optional mood, timeline/archive flags, evidence snapshots and every prior version. Journal data is private: no external AI, no copied text on Today or unrelated views, no journal text in review evidence, private no-store responses and access checks on every read and write. Search terms and writing stay in POST bodies. Exclude journal content from exports unless explicitly included.

**States and acceptance.** A blank day offers a prompt without inventing a mood. A failed save clearly indicates unsaved content while access remains valid and keeps the draft. Backdated entries appear on their intended date and conflicts retain the draft until reconciled. A review can omit journal content completely, including from provider requests; writing never appears on Today, in review evidence or in notifications.

### 13. Projects and Developer Hub

**P2 · Status:** planned.

**Purpose and workflow.** Keep personal projects moving without maintaining two issue trackers. Record a project idea, repository link, lightweight roadmap and next development task. Review releases and problems.

**Core and expansion.** Track features, bugs and release history through references where GitHub already owns them. Consider read-only GitHub integration, deployment status, API usage costs and website uptime after manual tracking proves useful.

**Data and boundaries.** Keep project IDs, milestones, URLs, external IDs, source updates and linked tasks, learning goals and costs. Protect private repository metadata and credentials. GitHub remains authoritative for its issues and releases.

**States and acceptance.** Allow a project without a repository. Show a disconnected or stale status if provider access fails. Handle renamed repositories and repeated syncs without duplicate issues. The owner can find the next task and follow an external reference with integration disabled.

### 14. Analytics and Reviews

**P2 · Status:** daily task review shows recorded completions alongside currently outstanding work. Scoped morning, evening and period review snapshots are implemented locally. Historical plan snapshots and broader period analytics remain planned.

**Purpose and workflow.** Turn historical evidence into decisions. Review daily, weekly, monthly, quarterly and annual periods, inspect a trend, open its sources and record the next adjustment.

**Core and expansion.** Morning reflection has three private prompts and no metrics. Evening review has four prompts; weekly, monthly, quarterly and yearly reviews have one prompt. Day through Year store a frozen evidence snapshot captured on first save; editing writing keeps that snapshot, and an explicit Refresh evidence action appends a new revision with current metrics. Review navigation aligns periods to IST start dates (Monday weeks, calendar months, quarters and years) and never opens future periods. Evidence summarizes task activity (distinct completed tasks, completion count, reopenings and reschedules), current effective-dated habit rules, outcomes, consistency and combined consistency, and goal observations plus completed milestones in the period; Morning stores no evidence, and journal text never enters evidence. Later provide habit analytics, learning analytics, productivity trends, historical comparisons, cross-module correlations and Annual Wrapped. Wrapped should include yearly achievements, completed goals, milestones, workouts, learning hours, completed projects, financial progress and personal records where available.

**Data and boundaries.** Depend on preserved event history, units, versioned schedules, reporting zone and source coverage. Respect module permissions in aggregates and drill-downs. Keep sensitive categories optional in summaries and exports.

**States and acceptance.** Mark missing periods and unavailable sources. Never fabricate history, assume zero for absent data or present correlation as causation. Handle partial years and corrected entries. A metric reconciles to dated evidence and a documented calculation; excluded records remain excluded on regeneration.

### 15. Focus and Time Management

**P2 · Status:** planned.

**Purpose and workflow.** Protect uninterrupted work and understand actual effort. Start a Pomodoro or custom focus session, link a task or study activity, pause, resume and finish with a break reminder.

**Core and expansion.** Start with a focus timer and time tracking, then add configurable break cycles and deep work analytics.

**Data and boundaries.** Persist start, pause, resume and finish timestamps, duration target and optional task or learning ID. Keep titles out of public notification previews. Share one session record across linked modules.

**States and acceptance.** An idle timer offers start. A failed persistence attempt must warn before relying on recovery. Refresh or background suspension reconstructs elapsed time from persisted timestamps. Detect conflicting starts or clock anomalies; reconcile without double-counting study or work.

### 16. Personal Challenges

**P3 · Status:** planned.

**Purpose and workflow.** Try a time-limited commitment with a meaningful outcome. Define custom rules and a start and end date, follow a challenge calendar, review progress and read a final report.

**Core and expansion.** Keep completion history and allow optional achievements. Reuse linked habit and goal results. Gamification is opt-in; avoid arbitrary scores that reward point collection.

**Data and boundaries.** Preserve date range, rule version, eligible evidence and outcome. Inherit the privacy of linked logs. No public leaderboard is needed.

**States and acceptance.** Offer a first challenge. Reject reversed dates and ambiguous rules; show missing evidence as unresolved. A correction can explain a changed outcome. Turning off achievements leaves the calendar, completion history and final report intact.

### 17. Personal AI Assistant

**P3 · Status:** planned. No assistant is required to use the planner.

**Purpose and workflow.** Reduce repetitive interpretation. Ask for a natural-language task or structured quick log, inspect the proposed fields and approve consequential changes. Ask a factual question and open its sources.

**Core and expansion.** Begin with optional proposals. Later consider daily briefings, weekly insights, intelligent planning, knowledge retrieval, authorized personal memory, document question answering, context-aware recommendations, cross-module analysis and voice interaction.

**Data and boundaries.** Use only authorized context, source references, module-level permissions, proposed actions and cost limits. Deterministic code calculates dates, totals and progress. Domain records remain authoritative. Never transmit sensitive information without appropriate authorization and provider terms.

**States and acceptance.** Missing sources produce an explicit unknown. Disable assistance cleanly on provider failure or budget exhaustion. Untrusted document instructions cannot trigger actions. Factual claims link to evidence, consequential changes require a preview and confirmation, and all core workflows work with AI off.

### 18. Settings and System

**P0 · Status:** sign-in, local-session sign-out, a visible sync status and fixed IST behavior exist. Journal offers a scoped metadata/content export. A settings center, whole-owner export and system management are planned.

**Purpose and workflow.** Let the owner inspect access, control interruptions, adapt preferences and retrieve information. Review system health, change a preference, disconnect a service or request an export.

**Phase 7B, deployed.** Owner account → Reminders controls only [reminder preferences and devices](AUTOMATIONS.md). Keep the master switch off by default. Ask for permission on explicit registration, show denied and unsupported states, and allow a test independent of the schedule. Keep private source content out of notifications. Report provider acceptance separately from uncertain outcomes and show the last successful scheduler run. Track [device coverage and sustained reliability](TESTING.md#phase-7b-verification) separately from the confirmed production test.

**Core and expansion.** Include profile, appearance, module preferences, widget customization, notifications, timezone, currency, week start, connected accounts, integration status, data export, backup status, privacy controls and session management. Add application information and storage management.

**Data and boundaries.** Keep typed preferences, consent records, session references, last successful operations and export metadata. Use conservative defaults. Require owner authorization for every operation and stronger confirmation for sensitive changes. Never expose provider secrets.

**States and acceptance.** Start with useful defaults and no required connections. Distinguish unknown health from a successful check. A failed preference change preserves the prior setting. Changing timezone keeps date-only deadlines stable. Disconnect stops future access; exported records reconcile to authorized sources and omit credentials.

## Scope limits and long-term direction

Exclude public signup, team workspaces, enterprise administration, a duplicate FitTrack logger, bank credential storage, medical diagnosis, automatic job applications and autonomous consequential decisions. PWA capabilities and any native bridge require their own verification. No deadline delivery guarantee exists today.

Build one useful daily loop first. Extend it with evidence-preserving histories, then reviews and carefully bounded automation. A feature earns a place when it solves a recurring problem for this owner and fits the maintenance and cost budget. Revisit deferred work using observed friction and the [decision record](DECISIONS.md).
