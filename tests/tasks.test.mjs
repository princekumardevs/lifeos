import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { activeFor, ist, late, missed, task } from "../lib/tasks.ts";
import { agenda, clearFilters, dailyPlan, matches, monday, nextMonday, reschedule, shift } from "../lib/tasks.ts";
const item = {
  id: crypto.randomUUID(),
  title: "Apply",
  planned: "2027-01-01",
  time: "10:00",
  cutoff: "2027-01-02",
  deadline: "14:00",
  version: 0,
  done: false,
};
test("IST and time validation", () => {
  assert.equal(ist(new Date("2026-12-31T18:30Z")), "2027-01-01");
  assert.ok(task.safeParse(item).success);
  assert.ok(!task.safeParse({ ...item, cutoff: null }).success);
});
test("IST year-end rollover and date-only deadlines", () => {
  const before = new Date("2026-12-31T18:29:59.999Z");
  const after = new Date("2026-12-31T18:30:00Z");
  const dated = { ...item, cutoff: "2026-12-31", deadline: null };
  assert.equal(ist(before), "2026-12-31");
  assert.equal(ist(after), "2027-01-01");
  assert.equal(late(dated, before), false);
  assert.equal(late(dated, after), true);
  assert.equal(late({ ...dated, done: true }, after), false);
  assert.equal(late(item, new Date("2027-01-02T08:30:00Z")), false);
  assert.equal(late(item, new Date("2027-01-02T08:30:00.001Z")), true);
});
test("Today includes missed plans and unplanned deadlines; Inbox keeps unplanned work", () => {
  const today = "2027-01-01";
  const old = { ...item, planned: "2026-12-30", cutoff: null, deadline: null };
  const due = { ...item, planned: null, time: null, cutoff: today };
  const later = { ...item, planned: "2027-01-03" };
  const inbox = { ...old, planned: null, time: null };
  const tasks = [old, due, later, inbox, { ...old, done: true }];
  assert.equal(missed(old, today), true);
  assert.equal(late(old), false);
  assert.equal(missed(due, today), false);
  assert.deepEqual(activeFor(tasks, "Today", today), [due, old]);
  assert.deepEqual(activeFor(tasks, "Inbox", today), [due, inbox]);
  assert.deepEqual(activeFor(tasks, "All", today), [due, later, old, inbox]);
});
test("same-day deadlines sort by deadline time before plan time, with date-only last", () => {
  const early = { ...item, deadline: "08:00", time: "16:00" };
  const dateOnly = { ...item, deadline: null, time: "01:00" };
  assert.deepEqual(activeFor([item, dateOnly, early], "Today", item.planned), [early, item, dateOnly]);
  assert.equal(dateOnly.deadline, null);
});
test("owner isolation, replay and stale version", async () => {
  const db = new PGlite();
  try {
    const owner = crypto.randomUUID();
    await db.exec(
      `create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); insert into auth.users values ('${owner}'); create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$; grant usage on schema auth to authenticated;`,
    );
    await db.exec(
      readFileSync("supabase/migrations/202612220001_tasks.sql", "utf8"),
    );
    await db.exec(readFileSync("supabase/migrations/202612270001_daily_planning.sql", "utf8"));
    await db.exec(
      `insert into life_private.owner(uid) values ('${owner}');set role authenticated;set test.uid='${owner}'`,
    );
    const put = (id, value = item) =>
      db.query("select public.save_task($1,$2)", [JSON.stringify(value), id]);
    const req = crypto.randomUUID();
    await put(req);
    await put(req);
    assert.equal((await db.query("select * from tasks")).rows.length, 1);
    await assert.rejects(put(crypto.randomUUID()), /Stale edit/);
    await assert.rejects(put(req, { ...item, title: "Mismatch" }), /Request mismatch/);
    const first = { ...item, version: 1, done: true };
    const second = { ...item, version: 1, title: "Other device" };
    const results = await Promise.allSettled([
      put(crypto.randomUUID(), first), put(crypto.randomUUID(), second),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.match(results.find((r) => r.status === "rejected").reason.message, /Stale edit/);
    await put(req);
    const [saved] = (await db.query("select * from tasks")).rows;
    assert.equal(saved.version, 2);
    assert.equal(saved.done, !!saved.completed_at);
    await put(crypto.randomUUID(), { ...item, version: 2, done: true });
    assert.equal((await db.query("select completed_at is not null as stamped from tasks")).rows[0].stamped, true);
    await put(crypto.randomUUID(), { ...item, version: 3 });
    assert.equal((await db.query("select completed_at from tasks")).rows[0].completed_at, null);
    await assert.rejects(db.query("delete from tasks"), /permission denied/);
    await db.exec(`set test.uid='${crypto.randomUUID()}'`);
    assert.equal((await db.query("select * from tasks")).rows.length, 0);
    await assert.rejects(put(crypto.randomUUID()), /Forbidden/);
    await db.exec("set role anon");
    await assert.rejects(db.query("select * from tasks"), /permission denied/);
    await assert.rejects(put(crypto.randomUUID()), /permission denied/);
  } finally {
    await db.close();
  }
});

test("task metadata validates optional input and supports custom categories", () => {
  assert.ok(task.safeParse({ ...item, description: " A ", category: "Training", priority: "urgent" }).success);
  for (const bad of [{ description: "x".repeat(2001) }, { priority: "asap" }, { category: " " },
    { category: "x".repeat(41) }, { category: "a\nb" }, { description: 5 }])
    assert.equal(task.safeParse({ ...item, ...bad }).success, false);
});
test("Monday agenda spans years, includes deadline-only tasks and coalesces coincident dates", () => {
  assert.equal(monday("2027-01-01"), "2026-12-28");
  assert.equal(nextMonday("2026-12-28"), "2027-01-04");
  assert.equal(nextMonday("2027-01-03"), "2027-01-04");
  assert.equal(shift("2024-03-01", -1), "2024-02-29");
  const moved = reschedule(item, item.cutoff);
  const inbox = reschedule(item, null);
  assert.equal(moved.time, "10:00");
  assert.equal(inbox.time, null);
  assert.equal(inbox.deadline, "14:00");
  assert.equal(inbox.cutoff, item.cutoff);
  const week = agenda([moved, inbox], "2026-12-28");
  assert.equal(week.length, 7);
  assert.deepEqual(week[5].tasks, [moved, inbox]);
});
test("daily groups resolve overlaps deterministically and reopened events do not inflate progress", () => {
  const day = "2027-01-01";
  const due = { ...item, planned: "2026-12-30", cutoff: day };
  const focus = { ...item, id: crypto.randomUUID(), planned: null, time: null };
  const other = { ...item, id: crypto.randomUUID(), planned: "2026-12-30" };
  const early = { ...item, id: crypto.randomUUID(), time: "07:00" };
  const lateTask = { ...item, id: crypto.randomUUID() };
  const daily = { day, focus: { ids: [due.id, focus.id] }, finished: [{ item: focus }, { item: { ...item, done: true } }] };
  const tasks = [lateTask, due, focus, early, other];
  const plan = dailyPlan(tasks, daily);
  assert.deepEqual(plan, dailyPlan(tasks.reverse(), daily));
  assert.deepEqual(plan, { due: [due], selected: [focus], scheduled: [early, lateTask], missedPlans: [other], open: 5, done: 1, total: 6 });
  assert.equal(dailyPlan([], { ...daily, finished: [] }).total, 0);
  const now = new Date("2027-01-01T05:00Z");
  assert.ok(matches(other, { ...clearFilters, schedule: "missed" }, now));
  assert.ok(!matches(other, { ...clearFilters, schedule: "overdue" }, now));
});

test("populated upgrade, preserved completions, legacy writes, atomic events, search and focus isolation", async () => {
  const db = new PGlite();
  const owner = crypto.randomUUID();
  const uuid = () => crypto.randomUUID();
  const sql = async (s, args) => (await db.query(s, args)).rows;
  const put = (value, id = uuid()) => sql("select save_task($1,$2)", [value, id]);
  const migration = name => db.exec(readFileSync(`supabase/migrations/${name}.sql`, "utf8"));
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create table auth.users(id uuid primary key); insert into auth.users values ('${owner}');
      create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
      grant usage on schema auth to authenticated; set test.uid='${owner}'`);
    await migration("202612220001_tasks");
    await db.exec(`insert into life_private.owner(uid) values ('${owner}')`);
    const old = { ...item, done: true }, request = uuid();
    await put(old, request);
    const [before] = await sql("select * from tasks");
    await migration("202612270001_daily_planning");
    await db.exec("set role authenticated");
    await put(old, request);
    assert.deepEqual(await sql("select * from tasks"), [{ ...before, category: null, description: null, priority: "none" }]);
    const [stamp] = await sql("select occurred_at from task_activity");
    assert.deepEqual(stamp.occurred_at, before.completed_at);
    const day = (await sql("select (now() at time zone 'Asia/Kolkata')::date::text as day"))[0].day;
    const review = async () => (await sql("select planner_day($1) as data", [day]))[0].data;
    const enhanced = { ...item, version: 1, category: "Custom", priority: "high", description: "100% _() notes" };
    await put(enhanced);
    assert.equal((await review()).finished[0].item.done, false);
    const move = { ...old, planned: "2028-02-29", version: 2 }, retry = uuid();
    await put(move, retry);
    await put(move, retry);
    await assert.rejects(put(move), /Stale edit/);
    await put({ ...move, title: "New title", version: 3 });
    const [row] = await sql("select * from tasks");
    assert.equal(row.priority, "high");
    assert.equal(row.category, "Custom");
    assert.equal(row.description, enhanced.description);
    assert.equal((await review()).finished.length, 1);
    assert.equal((await review()).revision, "3");
    const events = await sql("select * from task_activity order by id");
    assert.deepEqual(events.map(e => e.kind), ["completed", "reopened", "rescheduled", "completed"]);
    assert.equal(events[2].old_time, "10:00");
    assert.equal(events[2].new_plan.toISOString().slice(0, 10), move.planned);
    await assert.rejects(put({ ...move, version: 4, priority: "unknown" }), /check constraint/);
    await assert.rejects(put({ ...move, version: 4, category: "invalid\ncategory" }), /check constraint/);
    // Force an event insert to fail after the task UPDATE, in this in-memory database only.
    await db.exec(`reset role; alter table task_activity add constraint simulate_failure
      check(kind <> 'reopened') not valid; set role authenticated`);
    const reopen = { ...move, version: 4, done: false }, replay = uuid();
    await assert.rejects(put(reopen, replay), /simulate_failure/);
    assert.deepEqual(await sql("select * from tasks"), [row]);
    assert.equal((await review()).revision, "3");
    await db.exec("reset role; alter table task_activity drop constraint simulate_failure; set role authenticated");
    await put(reopen, replay);
    assert.equal((await review()).revision, "4");
    await put({ ...move, version: 5 });
    for (let i=0; i<35; i++) await put({ ...old, id: uuid() });
    const search = "select id from search_completed($1,'high','custom','planned','',$2)";
    assert.deepEqual(await sql(search, ["% _() NOTES", day]), [{ id: item.id }]);
    assert.deepEqual(await sql(search, ["%xxx", day]), []);
    const ids = [uuid(), uuid(), uuid(), uuid()];
    for (const id of ids) await put({ ...item, id });
    const focus = (index, version, selected = true, request = uuid()) =>
      sql("select save_focus($1,$2)", [{ task_id: ids[index], version, selected, day }, request]);
    const token = uuid();
    await focus(0, 0, true, token);
    await focus(0, 0, true, token);
    await assert.rejects(focus(0, 1), /Refresh focus/);
    await focus(1, 1);
    const results = await Promise.allSettled([focus(2, 2), focus(3, 2)]);
    assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
    assert.equal((await review()).focus.ids.length, 3);
    await assert.rejects(focus(3, 3), /Refresh focus/);
    await focus(0, 3, false);
    assert.equal((await review()).focus.ids.length, 2);
    const tomorrow = shift(day, 1);
    await assert.rejects(sql("select save_focus($1,$2)", [
      { task_id: ids[0], version: 0, selected: true, day: tomorrow }, uuid(),
    ]), /Refresh focus/);
    assert.deepEqual((await sql("select planner_day($1) as data", [tomorrow]))[0].data.focus.ids, []);
    assert.equal((await sql("select version from tasks where id=$1", [ids[0]]))[0].version, 1);
    for (const table of ["tasks", "daily_focus", "task_activity"])
      await assert.rejects(sql(`delete from ${table}`), /permission denied/);
    await db.exec(`set test.uid='${uuid()}'`);
    assert.deepEqual(await sql("select * from task_activity"), []);
    assert.deepEqual(await sql("select * from daily_focus"), []);
    assert.deepEqual((await review()).finished, []);
    assert.deepEqual(await sql(search, ["notes", day]), []);
    await assert.rejects(focus(3, 4), /Forbidden/);
    await assert.rejects(put(item), /Forbidden/);
    await db.exec("set role anon");
    await assert.rejects(review(), /permission denied/);
    await assert.rejects(focus(2, 4), /permission denied/);
  } finally { await db.close(); }
});
