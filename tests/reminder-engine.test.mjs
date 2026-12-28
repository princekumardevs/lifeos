import test from "node:test";
import assert from "node:assert/strict";
import { defaultReminderSettings } from "../lib/reminders.ts";
import { desiredOccurrences, istDay, istInstant, quietHoursEnd, inQuietHours, runReminderWorker }
  from "../supabase/functions/_shared/reminder-engine.ts";

const id = () => crypto.randomUUID();
const today = "2027-01-03", at = time => istInstant(today, time).toISOString();
const enabledAt = "2026-12-31T00:00:00Z";
function fixture() {
  return { today, now: at("09:00"), settings: { ...structuredClone(defaultReminderSettings), enabled: true,
    enabledAt, activeSince: {} }, tasks: [{ id: id(), planned: today, time: null, cutoff: today,
    deadline: "09:30", done: false, version: 1 }], habits: [{ id: id(), start: today, retired: null,
    days: [7], version: 1, unit: null, target: null }], logs: [], reviews: [],
    devices: [{ id: id(), updatedAt: enabledAt, activatedAt: enabledAt }] };
}
const categories = state => desiredOccurrences(state).map(row => row.category);

test("IST midnight, overnight and daytime quiet intervals include start and exclude end", () => {
  assert.equal(istDay(new Date("2026-12-31T18:30Z")), "2027-01-01");
  assert.equal(istDay(new Date("2026-12-31T18:29:59Z")), "2026-12-31");
  const settings = { ...defaultReminderSettings, quietEnabled: true };
  for (const time of ["22:00", "23:59", "00:00", "06:59"]) assert.ok(inQuietHours(new Date(at(time)), settings));
  assert.ok(!inQuietHours(new Date(at("07:00")), settings));
  assert.equal(quietHoursEnd(new Date(at("23:00")), settings).toISOString(), "2027-01-04T01:30:00.000Z");
  assert.ok(inQuietHours(new Date(at("09:00")), { ...settings, quietStart: "08:00", quietEnd: "10:00" }));
});

test("planned and cutoff occurrences stay distinct; date-only cutoff uses configured reminder base", () => {
  const s = fixture();
  const [plan, deadline] = desiredOccurrences(s);
  assert.deepEqual([plan.category, deadline.category], ["task_plan", "task_deadline"]);
  assert.equal(plan.dueAt, deadline.dueAt);
  assert.equal(deadline.expiresAt, at("09:31"));
  s.tasks[0].deadline = null;
  s.settings.taskPlan.time = "08:30";
  assert.equal(desiredOccurrences(s)[1].dueAt, at("08:00"));
  assert.equal(desiredOccurrences(s)[1].expiresAt, "2027-01-03T18:30:00.000Z");
  assert.equal(s.tasks[0].deadline, null);
  s.tasks[0].deadline = "09:30";
  s.now = at("09:31");
  assert.ok(!categories(s).includes("task_deadline"));
  s.settings.activeSince.task_plan = at("09:00");
  assert.ok(!categories(s).includes("task_plan"));
  s.settings.enabled = false;
  assert.deepEqual(categories(s), []);
});

test("late Sunday generation respects habits, local logs, completion and Monday review boundary", () => {
  const s = fixture();
  s.now = at("21:40");
  assert.deepEqual(categories(s), ["task_plan", "habits", "morning_review", "evening_review", "weekly_review"]);
  for (const patch of [{ days: [1] }, { start: "2027-01-04" }, { retired: today }])
    assert.ok(!categories({ ...s, habits: [{ ...s.habits[0], ...patch }] }).includes("habits"));
  s.tasks[0].done = true;
  s.logs = [{ id: s.habits[0].id, result: "done", day: today }];
  s.reviews = [{ kind: "Morning", day: today }, { kind: "Day", day: today }, { kind: "Week", day: "2026-12-28" }];
  assert.deepEqual(categories(s), []);
  s.logs[0].result = "unlogged";
  assert.deepEqual(categories(s), ["habits"]);
});

async function simulate({ edit = () => {}, category = "task_plan", status = 201, attempt = 1,
  retryAfterSeconds, send, elapsedMs } = {}) {
  const s = fixture(), finishes = [], sends = [];
  const claim = { ...desiredOccurrences(s).find(row => row.category === category),
    deliveryId: id(), occurrenceId: id(), deviceId: s.devices[0].id, deviceName: "Private device",
    deviceState: "active", claimToken: id(), attemptCount: attempt, deviceUpdatedAt: enabledAt,
    endpoint: "https://fcm.googleapis.com/push", auth: "secret", p256dh: "private" };
  let claimed = false;
  const result = await runReminderWorker(async (name, args) => {
    if (name === "reminder_worker_state") return s;
    if (name === "reminder_claim") {
      if (claimed) return [];
      claimed = true;
      edit(s, claim);
      return [claim];
    }
    if (name === "reminder_begin_send") return true;
    if (name === "reminder_finish") { finishes.push(args); return true; }
    return 0;
  }, async (target, payload, options) => {
    sends.push({ payload, options });
    return send ? send() : { type: "response", status, retryAfterSeconds };
  }, { random: () => 0.5, elapsedMs });
  assert.equal(finishes.length, 1);
  assert.equal(finishes[0].p_claim_token, claim.claimToken);
  return { ...finishes[0], sends, result, claim };
}

test("fresh pre-send state suppresses obsolete task, habit, device, review and expired work", async () => {
  for (const [category, edit, reason] of [
    ["task_plan", s => s.tasks[0].done = true, "completed"],
    ["task_plan", s => s.settings.enabled = false, "disabled"],
    ["task_plan", s => s.tasks[0].time = "12:00", "source_changed"],
    ["task_deadline", s => s.tasks[0].deadline = "12:00", "source_changed"],
    ["task_deadline", s => s.now = at("09:31"), "expired"],
    ["task_plan", s => s.devices = [], "device_unavailable"],
    ["task_plan", s => s.devices[0].updatedAt = at("09:00"), "device_unavailable"],
    ["habits", s => s.habits[0].retired = today, "habit_retired"],
    ["habits", s => s.logs.push({ id: s.habits[0].id, day: today, result: "amount", value: 0 }), "habit_logged"],
    ["morning_review", s => s.reviews.push({ kind: "Morning", day: today }), "review_recorded"],
  ]) {
    const result = await simulate({ category, edit });
    assert.equal(result.p_reason, reason);
    assert.equal(result.sends.length, 0);
  }
});

test("quiet hours defer or skip; budget gives unstarted claims back", async () => {
  const edit = s => Object.assign(s.settings, { quietEnabled: true, quietStart: "22:00", quietEnd: "10:00" });
  const deferred = await simulate({ edit });
  assert.equal(deferred.p_state, "deferred");
  assert.equal(deferred.p_next_attempt_at, at("10:00"));
  assert.equal((await simulate({ edit, category: "task_deadline" })).p_state, "skipped");
  let clock = -40000;
  const interrupted = await simulate({ elapsedMs: () => (clock += 40000) });
  assert.equal(interrupted.p_reason, "time_budget");
  assert.equal(interrupted.sends.length, 0);
});

test("bounded retries honor provider delay and expiry; lost responses never replay", async () => {
  for (const status of [408, 429, 503]) {
    const retry = await simulate({ status, attempt: 3 });
    assert.equal(retry.p_next_attempt_at, at("09:04"));
  }
  assert.equal((await simulate({ status: 429, retryAfterSeconds: 600 })).p_next_attempt_at, at("09:10"));
  assert.equal((await simulate({ status: 503, attempt: 6 })).p_reason, "attempts_exhausted");
  assert.equal((await simulate({ status: 503, retryAfterSeconds: 3600, category: "task_deadline" })).p_state, "expired");
  for (const status of [404, 410]) assert.equal((await simulate({ status })).p_reason, "subscription_gone");
  assert.equal((await simulate({ status: 302 })).p_reason, "redirect_blocked");
  assert.equal((await simulate({ status: 403 })).p_state, "failed");
  for (const name of ["TimeoutError", "TypeError"]) {
    const lost = await simulate({ send: () => { throw new DOMException("secret", name); } });
    assert.equal(lost.p_state, "indeterminate");
    assert.equal(lost.p_next_attempt_at, null);
    assert.equal(lost.sends.length, 1);
  }
});

test("accepted push carries a stable opaque tag and bounded TTL without source or device data", async () => {
  const accepted = await simulate({ category: "task_deadline" });
  assert.equal(accepted.p_state, "accepted");
  assert.equal(accepted.sends[0].options.ttlSeconds, 1860);
  assert.deepEqual(JSON.parse(accepted.sends[0].payload),
    { v: 1, tag: `lifeos-${accepted.claim.occurrenceId}`, category: "task_deadline" });
});
