# Automation design

**Future design only.** There is no job scheduler, notification delivery system or user rule engine in the repository. The planner's visible clock and focus refresh cannot issue reliable background reminders. Until delivery is implemented and verified, use an independent reminder for critical deadlines.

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
- **Scheduling choice:** avoid relying on Vercel Hobby cron for frequent, time-sensitive work. Evaluate Supabase Cron for periodic due-work checks and Edge Functions only for operations that need them. Dedicated calendar reminders may suit confirmed calendar events. Recheck quotas, minimum intervals, delivery guarantees, provider pricing and terms before committing.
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
