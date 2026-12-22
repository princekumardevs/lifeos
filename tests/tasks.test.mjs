import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { activeFor, ist, late, missed, task } from "../lib/tasks.ts";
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
