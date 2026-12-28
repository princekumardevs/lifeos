// Pure reminder engine shared by the Supabase Edge Function and Node tests.
// No Deno or Node globals are used here so both runtimes can import it.

export type ReminderCategory =
  | "task_plan" | "task_deadline" | "habits" | "morning_review" | "evening_review" | "weekly_review";
export type WorkerCategory = ReminderCategory | "test";

export const reminderCategories: readonly ReminderCategory[] = [
  "task_plan", "task_deadline", "habits", "morning_review", "evening_review", "weekly_review",
];
export const reviewSourceIds = {
  morning_review: "0b5e0a3e-7b6c-4a6d-9d3e-000000000001",
  evening_review: "0b5e0a3e-7b6c-4a6d-9d3e-000000000002",
  weekly_review: "0b5e0a3e-7b6c-4a6d-9d3e-000000000003",
} as const;

export interface TimeSetting { enabled: boolean; time: string }
export interface ReminderSettings {
  enabled: boolean;
  enabledAt: string | null;
  activeSince: Partial<Record<ReminderCategory, string>>;
  quietEnabled: boolean;
  quietStart: string;
  quietEnd: string;
  taskPlan: TimeSetting;
  taskDeadline: { enabled: boolean; leadMinutes: number };
  habits: TimeSetting;
  morningReview: TimeSetting;
  eveningReview: TimeSetting;
  weeklyReview: TimeSetting;
}
export interface WorkerTask {
  id: string;
  version: number;
  planned: string | null;
  time: string | null;
  cutoff: string | null;
  deadline: string | null;
  done: boolean;
}
export interface WorkerHabit {
  id: string;
  version: number;
  start: string;
  retired: string | null;
  days: number[] | null;
}
export interface WorkerLog { id: string; day: string; result: string }
export interface WorkerReview { kind: string; day: string }
export interface WorkerDevice { id: string; updatedAt: string; activatedAt: string }
export interface WorkerState {
  now: string;
  today: string;
  settings: ReminderSettings;
  tasks: WorkerTask[];
  habits: WorkerHabit[];
  logs: WorkerLog[];
  reviews: WorkerReview[];
  devices: WorkerDevice[];
}

export interface DesiredOccurrence {
  category: ReminderCategory;
  localDay: string;
  sourceId: string;
  sourceVersion: number;
  dueAt: string;
  expiresAt: string;
}

export interface ClaimedDelivery {
  deliveryId: string;
  claimToken: string;
  attemptCount: number;
  deviceId: string;
  deviceName: string;
  deviceState: "active" | "revoked";
  endpoint: string | null;
  p256dh: string | null;
  auth: string | null;
  deviceUpdatedAt: string;
  occurrenceId: string;
  category: WorkerCategory;
  localDay: string;
  sourceId: string;
  sourceVersion: number;
  dueAt: string;
  expiresAt: string;
}

export type ReminderRpc = (name: string, args?: Record<string, unknown>) => Promise<unknown>;
export type SendResult =
  | { type: "response"; status: number; retryAfterSeconds?: number }
  | { type: "indeterminate"; reason: "timeout" | "network_error" }
  | { type: "failed"; reason: "encryption_failed" | "payload_too_large" | "invalid_subscription" };
export type ReminderSend = (
  target: { endpoint: string; p256dh: string; auth: string },
  payload: string,
  options: { ttlSeconds: number },
) => Promise<SendResult>;

export interface WorkerOptions {
  batchSize?: number;
  maxBatches?: number;
  timeBudgetMs?: number;
  random?: () => number;
  elapsedMs?: () => number;
}
export interface WorkerResult {
  desired: number;
  synced: number;
  cancelled: number;
  claimed: number;
  finished: number;
  accepted: number;
}

type FinishState =
  | "scheduled" | "deferred" | "accepted" | "failed" | "expired" | "cancelled" | "skipped" | "indeterminate";
type FinishOutcome = {
  state: FinishState;
  reason: string | null;
  nextAttemptAt: string | null;
  acceptedAt: string | null;
};

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;
const MAX_ATTEMPTS = 6;
const BASE_BACKOFF_MS = 60_000;
const MAX_BACKOFF_MS = 1_800_000;
const MAX_RETRY_AFTER_MS = DAY_MS;

const timePattern = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const dayPattern = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function istDay(at: Date) {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function istInstant(day: string, time: string) {
  return new Date(`${day}T${time}:00+05:30`);
}

export function shiftDay(day: string, days: number) {
  const value = new Date(`${day}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export function endOfDay(day: string) {
  return istInstant(shiftDay(day, 1), "00:00");
}

// ISO weekday: Monday is 1 and Sunday is 7.
export function isoWeekday(day: string) {
  const value = new Date(`${day}T00:00:00Z`);
  return ((value.getUTCDay() + 6) % 7) + 1;
}

export function mondayOf(day: string) {
  return shiftDay(day, -(isoWeekday(day) - 1));
}

function minuteOfDay(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

function istMinuteOfDay(at: Date) {
  const shifted = new Date(at.getTime() + IST_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

export function inQuietHours(
  at: Date,
  settings: Pick<ReminderSettings, "quietEnabled" | "quietStart" | "quietEnd">,
) {
  if (!settings.quietEnabled || settings.quietStart === settings.quietEnd) return false;
  const start = minuteOfDay(settings.quietStart);
  const end = minuteOfDay(settings.quietEnd);
  const current = istMinuteOfDay(at);
  return start < end ? current >= start && current < end : current >= start || current < end;
}

// First instant strictly after `at` at which quiet hours end.
export function quietHoursEnd(
  at: Date,
  settings: Pick<ReminderSettings, "quietStart" | "quietEnd">,
) {
  const today = istDay(at);
  let end = istInstant(today, settings.quietEnd);
  if (end.getTime() <= at.getTime()) end = istInstant(shiftDay(today, 1), settings.quietEnd);
  return end;
}

function categoryEnabled(settings: ReminderSettings, category: ReminderCategory) {
  switch (category) {
    case "task_plan": return settings.taskPlan.enabled;
    case "task_deadline": return settings.taskDeadline.enabled;
    case "habits": return settings.habits.enabled;
    case "morning_review": return settings.morningReview.enabled;
    case "evening_review": return settings.eveningReview.enabled;
    case "weekly_review": return settings.weeklyReview.enabled;
  }
}

function deadlineDue(task: WorkerTask, settings: ReminderSettings) {
  if (!task.cutoff) return null;
  if (task.deadline) {
    const deadline = istInstant(task.cutoff, task.deadline);
    return {
      due: new Date(deadline.getTime() - settings.taskDeadline.leadMinutes * 60_000),
      expires: new Date(deadline.getTime() + 60_000),
    };
  }
  // Date-only deadlines have no time of day. Use the explicit task reminder
  // time preference as their base and never store a fabricated deadline time.
  const base = istInstant(task.cutoff, settings.taskPlan.time);
  return {
    due: new Date(base.getTime() - settings.taskDeadline.leadMinutes * 60_000),
    expires: endOfDay(task.cutoff),
  };
}

export function desiredOccurrences(state: WorkerState): DesiredOccurrence[] {
  const settings = state.settings;
  if (!settings.enabled || !settings.enabledAt) return [];
  const now = Date.parse(state.now);
  const enabledAt = Date.parse(settings.enabledAt);
  if (!Number.isFinite(now) || !Number.isFinite(enabledAt)) return [];
  const windowStart = now - DAY_MS;
  const windowEnd = now + 2 * 60_000;
  const items: DesiredOccurrence[] = [];
  const seen = new Set<string>();

  function add(
    category: ReminderCategory,
    localDay: string,
    sourceId: string,
    sourceVersion: number,
    due: Date,
    expires: Date,
  ) {
    if (!categoryEnabled(settings, category)) return;
    const dueMs = due.getTime();
    const expiresMs = expires.getTime();
    if (!Number.isFinite(dueMs) || !Number.isFinite(expiresMs) || expiresMs <= dueMs) return;
    if (dueMs < windowStart || dueMs > windowEnd || expiresMs <= now) return;
    if (dueMs < enabledAt) return;
    const since = settings.activeSince[category];
    const sinceMs = since ? Date.parse(since) : enabledAt;
    if (!Number.isFinite(sinceMs) || dueMs < sinceMs) return;
    const dueAt = new Date(dueMs).toISOString();
    const key = `${category}|${localDay}|${sourceId}|${dueMs}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      category, localDay, sourceId, sourceVersion, dueAt,
      expiresAt: new Date(expiresMs).toISOString(),
    });
  }

  for (const task of state.tasks) {
    if (task.done) continue;
    if (task.planned) {
      const time = task.time ?? settings.taskPlan.time;
      add("task_plan", task.planned, task.id, task.version,
        istInstant(task.planned, time), endOfDay(task.planned));
    }
    const deadline = deadlineDue(task, settings);
    if (deadline) {
      add("task_deadline", istDay(deadline.due), task.id, task.version,
        deadline.due, deadline.expires);
    }
  }

  const today = state.today;
  const weekday = isoWeekday(today);
  for (const habit of state.habits) {
    if (!habit.days || !habit.days.includes(weekday)) continue;
    if (habit.start > today) continue;
    if (habit.retired !== null && habit.retired <= today) continue;
    if (state.logs.some((log) => log.id === habit.id && log.day === today && log.result !== "unlogged")) continue;
    add("habits", today, habit.id, habit.version,
      istInstant(today, settings.habits.time), endOfDay(today));
  }

  const hasReview = (kind: string, day: string) =>
    state.reviews.some((review) => review.kind === kind && review.day === day);
  if (!hasReview("Morning", today)) {
    add("morning_review", today, reviewSourceIds.morning_review, 0,
      istInstant(today, settings.morningReview.time), endOfDay(today));
  }
  if (!hasReview("Day", today)) {
    add("evening_review", today, reviewSourceIds.evening_review, 0,
      istInstant(today, settings.eveningReview.time), endOfDay(today));
  }
  if (weekday === 7 && !hasReview("Week", mondayOf(today))) {
    add("weekly_review", today, reviewSourceIds.weekly_review, 0,
      istInstant(today, settings.weeklyReview.time), endOfDay(today));
  }
  return items;
}

export function desiredKeys(items: DesiredOccurrence[]) {
  return items.map((item) => ({
    category: item.category,
    localDay: item.localDay,
    sourceId: item.sourceId,
    dueAt: item.dueAt,
  }));
}

type Eligibility =
  | { ok: true; expiresMs: number }
  | { ok: false; reason: string };

function claimEligibility(state: WorkerState, claim: ClaimedDelivery): Eligibility {
  const claimExpiresMs = Date.parse(claim.expiresAt);
  if (claim.category === "test") return { ok: true, expiresMs: claimExpiresMs };
  const settings = state.settings;
  if (!settings.enabled) return { ok: false, reason: "disabled" };
  if (!categoryEnabled(settings, claim.category)) return { ok: false, reason: "disabled" };
  const claimDueMs = Date.parse(claim.dueAt);
  const since = settings.activeSince[claim.category] ?? settings.enabledAt;
  if (!since || claimDueMs < Date.parse(since)) return { ok: false, reason: "disabled" };
  if (!Number.isFinite(claimDueMs)) return { ok: false, reason: "source_changed" };

  if (claim.category === "task_plan" || claim.category === "task_deadline") {
    const task = state.tasks.find((item) => item.id === claim.sourceId);
    if (!task) return { ok: false, reason: "source_missing" };
    if (task.done) return { ok: false, reason: "completed" };
    if (claim.category === "task_plan") {
      if (!task.planned) return { ok: false, reason: "source_missing" };
      const due = istInstant(task.planned, task.time ?? settings.taskPlan.time);
      if (due.getTime() !== claimDueMs || task.planned !== claim.localDay) {
        return { ok: false, reason: "source_changed" };
      }
      return { ok: true, expiresMs: Math.min(claimExpiresMs, endOfDay(task.planned).getTime()) };
    }
    const deadline = deadlineDue(task, settings);
    if (!deadline) return { ok: false, reason: "source_missing" };
    if (deadline.due.getTime() !== claimDueMs) return { ok: false, reason: "source_changed" };
    return { ok: true, expiresMs: Math.min(claimExpiresMs, deadline.expires.getTime()) };
  }

  if (claim.category === "habits") {
    const habit = state.habits.find((item) => item.id === claim.sourceId);
    if (!habit) return { ok: false, reason: "source_missing" };
    if (habit.retired !== null && habit.retired <= claim.localDay) {
      return { ok: false, reason: "habit_retired" };
    }
    if (state.logs.some((log) => log.id === habit.id && log.day === claim.localDay &&
        log.result !== "unlogged")) {
      return { ok: false, reason: "habit_logged" };
    }
    if (habit.start > claim.localDay || !habit.days ||
        !habit.days.includes(isoWeekday(claim.localDay))) {
      return { ok: false, reason: "habit_not_scheduled" };
    }
    const due = istInstant(claim.localDay, settings.habits.time);
    if (due.getTime() !== claimDueMs) return { ok: false, reason: "source_changed" };
    return { ok: true, expiresMs: Math.min(claimExpiresMs, endOfDay(claim.localDay).getTime()) };
  }

  const hasReview = (kind: string, day: string) =>
    state.reviews.some((review) => review.kind === kind && review.day === day);
  if (claim.category === "morning_review") {
    if (hasReview("Morning", claim.localDay)) return { ok: false, reason: "review_recorded" };
    const due = istInstant(claim.localDay, settings.morningReview.time);
    if (due.getTime() !== claimDueMs) return { ok: false, reason: "source_changed" };
    return { ok: true, expiresMs: Math.min(claimExpiresMs, endOfDay(claim.localDay).getTime()) };
  }
  if (claim.category === "evening_review") {
    if (hasReview("Day", claim.localDay)) return { ok: false, reason: "review_recorded" };
    const due = istInstant(claim.localDay, settings.eveningReview.time);
    if (due.getTime() !== claimDueMs) return { ok: false, reason: "source_changed" };
    return { ok: true, expiresMs: Math.min(claimExpiresMs, endOfDay(claim.localDay).getTime()) };
  }
  if (hasReview("Week", mondayOf(claim.localDay))) {
    return { ok: false, reason: "review_recorded" };
  }
  if (isoWeekday(claim.localDay) !== 7) return { ok: false, reason: "source_changed" };
  const due = istInstant(claim.localDay, settings.weeklyReview.time);
  if (due.getTime() !== claimDueMs) return { ok: false, reason: "source_changed" };
  return { ok: true, expiresMs: Math.min(claimExpiresMs, endOfDay(claim.localDay).getTime()) };
}

function finishOutcome(
  state: FinishState,
  reason: string | null = null,
  nextAttemptAt: string | null = null,
  acceptedAt: string | null = null,
): FinishOutcome {
  return { state, reason, nextAttemptAt, acceptedAt };
}

function retryDelay(attempt: number, random: () => number, retryAfterSeconds?: number) {
  const base = Math.min(BASE_BACKOFF_MS * 2 ** Math.min(Math.max(attempt - 1, 0), 10), MAX_BACKOFF_MS);
  const unit = Math.min(Math.max(random(), 0), 1);
  const jittered = Math.round(base * (0.8 + 0.4 * unit));
  const retryAfter = retryAfterSeconds && Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
    ? Math.min(Math.round(retryAfterSeconds * 1000), MAX_RETRY_AFTER_MS) : 0;
  return Math.max(jittered, retryAfter);
}

function scheduleRetry(
  nowMs: number,
  attemptCount: number,
  expiresMs: number,
  settings: ReminderSettings,
  retryAfterSeconds: number | undefined,
  random: () => number,
): FinishOutcome {
  if (attemptCount >= MAX_ATTEMPTS) {
    return finishOutcome("failed", "attempts_exhausted");
  }
  const nextMs = nowMs + retryDelay(attemptCount, random, retryAfterSeconds);
  if (!Number.isFinite(nextMs) || nextMs >= expiresMs) {
    return finishOutcome("expired", "expires_before_retry");
  }
  const next = new Date(nextMs);
  if (inQuietHours(next, settings)) {
    const end = quietHoursEnd(next, settings);
    if (end.getTime() >= expiresMs) return finishOutcome("skipped", "quiet_hours");
    return finishOutcome("deferred", "provider_error", end.toISOString());
  }
  return finishOutcome("scheduled", "provider_error", next.toISOString());
}

function parseRetryable(status: number) {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

function outcomeForResponse(
  status: number,
  retryAfterSeconds: number | undefined,
  claim: ClaimedDelivery,
  eligibility: Eligibility & { ok: true },
  nowMs: number,
  state: WorkerState,
  random: () => number,
): FinishOutcome {
  if (status >= 200 && status < 300) {
    return finishOutcome("accepted", null, null, new Date(nowMs).toISOString());
  }
  if (status >= 300 && status < 400) return finishOutcome("failed", "redirect_blocked");
  if (status === 404 || status === 410) return finishOutcome("failed", "subscription_gone");
  if (parseRetryable(status)) {
    return scheduleRetry(nowMs, claim.attemptCount, eligibility.expiresMs,
      claim.category === "test" ? { ...state.settings, quietEnabled: false } : state.settings, retryAfterSeconds, random);
  }
  return finishOutcome("failed", "provider_error");
}

async function finishClaim(rpc: ReminderRpc, claim: ClaimedDelivery, outcome: FinishOutcome) {
  const result = await rpc("reminder_finish", {
    p_delivery_id: claim.deliveryId,
    p_claim_token: claim.claimToken,
    p_state: outcome.state,
    p_reason: outcome.reason,
    p_next_attempt_at: outcome.nextAttemptAt,
    p_accepted_at: outcome.acceptedAt,
    p_device_updated_at: claim.deviceUpdatedAt,
  });
  if (result !== true) return false;
  return true;
}

function payloadFor(claim: ClaimedDelivery) {
  return JSON.stringify({
    v: 1,
    category: claim.category,
    tag: `lifeos-${claim.occurrenceId.toLowerCase()}`,
  });
}

export async function runReminderWorker(
  rpc: ReminderRpc,
  send: ReminderSend,
  options: WorkerOptions = {},
): Promise<WorkerResult> {
  const batchSize = options.batchSize ?? 5;
  const maxBatches = options.maxBatches ?? 4;
  const timeBudgetMs = options.timeBudgetMs ?? 60_000;
  const random = options.random ?? Math.random;
  const elapsed = options.elapsedMs ?? (() => Date.now());
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 10) {
    throw new Error("Invalid reminder batch size");
  }
  if (!Number.isInteger(maxBatches) || maxBatches < 1 || maxBatches > 10) {
    throw new Error("Invalid reminder batch limit");
  }

  const started = elapsed();
  const state = parseWorkerState(await rpc("reminder_worker_state"));
  const desired = desiredOccurrences(state);
  let synced = 0;
  if (state.settings.enabled) {
    for (let index = 0; index < desired.length; index += 100) {
      const chunk = desired.slice(index, index + 100);
      const count = await rpc("reminder_sync_occurrences", { items: chunk });
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
        throw new Error("Invalid reminder sync result");
      }
      synced += count;
    }
  }
  const cancelled = await rpc("reminder_reconcile_occurrences", { keep: desiredKeys(desired) });
  if (typeof cancelled !== "number" || !Number.isInteger(cancelled) || cancelled < 0) {
    throw new Error("Invalid reminder reconcile result");
  }

  const result: WorkerResult = {
    desired: desired.length,
    synced,
    cancelled,
    claimed: 0,
    finished: 0,
    accepted: 0,
  };
  for (let round = 0; round < maxBatches; round++) {
    if (elapsed() - started >= timeBudgetMs) break;
    const rawClaims = await rpc("reminder_claim", { batch_size: batchSize });
    const claims = parseClaims(rawClaims);
    if (!claims.length) break;
    result.claimed += claims.length;
    for (let index = 0; index < claims.length; index++) {
      const claim = claims[index];
      if (elapsed() - started >= timeBudgetMs) {
        // No send has started for the remaining claims in this batch. Return
        // them to the queue with a short delay and leave the rest for the
        // next scheduler invocation, keeping the invocation inside its wall
        // clock limit.
        const current = parseWorkerState(await rpc("reminder_worker_state"));
        const resumeAt = new Date(Date.parse(current.now) + 60_000).toISOString();
        for (const pending of claims.slice(index)) {
          if (await finishClaim(rpc, pending,
              finishOutcome("scheduled", "time_budget", resumeAt))) result.finished++;
        }
        return result;
      }
      // Preflight for suppression, TTL and retries. SQL makes the final decision.
      const fresh = parseWorkerState(await rpc("reminder_worker_state"));
      const now = new Date(fresh.now);
      const nowMs = now.getTime();
      const claimedExpiresMs = Date.parse(claim.expiresAt);
      if (!Number.isFinite(nowMs)) throw new Error("Invalid worker clock");
      if (!Number.isFinite(claimedExpiresMs) || nowMs >= claimedExpiresMs) {
        if (await finishClaim(rpc, claim, finishOutcome("expired", "expired"))) result.finished++;
        continue;
      }
      const freshDevice = fresh.devices.find((device) => device.id === claim.deviceId);
      if (claim.deviceState !== "active" || !claim.endpoint || !claim.p256dh || !claim.auth ||
          !freshDevice ||
          freshDevice.updatedAt !== claim.deviceUpdatedAt ||
          Date.parse(freshDevice.activatedAt) > Date.parse(claim.dueAt)) {
        if (await finishClaim(rpc, claim, finishOutcome("cancelled", "device_unavailable"))) result.finished++;
        continue;
      }
      const eligibility = claimEligibility(fresh, claim);
      if (!eligibility.ok) {
        if (await finishClaim(rpc, claim, finishOutcome("cancelled", eligibility.reason))) result.finished++;
        continue;
      }
      if (nowMs >= eligibility.expiresMs) {
        if (await finishClaim(rpc, claim, finishOutcome("expired", "expired"))) result.finished++;
        continue;
      }
      if (claim.category !== "test" && inQuietHours(now, fresh.settings)) {
        const end = quietHoursEnd(now, fresh.settings);
        const outcome = end.getTime() >= eligibility.expiresMs
          ? finishOutcome("skipped", "quiet_hours")
          : finishOutcome("deferred", "quiet_hours", end.toISOString());
        if (await finishClaim(rpc, claim, outcome)) result.finished++;
        continue;
      }
      const payload = payloadFor(claim);
      const startedSend = await rpc("reminder_begin_send", {
        p_delivery_id: claim.deliveryId, p_claim_token: claim.claimToken, p_device_updated_at: claim.deviceUpdatedAt,
      });
      if (startedSend !== true) {
        if (startedSend !== false) throw new Error("Invalid dispatch result");
        // SQL settled the denial or this token no longer owns the send.
        // A second finish could overwrite a deferral or an in-flight dispatch.
        result.finished++;
        continue;
      }
      const ttlSeconds = Math.max(1, Math.min(86_400,
        Math.floor((eligibility.expiresMs - nowMs) / 1000)));
      let response: SendResult;
      try {
        response = await send({
          endpoint: claim.endpoint, p256dh: claim.p256dh, auth: claim.auth,
        }, payload, { ttlSeconds });
      } catch (error) {
        const name = error instanceof Error ? error.name : "";
        response = {
          type: "indeterminate",
          reason: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network_error",
        };
      }
      let outcome: FinishOutcome;
      if (response.type === "indeterminate") {
        outcome = finishOutcome("indeterminate", response.reason);
      } else if (response.type === "failed") {
        outcome = finishOutcome("failed", response.reason);
      } else {
        outcome = outcomeForResponse(response.status, response.retryAfterSeconds,
          claim, eligibility, nowMs, fresh, random);
      }
      if (await finishClaim(rpc, claim, outcome)) result.finished++;
      if (outcome.state === "accepted") result.accepted++;
    }
  }
  return result;
}

// ---- Defensive parsing of database RPC payloads ----

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Invalid worker state: ${label}`);
  }
  return value as Record<string, unknown>;
}
function text(value: unknown, label: string) {
  if (typeof value !== "string") throw new Error(`Invalid worker state: ${label}`);
  return value;
}
function nullableText(value: unknown, label: string) {
  if (value !== null && typeof value !== "string") throw new Error(`Invalid worker state: ${label}`);
  return value;
}
function bool(value: unknown, label: string) {
  if (typeof value !== "boolean") throw new Error(`Invalid worker state: ${label}`);
  return value;
}
function int(value: unknown, label: string, min = 0, max = 2_147_483_647) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`Invalid worker state: ${label}`);
  }
  return value;
}
function list(value: unknown, label: string, max = 1000) {
  if (!Array.isArray(value) || value.length > max) throw new Error(`Invalid worker state: ${label}`);
  return value;
}
function timeValue(value: unknown, label: string) {
  const result = text(value, label);
  if (!timePattern.test(result)) throw new Error(`Invalid worker state: ${label}`);
  return result;
}
function dateValue(value: unknown, label: string) {
  const result = text(value, label);
  if (!dayPattern.test(result)) throw new Error(`Invalid worker state: ${label}`);
  return result;
}
function nullableDate(value: unknown, label: string) {
  return value === null ? null : dateValue(value, label);
}
function nullableTime(value: unknown, label: string) {
  return value === null ? null : timeValue(value, label);
}
function timestampValue(value: unknown, label: string) {
  const result = text(value, label);
  if (!Number.isFinite(Date.parse(result))) throw new Error(`Invalid worker state: ${label}`);
  return result;
}
function nullableTimestamp(value: unknown, label: string) {
  return value === null ? null : timestampValue(value, label);
}

export function parseWorkerState(value: unknown): WorkerState {
  const raw = record(value, "root");
  const now = timestampValue(raw.now, "now");
  const today = dateValue(raw.today, "today");
  const s = record(raw.settings, "settings");
  const enabled = bool(s.enabled, "settings.enabled");
  const enabledAt = nullableTimestamp(s.enabledAt, "settings.enabledAt");
  if (enabled && !enabledAt) throw new Error("Invalid worker state: enabledAt");
  const activeRaw = record(s.activeSince, "settings.activeSince");
  const activeSince: Partial<Record<ReminderCategory, string>> = {};
  for (const category of reminderCategories) {
    if (category in activeRaw && activeRaw[category] !== null) {
      activeSince[category] = timestampValue(activeRaw[category], `settings.activeSince.${category}`);
    }
  }
  const timeSetting = (key: string): TimeSetting => {
    const item = record(s[key], `settings.${key}`);
    return { enabled: bool(item.enabled, `settings.${key}.enabled`),
      time: timeValue(item.time, `settings.${key}.time`) };
  };
  const deadlineRaw = record(s.taskDeadline, "settings.taskDeadline");
  const settings: ReminderSettings = {
    enabled, enabledAt, activeSince,
    quietEnabled: bool(s.quietEnabled, "settings.quietEnabled"),
    quietStart: timeValue(s.quietStart, "settings.quietStart"),
    quietEnd: timeValue(s.quietEnd, "settings.quietEnd"),
    taskPlan: timeSetting("taskPlan"),
    taskDeadline: {
      enabled: bool(deadlineRaw.enabled, "settings.taskDeadline.enabled"),
      leadMinutes: int(deadlineRaw.leadMinutes, "settings.taskDeadline.leadMinutes", 0, 10080),
    },
    habits: timeSetting("habits"),
    morningReview: timeSetting("morningReview"),
    eveningReview: timeSetting("eveningReview"),
    weeklyReview: timeSetting("weeklyReview"),
  };
  if (settings.quietEnabled && settings.quietStart === settings.quietEnd) {
    throw new Error("Invalid worker state: quiet hours");
  }
  const tasks: WorkerTask[] = list(raw.tasks, "tasks", 300).map((entry) => {
    const item = record(entry, "task");
    return {
      id: text(item.id, "task.id"),
      version: int(item.version, "task.version", 0),
      planned: nullableDate(item.planned, "task.planned"),
      time: nullableTime(item.time, "task.time"),
      cutoff: nullableDate(item.cutoff, "task.cutoff"),
      deadline: nullableTime(item.deadline, "task.deadline"),
      done: bool(item.done, "task.done"),
    };
  });
  const habits: WorkerHabit[] = list(raw.habits, "habits", 300).map((entry) => {
    const item = record(entry, "habit");
    const days = item.days === null ? null : list(item.days, "habit.days", 7).map((day) =>
      int(day, "habit.day", 1, 7));
    return {
      id: text(item.id, "habit.id"),
      version: int(item.version, "habit.version", 0),
      start: dateValue(item.start, "habit.start"),
      retired: nullableDate(item.retired, "habit.retired"),
      days,
    };
  });
  const logs: WorkerLog[] = list(raw.logs, "logs", 600).map((entry) => {
    const item = record(entry, "log");
    return {
      id: text(item.id, "log.id"), day: dateValue(item.day, "log.day"),
      result: text(item.result, "log.result"),
    };
  });
  const reviews: WorkerReview[] = list(raw.reviews, "reviews", 50).map((entry) => {
    const item = record(entry, "review");
    return { kind: text(item.kind, "review.kind"), day: dateValue(item.day, "review.day") };
  });
  const devices: WorkerDevice[] = list(raw.devices, "devices", 20).map((entry) => {
    const item = record(entry, "device");
    return {
      id: text(item.id, "device.id"),
      updatedAt: timestampValue(item.updatedAt, "device.updatedAt"),
      activatedAt: timestampValue(item.activatedAt, "device.activatedAt"),
    };
  });
  return { now, today, settings, tasks, habits, logs, reviews, devices };
}

function parseClaims(value: unknown): ClaimedDelivery[] {
  const rows = list(value, "claims", 10);
  return rows.map((entry) => {
    const item = record(entry, "claim");
    const category = text(item.category, "claim.category");
    if (category !== "test" && !reminderCategories.includes(category as ReminderCategory)) {
      throw new Error("Invalid worker state: claim.category");
    }
    const deviceState = text(item.deviceState, "claim.deviceState");
    if (deviceState !== "active" && deviceState !== "revoked") {
      throw new Error("Invalid worker state: claim.deviceState");
    }
    const localDay = dateValue(item.localDay, "claim.localDay");
    const dueAt = timestampValue(item.dueAt, "claim.dueAt");
    const expiresAt = timestampValue(item.expiresAt, "claim.expiresAt");
    const deliveryId = text(item.deliveryId, "claim.deliveryId");
    const claimToken = text(item.claimToken, "claim.claimToken");
    const deviceId = text(item.deviceId, "claim.deviceId");
    const occurrenceId = text(item.occurrenceId, "claim.occurrenceId");
    if (!uuidPattern.test(deliveryId) || !uuidPattern.test(claimToken) ||
        !uuidPattern.test(deviceId) || !uuidPattern.test(occurrenceId)) {
      throw new Error("Invalid worker state: claim ids");
    }
    return {
      deliveryId, claimToken,
      attemptCount: int(item.attemptCount, "claim.attemptCount", 1, MAX_ATTEMPTS),
      deviceId,
      deviceName: text(item.deviceName, "claim.deviceName"),
      deviceState,
      endpoint: nullableText(item.endpoint, "claim.endpoint"),
      p256dh: nullableText(item.p256dh, "claim.p256dh"),
      auth: nullableText(item.auth, "claim.auth"),
      deviceUpdatedAt: timestampValue(item.deviceUpdatedAt, "claim.deviceUpdatedAt"),
      occurrenceId,
      category: category as WorkerCategory,
      localDay,
      sourceId: text(item.sourceId, "claim.sourceId"),
      sourceVersion: int(item.sourceVersion, "claim.sourceVersion", 0),
      dueAt, expiresAt,
    };
  });
}
