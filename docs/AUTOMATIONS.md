# Automation design

## Phase 7B reminder behavior

One [Cloudflare Cron Trigger](REMINDERS.md) invokes Supabase Edge every minute, including when the master switch is off, so the heartbeat and explicit device tests can run. The owner confirmed a production test notification. [Device and reliability checks](TESTING.md#phase-7b-verification) continue. Keep an independent alarm for critical deadlines. The remaining general automation design below is a proposal.

The database clock determines **Asia/Kolkata** dates; persisted instants use `timestamptz`. The master is off by default. Settings are versioned and apply across registered browsers. Enabling a category, turning the master back on or registering a device excludes earlier due instants. The schedule is recomputed every minute for the previous 24 hours through two minutes ahead. A delayed first run only creates still-valid occurrences within that window. Already queued work remains subject to its own expiry and source checks.

| Category | Due | Suppression and expiry |
| --- | --- | --- |
| Planned task | Plan date and time; use the task reminder preference (09:00 initially) if time is absent. | Cancel completed or rescheduled tasks. Expire at next IST midnight. |
| Task deadline | Subtract 0–10,080 minutes (default 30) from the external deadline. For a date-only cutoff, subtract from the configured task reminder time on that date; keep the external time empty. | Can cross midnight or a year. A timed cutoff expires after its deadline minute, a date-only cutoff at the following IST midnight. Plan and deadline can each fire. |
| Habit | Selected ISO weekday in the latest effective rule, from start through the day before retirement, at 09:00 initially. | Suppress any recorded outcome, including failure, excuse or a partial amount. Undo to `unlogged` restores eligibility. Expire at next midnight. |
| Morning / evening | 07:00 / 21:00 initially. | Suppress on existing `Morning` / `Day` for the date. Expire at next midnight. |
| Weekly | Sunday 19:00 initially. | Suppress on existing `Week` dated the preceding Monday. Expire at Monday midnight. |
| Test | Explicit per-device request, even with scheduling off or during quiet hours. | Ten minutes, no recurring rule. |

Quiet hours default off, 22:00–07:00. The start is inclusive and end exclusive, including overnight. Defer until the end, or skip if the reminder expires at or before that instant. Disabling a category cancels pending work. A new due instant gives a changed schedule a distinct occurrence. Repeated syncs cannot replay accepted or uncertain deliveries. Edits that leave timing and eligibility intact keep the delivery.

### Delivery and interruption

Each device has one delivery per logical occurrence. Claim with `FOR UPDATE SKIP LOCKED` for three minutes, commit and re-read the worker state. At `reminder_begin_send`, PostgreSQL locks the delivery and checks the token and lease, current owner, subscription revision and activation, occurrence and expiry. Scheduled work also requires current master and category authorization, a matching schedule, an eligible source and no conflicting habit outcome or saved review. The gate applies current IST quiet hours. Cancellation, expiry, deferral and skipping consume no attempt. Only authorization increments the count and persists the dispatch marker.

The final database snapshot is the authorization point. A change committed after it can race the send, even before the provider receives the request. All database locks are released before network I/O. An already-dispatched push cannot be recalled. A lease that expires before dispatch can return to Scheduled. A lost response, timeout, network exception or expired lease after the marker becomes **Delivery indeterminate**, with no automatic replay. A crash between the marker and the request can lose a push. A stable `lifeos-<occurrence UUID>` tag helps a browser replace a repeated notification; exactly-once delivery or display cannot be guaranteed.

- Scheduled → Claimed → Provider accepted for 2xx. The provider can still delay, drop or suppress the message. TTL is bounded by remaining validity and one day.
- Confirmed HTTP 408, 429 and 5xx responses permit up to six attempts, exponential delay from 60 seconds with ±20% jitter, 30-minute base cap and Retry-After bounded at one day. Recheck quiet hours and expiry. Redirects, encryption failures and other permanent errors stop as Failed. HTTP 404/410 revokes only the matching subscription revision.
- Other outcomes: Deferred by quiet hours, Cancelled, Skipped and Expired. Work beyond the initial lookback with no existing occurrence has no history row. The history shows the latest state per delivery plus count, reason and next attempt; it is not a provider receipt archive.

## Future automation proposals

## Trigger → Conditions → Actions

Start with a small set of explicit, opt-in rules. Define each trigger's source, the conditions under which it is safe to act and the permitted action. Use ordinary domain operations with existing validation and authorization. A general visual rule builder can wait for demonstrated demand.

| Trigger | Conditions | Actions |
| --- | --- | --- |
| Placement email received | Gmail authorized, relevant message, new fact or amendment | Create a review item referencing the source. Require confirmation before any deadline or event change. |
| Confirmed deadline approaching | Task still open, reminder enabled, useful lead time remains | Issue the selected reminder once for this occurrence. Cancel obsolete schedules on amendment. |
| Workout completed | Authorized FitTrack result, linked habit, matching date and enabled rule | Update the linked occurrence with source attribution. Preserve manual corrections and flag disagreement. |
| Sunday evening | Local review time reached, week has no review | Offer a weekly review for the Monday–Sunday period. |
| Difficult learning topic | Owner-defined difficulty or repeated hints, no pending revision | Schedule a revision under the approved policy or suggest one for confirmation. |
| Subscription approaching renewal | Active subscription, confirmed renewal date and chosen warning window | Send an alert without exposing sensitive financial details. |
| Month completed | Reporting period closed in the chosen zone | Offer a financial review and label any incomplete sources. |
| Task repeatedly postponed | Recorded plan changes reach an owner-selected threshold | Ask whether to split, reschedule or archive. Leave the deadline unchanged. |
| Integration disconnected | Previously authorized connection lost and warning still relevant | Pause dependent work and show one reconnect warning. |
| Backup failed | Expected backup missing or verification failed | Alert the owner through an available independent channel and retain the last known good copy. |

## Execution model

### Scheduled and event-driven work

- **Scheduled:** store the owner's local rule, source zone, next eligible UTC instant and expiry. Compute recurring local times from the rule to handle zone changes and daylight-saving transitions. Date-only deadlines remain dates; ask for a reminder time or use an explicit preference. Re-evaluate conditions when work becomes due.
- **Event-driven:** use a committed domain change or verified provider event with a stable source ID and revision. Validate authenticity and timestamps. Ignore duplicate and superseded events. Reconcile missing events through bounded reads when supported.
- **Scheduling choice:** keep Cloudflare as the sole reminder scheduler. Do not add Supabase Cron or another trigger for the same work. Evaluate quotas, minimum intervals, delivery guarantees, provider pricing and terms separately for future automations.
- **Consistency:** start with a small durable record of due work close to its source. Where loss matters, persist the pending action with the source change. Claim due work atomically with a timeout so interrupted workers can recover. Avoid an additional broker without evidence of need.

### Permissions and confirmation

A rule records owner, enabled state, version, trigger, conditions, allowed action, source permissions and limits. Recheck permissions, source version and enabled state immediately before execution, including retries. Default sensitive categories to off. The worker may perform only the approved operation; avoid general-purpose privileged access.

Expose a preview of the source, proposed change, affected records and consequences for review. Require confirmation for uncertain extraction, external disclosure or consequential changes. If the underlying record changes, invalidate the approval and ask again. Never submit job applications automatically. AI and untrusted content cannot grant permission.

Allow pausing one rule, a channel, a provider or all automations. Stop future work, invalidate pending approvals and mark queued attempts cancelled or skipped. Preserve understandable delivery history. Re-enabling requires a deliberate policy for overdue work; avoid replaying a backlog of expired reminders.

### Delivery and preferences

Start with an in-app review list. Consider opt-in Web Push per device or dedicated Calendar reminders. Let the owner select categories, channels, lead times, local quiet hours, grouping and preview detail. Keep private content off the lock screen by default. Handle quiet windows crossing midnight in the owner's zone. Defer or group nonurgent work until the window ends; skip expired alerts. Any urgent exception needs explicit opt-in.

Deduplicate across enabled channels according to preference. Distinguish scheduled, pending review, skipped, attempted, provider accepted, failed, cancelled and expired. Record confirmed delivery or user action only when observable. Provider acceptance cannot guarantee that a device displayed a notification.

### Idempotency, retry and recovery

| Situation | Expected handling |
| --- | --- |
| Duplicate trigger or concurrent workers | Enforce a unique execution key from owner, rule, source occurrence or revision, action and destination. Reuse it through retries. A new attempt number must not create a new logical action. |
| Source changed or completed | Re-read the source, cancel obsolete work and compute the next occurrence if appropriate. Keep a reason. |
| Provider timeout after possible success | Reconcile provider state or use its idempotency support. Escalate uncertain non-repeatable actions for review. |
| Network failure, rate limit or temporary outage | Use bounded exponential backoff with jitter. Respect retry headers, expiry, quiet hours, attempt caps and cost limits. |
| Revoked access, invalid input or permanent failure | Stop attempts, show an actionable reason and allow manual correction or reconnection. Avoid repeated notifications about the same failure. |
| Worker interrupted or scheduler delayed | Recover expired claims, reassess still-useful work and summarize missed actions. Manual retry must reuse the original execution identity. |

Keep minimal delivery history: rule version, source reference, intended time, channel, attempts, timestamps, sanitized reason, provider reference if safe and final outcome. Restrict access, define retention and keep message bodies and tokens out of diagnostics. Provide a path to review, retry or dismiss failed work.

## Cost and release checks

Prefer event signals over frequent polling, batch compatible reads, cap work per run and set daily budgets for paid providers. Pause optional work before exceeding a cap. Monitor oldest pending work, delay, failures and usage without collecting private content. Prevent cycles by recording source and origin of derived changes.

Before enabling a rule, test duplicate delivery, edits during execution, consent withdrawal, clock boundaries, delayed recovery, interrupted workers, quiet hours, budget exhaustion and disabling while pending. Use [isolated testing](TESTING.md) and the relevant [provider contract](INTEGRATIONS.md). For deadline channels, measure actual delivery on the owner's devices and document fallback behavior.
