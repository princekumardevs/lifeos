import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
import { actualOffer, agendaActions, careerItem, careerSnapshot, confirmedActions } from "../lib/career.ts";
import { careerResponse } from "../lib/career-api.ts";
import { defaultReminderSettings } from "../lib/reminders.ts";
import { ist, shift } from "../lib/tasks.ts";
import { device, id, seed } from "./reminder-fixture.mjs";

const today = ist(), tomorrow = shift(today, 1);
const offer = { status: "Unknown", written: "Unknown", loi: "Received", currency: "INR" };
const application = (role = "Engineer") => ({ id: id(), version: 0, action: "application",
  profile: { organization: "Example Works", role, source: "https://example.invalid/apply" }, stage: "Selected" });
const activity = (a, version = 1) => ({ action: "activity", id: a.id, version, edit: false, link: null,
  activity: { id: id(), kind: "Technical interview", label: "Round one", status: "Confirmed",
    day: today, time: null, source: "Notice 1" } });
const migration = readFileSync("supabase/migrations/202612280002_career.sql", "utf8");

async function setup(t, populate) {
  const db = new PGlite();
  t.after(() => db.close());
  const fixture = await seed(db);
  const { auth } = fixture;
  if (populate) await populate(db, fixture);
  await db.exec(migration);
  const save = (item, key = id()) => auth("save_career($1,$2)", [JSON.stringify(item), key]);
  const read = async () => careerSnapshot.parse(await auth("career_snapshot()"));
  return { db, ...fixture, save, read };
}

test("career contracts preserve unknowns, zero and date precision; selection and LOI do not imply an offer", () => {
  const a = application();
  const item = { action: "offer", id: a.id, version: 1, offer: { ...offer, variable: "0" } };
  assert.deepEqual(careerItem.parse(item).offer, item.offer);
  assert.equal(actualOffer(null), false);
  assert.equal(actualOffer(offer), false);
  assert.equal(actualOffer({ ...offer, written: "Signed" }), true);
  for (const ctc of ["", 0, "123.456", "-1"]) assert.ok(!careerItem.safeParse({ ...item, offer: { ...offer, ctc } }).success);
  for (const profile of [{ source: "javascript:void(0)" }, { source: "https://user@site.invalid" },
    { notes: "ABCDE1234F" }, { registration: "2345 6789 1234" }, { password: "x" }, { binary: [1] }])
    assert.ok(!careerItem.safeParse({ ...a, profile }).success);
  const x = activity(a);
  const unknown = { ...x.activity, day: null, status: "Tentative" };
  assert.equal(careerItem.parse({ ...x, activity: unknown }).activity.day, null);
  for (const patch of [{ time: "13:20" }, { status: "Confirmed" }, { day: "2027-02-29" }])
    assert.ok(!careerItem.safeParse({ ...x, activity: { ...unknown, ...patch } }).success);
});

test("populated Phase 7B upgrade preserves all prior rows, frozen evidence, worker state and receipts", async t => {
  const inventory = async db => {
    const tables = (await db.query(`select schemaname||'.'||tablename name from pg_tables
      where schemaname in ('public','auth','life_private') and tablename not like 'career_%' order by 1`)).rows;
    return Object.fromEntries(await Promise.all(tables.map(async ({ name }) =>
      [name, (await db.query(`select to_jsonb(t) from ${name} t order by 1`)).rows])));
  };
  let before;
  const { db, read, auth, save } = await setup(t, async (db, { auth, worker, register, queue }) => {
    const rpc = (name, value) => auth(`${name}($1,$2)`, [JSON.stringify(value), id()]);
    await rpc("save_habit", { action: "define", id: id(), name: "Fixture", description: null, kind: "boolean",
      start: today, routine: "Morning", position: 0, version: 0, rule: { days: [1,2,3,4,5,6,7], target: null, unit: null } });
    await rpc("save_goal", { action: "define", id: id(), version: 0, name: "Fixture", category: "Personal",
      description: null, why: null, start: today, due: null, position: 0, kind: "numeric", baseline: 0, target: 10, unit: "km" });
    const journal = { id: id(), kind: "Day", title: null, day: today, body: ["a","b","c","d"], mood: null,
      archived: false, timeline: false, version: 0, capture: false };
    await rpc("save_journal", journal);
    await rpc("save_journal", { ...journal, version: 1 });
    await rpc("save_reminder_settings", { ...defaultReminderSettings, enabled: true });
    const d = await device();
    await register(d);
    await queue(d.id);
    await worker("reminder_heartbeat(true)");
    before = await inventory(db);
    for (const name of ["reminder_scheduler","reminder_preferences","reminder_occurrences","reminder_deliveries",
      "push_subscriptions","journal_entries","journal_revisions","tasks","habits","goals"])
      assert.ok(before[`public.${name}`].length, name);
  });
  assert.deepEqual(await inventory(db), before);
  assert.deepEqual(await read(), { applications: [], tasks: [] });
  await save(application());
  assert.deepEqual((await inventory(db))["public.journal_entries"], before["public.journal_entries"]);
  assert.equal((await auth("reminder_snapshot()")).devices.length, 1);
});

test("parallel roles, dated stages, independent offers/checks, optimistic conflicts and retry identity", async t => {
  const { save, read } = await setup(t);
  const a = application(), b = application("Intern");
  const key = id();
  await save(a, key);
  await save(b);
  const change = { ...a, version: 1, stage: "Onboarding" };
  await save(change);
  await save(a, key);
  await assert.rejects(save(change, key), /mismatch/);
  await assert.rejects(save(change), /Stale/);
  await save({ action: "offer", id: a.id, version: 2, offer: { ...offer, ctc: "891000.50" } });
  const check = { action: "check", id: a.id, edit: false, version: 3,
    check: { id: id(), status: "Pending", name: "Resume", due: today, source: "Notice" } };
  await save(check);
  const { applications } = await read();
  assert.equal(applications.length, 2);
  const [first, second] = [a,b].map(item => applications.find(x => x.id === item.id));
  assert.deepEqual(first.transitions.map(e => e.stage), ["Selected","Onboarding"]);
  assert.ok(first.transitions.every(e => Date.parse(e.at)));
  assert.equal(first.offer.ctc, "891000.50");
  assert.ok(!actualOffer(first.offer));
  assert.equal(second.version, 1);
  assert.equal(second.stage, "Selected");
  assert.equal(second.offer, null);
  assert.deepEqual(second.checks, []);
  assert.equal(confirmedActions(applications).length, 1);
  await save({ ...check, version: 4, edit: true, check: { ...check.check, status: "Complete" } });
  assert.deepEqual(confirmedActions((await read()).applications), []);
});

test("multiple rounds, tentative exclusion, amendments, task plan, archive, restore and reminder projection", async t => {
  const { save, read, task, auth, worker } = await setup(t);
  await auth("save_reminder_settings($1,$2)", [JSON.stringify({ ...defaultReminderSettings, enabled: true }), id()]);
  const a = application(), one = activity(a), two = activity(a, 2);
  await save(a);
  await save({ ...one, link: { id: task, version: 1 } });
  await save({ ...two, activity: { ...two.activity, status: "Tentative" } });
  let data = await read();
  assert.equal(data.applications[0].activities.length, 2);
  assert.equal(confirmedActions(data.applications).length, 1);
  assert.equal(agendaActions(confirmedActions(data.applications), data.tasks).length, 0);
  const linked = data.tasks[0];
  assert.equal(linked.cutoff, today);
  assert.equal(linked.deadline, null);
  await assert.rejects(auth("save_task($1,$2)", [JSON.stringify({ ...linked, cutoff: tomorrow }), id()]), /Career/);
  const amended = { ...one, version: 3, edit: true, link: { id: task, version: linked.version },
    activity: { ...one.activity, day: tomorrow, time: "14:35", source: "Notice 2" } };
  const key = id();
  await save(amended, key);
  await save(amended, key);
  data = await read();
  assert.equal(data.tasks[0].planned, today);
  assert.equal(data.tasks[0].cutoff, tomorrow);
  assert.equal(data.tasks[0].deadline, "14:35");
  const history = data.applications[0].activities.find(x => x.id === one.activity.id).history;
  assert.equal(history.length, 1);
  assert.equal(history[0].day, today);
  assert.equal(history[0].source, "Notice 1");
  const reminder = async () => (await worker("reminder_worker_state()")).tasks.find(t => t.id === task);
  assert.equal((await reminder()).deadline, "14:35");
  assert.equal((await reminder()).title, undefined);
  await save({ action: "archive", id: a.id, version: 4, archived: true });
  assert.deepEqual(confirmedActions((await read()).applications), []);
  assert.equal((await reminder()).cutoff, null);
  await save({ action: "archive", id: a.id, version: 5, archived: false });
  assert.equal((await reminder()).cutoff, tomorrow);
  await save({ ...amended, version: 6, link: null });
  assert.equal((await reminder()).cutoff, null);
  assert.equal(confirmedActions((await read()).applications)[0].day, tomorrow);
});

test("atomic task creation, replay and rollback on a rejected activity", async t => {
  const { save, read, sql } = await setup(t);
  const a = application(), x = activity(a);
  await save(a);
  const link = { id: id(), version: 0, title: "Prepare" }, key = id();
  await assert.rejects(save({ ...x, link, activity: { ...x.activity, day: null } }, key));
  assert.equal(await sql("select count(*)::int v from tasks"), 1);
  await save({ ...x, link }, key);
  await save({ ...x, link }, key);
  const data = await read();
  assert.equal(data.tasks.length, 1);
  assert.equal(data.tasks[0].version, 1);
  assert.equal(data.tasks[0].category, "Career");
  assert.equal(data.applications[0].version, 2);
  assert.equal(await sql("select count(*)::int v from tasks"), 2);
});

test("career RLS, RPC grants, anonymous and non-owner denial, foreign task and application isolation", async t => {
  const { db, auth, sql, other, save, read } = await setup(t);
  const a = application(), foreign = id();
  await save(a);
  await db.exec(`insert into tasks(owner_id,id,title,done,version) values('${other}','${foreign}','Other',false,1)`);
  await assert.rejects(save({ ...activity(a), link: { id: foreign, version: 1 } }), /Stale link/);
  await assert.rejects(save({ ...activity(a), id: id() }), /Stale application/);
  assert.equal((await read()).applications[0].version, 1);
  for (const name of ["career_applications","career_activities","career_checks"]) {
    assert.equal(await sql(`select relrowsecurity v from pg_class where relname='${name}'`), true);
    assert.equal(await sql(`select has_table_privilege('authenticated','${name}','INSERT,UPDATE,DELETE') v`), false);
    assert.equal(await sql(`select has_table_privilege('anon','${name}','SELECT') v`), false);
  }
  await db.exec("set role anon");
  await assert.rejects(db.query("select career_snapshot()"), /permission denied/);
  await assert.rejects(db.query("select save_career(null,null)"), /permission denied/);
  await db.exec(`reset role; set test.uid='${other}'`);
  assert.equal(await auth("(select count(*)::int from career_applications)"), 0);
  await assert.rejects(read(), /Forbidden/);
  await assert.rejects(save(application()), /Forbidden/);
});

test("career API gates identity and strict payloads; private no-store responses hide provider failures", async () => {
  const email = "owner@example.invalid";
  const user = { email, app_metadata: { provider: "google" }, email_confirmed_at: "today" };
  const db = { auth: { getUser: async () => ({ data: { user } }) }, rpc: async name =>
    name === "life_owner" ? { data: true } : name === "career_snapshot" ? { data: { applications: [], tasks: [] } }
      : { error: { code: "40001", message: "private content" } } };
  const post = (body, owner = email) => careerResponse(new Request("https://example.invalid/api/career",
    { method: "POST", body: JSON.stringify(body) }), db, owner);
  assert.equal((await post({}, "other@example.invalid")).status, 403);
  assert.equal((await post({ extra: true })).status, 400);
  const ok = await post({});
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get("cache-control"), /private.*no-store/);
  const conflict = await post({ change: { request: id(), item: application() } });
  assert.equal(conflict.status, 409);
  assert.equal(await conflict.text(), "");
  db.auth.getUser = async () => ({ data: { user: null } });
  assert.equal((await post({})).status, 401);
});
