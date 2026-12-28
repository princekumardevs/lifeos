import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { calendarRange } from "../lib/goals.ts";
import {
  databaseResult, journalItem, journalQuery, journalRequest, journalResult,
  matchesQuery, types,
} from "../lib/journal.ts";
import { journalResponse } from "../lib/journal-api.ts";
import {
  combined, evidence, labels, periods, prompts, range, ratio, summary,
} from "../lib/reviews.ts";
import { ist, monday, shift } from "../lib/tasks.ts";

const uuid = () => crypto.randomUUID();
const today = ist();
const at = (day, time = "00:00:00") => `${day}T${time}+05:30`;
const entry = (over = {}) => ({
  id: uuid(), day: today, kind: "Journal", title: "Private title", mood: "Calm",
  body: ["Private body"], archived: false, timeline: false, version: 0, capture: false, ...over,
});
const review = (kind, day, over = {}) => ({
  id: uuid(), day, kind, title: null, mood: null,
  body: Array.from({ length: kind === "Morning" ? 3 : kind === "Day" ? 4 : 1 }, (_, i) => `Prompt ${i + 1}`),
  archived: false, timeline: false, version: 0, capture: false, ...over,
});

test("period ranges, prompts, schema refinements and ratio helpers", () => {
  assert.deepEqual(range("2024-02-03", "Month"), ["2024-02-01", "2024-02-29"]);
  assert.deepEqual(range("2025-05-02", "Quarter"), ["2025-04-01", "2025-06-30"]);
  assert.deepEqual(range("2024-12-31", "Year"), ["2024-01-01", "2024-12-31"]);
  assert.deepEqual(range("2026-12-27", "Week"), ["2026-12-21", "2026-12-27"]);
  assert.deepEqual(range("2026-12-27", "Day"), ["2026-12-27", "2026-12-27"]);
  for (const period of periods) assert.equal(period === "Morning" || period === "Day" ? "2024-02-03"
    : calendarRange("2024-02-03", period)[0], range("2024-02-03", period)[0]);
  assert.deepEqual(periods.map(prompts).map(p => p.length), [3, 4, 1, 1, 1, 1]);
  assert.equal(labels.Day, "Evening review");
  assert.equal(ratio({ done: 0, eligible: 0 }), "0 / 0 · unavailable");
  assert.equal(ratio({ done: 2, eligible: 3 }), "2 / 3 · 67%");
  assert.deepEqual(combined([{ done: 2, eligible: 5 }, { done: 1, eligible: 3 }]), { done: 3, eligible: 8 });
  assert.deepEqual(combined([]), { done: 0, eligible: 0 });
});

test("journal item, query and request schemas enforce writing and review boundaries", () => {
  const week = shift(monday(today), -14);
  assert.equal(journalItem.safeParse(entry()).success, true);
  assert.equal(journalItem.safeParse(entry({ title: null, mood: null, kind: "Decision" })).success, true);
  assert.equal(journalItem.safeParse(review("Morning", today)).success, true);
  assert.equal(journalItem.safeParse(review("Day", today, { capture: true })).success, true);
  assert.equal(journalItem.safeParse(review("Week", week, { capture: true })).success, true);
  for (const bad of [
    entry({ mood: "Sleepy" }), entry({ kind: "Week" }), entry({ title: "   " }), entry({ title: "x".repeat(161) }),
    entry({ body: [] }), entry({ body: ["   "] }), entry({ body: ["a", "b"] }), entry({ body: ["x".repeat(20001)] }),
    entry({ body: ["a\0b"] }), entry({ version: -1 }), entry({ version: 1.5 }), entry({ capture: true }),
    entry({ extra: true }), entry({ day: "2026-02-30" }),
    review("Morning", today, { title: "x" }), review("Day", today, { mood: "Calm" }),
    review("Week", week, { archived: true }), review("Week", week, { timeline: true }),
    review("Week", shift(week, 1)), review("Morning", today, { body: ["one"] }),
    review("Day", today, { body: ["one", "two", "three"] }), review("Year", "2025-06-01"),
    review("Morning", today, { capture: true }),
  ]) assert.equal(journalItem.safeParse(bad).success, false, JSON.stringify(bad));

  const list = { view: "list", from: shift(today, -1), to: today, archived: false, timeline: false,
    term: "", type: null, before: null };
  assert.equal(journalQuery.safeParse(list).success, true);
  assert.equal(journalQuery.safeParse({ ...list, from: today, to: shift(today, -1) }).success, false);
  assert.equal(journalQuery.safeParse({ ...list, type: "Week" }).success, false);
  assert.equal(journalQuery.safeParse({ ...list, term: "x".repeat(121) }).success, false);
  assert.equal(journalQuery.safeParse({ ...list, extra: 1 }).success, false);
  assert.equal(journalQuery.safeParse({ view: "entry", id: uuid(), revision: null }).success, true);
  assert.equal(journalQuery.safeParse({ view: "review", period: "Week", day: week, revision: null }).success, true);
  assert.equal(journalQuery.safeParse({ view: "review", period: "Week", day: shift(week, 1), revision: null }).success, false);
  assert.equal(journalQuery.safeParse({ view: "export", from: today, to: today, entries: false, reviews: false, content: false }).success, false);
  assert.equal(journalQuery.safeParse({ view: "export", from: shift(today, -1), to: today, entries: true, reviews: true, content: false }).success, true);
  const change = { request: uuid(), item: entry() };
  assert.equal(journalRequest.safeParse({ query: list, change }).success, true);
  assert.equal(journalRequest.safeParse({ query: list, change: { ...change, item: entry({ day: shift(today, 1) }) } }).success, false);
  assert.equal(journalRequest.safeParse({ query: { view: "export", from: today, to: today, entries: true, reviews: true, content: false }, change }).success, false);
  assert.equal(journalRequest.safeParse({ query: { view: "review", period: "Day", day: shift(today, 1), revision: null } }).success, false);
  assert.equal(types.includes("Decision"), true);
});

test("evidence transforms bounded sources and summary rejects broken invariants", () => {
  const now = new Date();
  const base = {
    captured: now.toISOString(), today: ist(now), start: ist(now), end: ist(now),
    tasks: { distinct: 0, completions: 0, reopened: 0, rescheduled: 0 },
    habits: [], logs: [], goals: [],
  };
  assert.deepEqual(evidence.parse(base).habits, []);
  const habit = {
    id: uuid(), version: 1, name: "Read", description: null, kind: "boolean",
    start: shift(today, -1), routine: "Morning", position: 0, retired: null,
    rules: [{ days: [1, 2, 3, 4, 5, 6, 7], target: null, unit: null, effective: shift(today, -1) }],
  };
  const log = { id: habit.id, version: 1, day: shift(today, -1), result: "done", value: null };
  const transformed = evidence.parse({ ...base, start: shift(today, -1), habits: [habit], logs: [log] });
  assert.deepEqual(transformed.habits, [{ id: habit.id, name: "Read", done: 1, eligible: 1, missing: 0, failed: 0, partial: 0 }]);
  assert.equal(transformed.start, shift(today, -1));
  assert.equal(transformed.end, today);

  const goalA = { id: uuid(), name: "A", unit: null, next: null, points: [], milestones: [] };
  const goalB = { id: uuid(), name: "B", unit: null, next: null, points: [], milestones: [] };
  for (const bad of [
    { ...base, today: shift(today, -1) },
    { ...base, tasks: { ...base.tasks, distinct: 1, completions: 0 } },
    { ...base, tasks: { ...base.tasks, distinct: 0, completions: 1 } },
    { ...base, start: shift(today, 1) },
    { ...base, start: "2020-01-01" },
    { ...base, goals: [goalA, { ...goalB, id: goalA.id }] },
    { ...base, start: shift(today, -1), habits: [habit], logs: [{ ...log, id: uuid() }] },
    { ...base, start: shift(today, -1), habits: [habit, habit], logs: [] },
    { ...base, start: shift(today, -1), habits: [{ ...habit, rules: [{ ...habit.rules[0], days: [((new Date(today).getUTCDay() || 7) % 7) + 1] }] }], logs: [log] },
    { ...base, start: shift(today, -1), habits: [{ ...habit, id: log.id }], logs: [{ ...log, id: log.id }, { ...log, id: log.id }] },
    { ...base, start: shift(today, -1), habits: [{ ...habit, start: today, rules: [{ ...habit.rules[0], effective: today }] }], logs: [log] },
    { ...base, start: shift(today, -1), habits: [habit], logs: [{ ...log, day: shift(today, 1) }] },
    { ...base, logs: [log] },
  ]) assert.equal(evidence.safeParse(bad).success, false);
  const { habits: _habits, logs: _logs, ...summaryBase } = base;
  // Duplicate goal ids and missing unit/points invariants are checked on the summary.
  assert.equal(summary.safeParse({ ...summaryBase, habits: [{ id: uuid(), name: "Broken", done: 0, eligible: 1, missing: 0, failed: 0, partial: 0 }] }).success, false);
  assert.equal(summary.safeParse({ ...summaryBase, goals: [{ id: uuid(), name: "Score", unit: null, next: null,
    points: [{ day: today, value: 1 }], milestones: [] }] }).success, false);
  assert.equal(summary.safeParse({ ...summaryBase, goals: [{ id: uuid(), name: "Score", unit: "km", next: null,
    points: [{ day: shift(today, 1), value: 1 }], milestones: [] }] }).success, false);
  assert.equal(summary.safeParse({ ...summaryBase, goals: [{ id: uuid(), name: "Score", unit: null, next: null,
    points: [], milestones: [{ day: shift(today, 1), name: "Late" }] }] }).success, false);
  assert.equal(summary.safeParse({ ...summaryBase, goals: [goalA, { ...goalB, id: goalA.id }] }).success, false);
});

async function setup(t, populated = false) {
  const db = new PGlite();
  t.after(() => db.close());
  const owner = uuid(), other = uuid();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key); insert into auth.users values ('${owner}'),('${other}');
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    grant usage on schema auth to authenticated; set test.uid='${owner}'`);
  const apply = name => db.exec(readFileSync(`supabase/migrations/${name}.sql`, "utf8"));
  for (const name of ["202612220001_tasks", "202612270001_daily_planning", "202612270002_habits", "202612270003_goals"])
    await apply(name);
  await db.exec(`insert into life_private.owner(uid) values ('${owner}')`);
  if (populated) {
    await db.exec("set role authenticated");
    const taskId = uuid();
    await db.query("select save_task($1,$2)", [JSON.stringify({ id: taskId, title: "Keep", version: 0, done: false,
      planned: null, time: null, cutoff: null, deadline: null }), uuid()]);
    await db.query("select save_habit($1,$2)", [JSON.stringify({ action: "define", id: uuid(), name: "Keep",
      description: null, kind: "boolean", start: today, routine: "Morning", position: 0, version: 0,
      rule: { days: [1, 2, 3, 4, 5, 6, 7], target: null, unit: null } }), uuid()]);
    await db.query("select save_goal($1,$2)", [JSON.stringify({ action: "define", id: uuid(), version: 0,
      name: "Keep", description: null, why: null, category: "Personal", start: today, due: null, position: 0,
      kind: "numeric", baseline: 0, target: 10, unit: "km" }), uuid()]);
    await db.exec("reset role");
  }
  const previous = ["life_private.owner", "life_private.receipts", "tasks", "task_activity", "daily_focus",
    "habits", "habit_rules", "habit_logs", "habit_corrections", "goals", "goal_milestones", "goal_observations",
    "goal_links", "goal_visions"];
  const inventory = () => Promise.all(previous.map(async name =>
    (await db.query(`select to_jsonb(t) from ${name} t order by 1`)).rows));
  const before = await inventory();
  if (populated) assert.ok(before.some(rows => rows.length));
  await apply("202612270004_journal_reviews");
  assert.deepEqual(await inventory(), before);
  await db.exec("set role authenticated");
  const save = (item, key = uuid()) => db.query("select save_journal($1::jsonb,$2::uuid) as ok",
    [JSON.stringify(item), key]).then(r => r.rows[0].ok);
  const rawRead = async query => (await db.query("select read_journal($1::jsonb) as data",
    [JSON.stringify(query)])).rows[0].data;
  const read = async query => {
    const raw = await rawRead(query);
    const stored = databaseResult.parse(raw);
    const result = journalResult.parse(stored);
    assert.equal(matchesQuery(query, result), true);
    return { raw, result };
  };
  const asSuper = fn => async () => {
    await db.exec("reset role");
    try { return await fn(); } finally { await db.exec("set role authenticated"); }
  };
  return { db, owner, other, save, read, rawRead, asSuper, apply };
}

test("journal CRUD, revisions, receipts, archive/timeline, list search paging, export and isolation", async t => {
  const { db, owner, other, save, read, rawRead, asSuper } = await setup(t, true);
  const item = entry({ day: shift(today, -2), kind: "Decision", title: "Alpha thought", mood: "Calm",
    body: ["GARDEN plan with a calm start"] });
  const key = uuid();
  assert.equal(await save(item, key), true);
  assert.equal(await save(item, key), true);
  await assert.rejects(save({ ...item, body: ["Different payload"] }, key), /Request mismatch/);
  const current = (await read({ view: "entry", id: item.id, revision: null })).result;
  assert.equal(current.view, "entry");
  assert.equal(current.row.version, 1);
  assert.equal(current.latest, 1);
  assert.equal(current.row.title, "Alpha thought");
  assert.equal(current.row.evidence, null);
  assert.deepEqual(current.row.body, item.body);

  const missing = (await read({ view: "entry", id: uuid(), revision: null })).result;
  assert.deepEqual(missing, { view: "entry", row: null, latest: null });
  await assert.rejects(read({ view: "entry", id: uuid(), revision: 1 }), /Invalid revision/);
  await assert.rejects(read({ view: "entry", id: item.id, revision: 0 }), /Invalid revision/);
  await assert.rejects(read({ view: "entry", id: item.id, revision: 2 }), /Invalid revision/);

  const edited = { ...item, version: 1, title: "Alpha edited", mood: "Sad", body: ["Edited body mentions ocean"] };
  assert.equal(await save(edited), true);
  const latest = (await read({ view: "entry", id: item.id, revision: null })).result;
  assert.equal(latest.row.version, 2);
  assert.equal(latest.row.title, "Alpha edited");
  assert.equal(latest.row.mood, "Sad");
  assert.deepEqual(latest.row.body, edited.body);
  assert.ok(Date.parse(latest.row.edited) >= Date.parse(latest.row.created));
  assert.equal(latest.row.created, current.row.created);
  const old = (await read({ view: "entry", id: item.id, revision: 1 })).result;
  assert.equal(old.row.version, 1);
  assert.equal(old.row.title, "Alpha thought");
  assert.deepEqual(old.row.body, item.body);
  assert.equal(old.latest, 2);
  const rev2 = (await read({ view: "entry", id: item.id, revision: 2 })).result;
  assert.equal(rev2.row.version, 2);
  assert.equal(rev2.row.title, "Alpha edited");
  await assert.rejects(read({ view: "entry", id: item.id, revision: 3 }), /Invalid revision/);
  await assert.rejects(save(edited), /Stale journal/);
  await assert.rejects(save({ ...item, version: 1, body: ["Stale"] }), /Stale journal/);
  await assert.rejects(save({ ...item, version: 2, day: shift(today, -3) }), /Stale journal/);
  await assert.rejects(save({ ...item, version: 2, kind: "Journal" }), /Stale journal/);

  const archived = { ...latest.row, version: 2, archived: true, timeline: false, capture: false };
  delete archived.created; delete archived.edited; delete archived.evidence;
  assert.equal(await save(archived), true);
  const archivedRow = (await read({ view: "entry", id: item.id, revision: null })).result.row;
  assert.equal(archivedRow.version, 3);
  assert.equal(archivedRow.archived, true);
  assert.equal(archivedRow.timeline, false);
  const restored = { ...archived, version: 3, archived: false, timeline: true };
  assert.equal(await save(restored), true);
  const restoredRow = (await read({ view: "entry", id: item.id, revision: null })).result.row;
  assert.equal(restoredRow.version, 4);
  assert.equal(restoredRow.archived, false);
  assert.equal(restoredRow.timeline, true);
  assert.equal((await read({ view: "entry", id: item.id, revision: 3 })).result.row.archived, true);
  assert.equal((await read({ view: "entry", id: item.id, revision: 3 })).result.row.timeline, false);

  // Bulk index rows for search, cursor and type/range filters. One is archived.
  const from = shift(today, -12), to = today;
  const bulk = [];
  for (let i = 0; i < 22; i++) {
    const day = shift(from, i % 11);
    bulk.push({ id: uuid(), day, kind: types[i % types.length], title: `Entry ${i}${i % 7 === 0 ? " needle" : ""}`,
      mood: null, body: [`body ${i}${i === 5 ? " findme" : ""}`], archived: i === 21, timeline: i % 5 === 0 });
  }
  await asSuper(async () => {
    for (const [i, r] of bulk.entries()) {
      const stamp = new Date(Date.now() + i * 1000).toISOString();
      await db.query(`insert into public.journal_entries
        (owner_id,id,day,kind,title,mood,body,archived,timeline,created,edited,version,evidence)
        values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,1,null)`,
        [owner, r.id, r.day, r.kind, r.title, r.mood, r.body, r.archived, r.timeline, stamp]);
    }
  })();
  const morning = review("Morning", today);
  assert.equal(await save(morning), true);
  const dayReview = review("Day", today);
  assert.equal(await save(dayReview), true);
  const dayReviewRow = (await read({ view: "review", period: "Day", day: today, revision: null })).result;
  assert.equal(dayReviewRow.row.version, 1);
  assert.ok(dayReviewRow.row.evidence);

  const list = (over = {}) => ({ view: "list", from, to, archived: false, timeline: false, term: "",
    type: null, before: null, ...over });
  const all = (await read(list())).result;
  assert.equal(all.rows.length, 21);
  const expected = [...bulk.filter(r => !r.archived), { id: item.id, day: item.day, kind: "Decision",
    title: "Alpha edited", mood: "Sad", archived: false, timeline: true }]
    .filter(r => r.day >= from && r.day <= to)
    .sort((a, b) => a.day < b.day ? 1 : a.day > b.day ? -1 : a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
  assert.equal(expected.length, 22); // 21 active bulk rows plus the edited entry
  for (const row of all.rows) {
    assert.equal("body" in row, false);
    assert.equal("evidence" in row, false);
    assert.equal(row.archived, false);
  }
  assert.deepEqual(all.rows.map(r => r.id), expected.slice(0, 21).map(r => r.id));
  const last = all.rows.at(-1);
  const nextPage = (await read(list({ before: { day: last.day, id: last.id } }))).result;
  assert.equal(nextPage.rows.length, 1);
  assert.deepEqual(all.rows.map(r => r.id).concat(nextPage.rows[0].id), expected.map(r => r.id));
  const archivedList = (await read(list({ archived: true }))).result;
  assert.deepEqual(archivedList.rows.map(r => r.id), [bulk[21].id]);
  assert.deepEqual((await read(list({ archived: true, timeline: true }))).result.rows, []);
  const timeline = (await read(list({ timeline: true }))).result;
  assert.ok(timeline.rows.length > 0);
  assert.ok(timeline.rows.every(r => r.timeline));
  const needle = (await read(list({ term: "NEEDLE" }))).result;
  assert.deepEqual(new Set(needle.rows.map(r => r.title)),
    new Set(expected.filter(r => r.title?.toLowerCase().includes("needle")).map(r => r.title)));
  const bodyTerm = (await read(list({ term: "FINDME" }))).result;
  assert.deepEqual(bodyTerm.rows.map(r => r.id), [bulk[5].id]);
  assert.deepEqual((await read(list({ term: "absent-term" }))).result.rows, []);
  const decisions = (await read(list({ type: "Decision" }))).result;
  assert.ok(decisions.rows.length > 0);
  assert.ok(decisions.rows.every(r => r.kind === "Decision"));
  const narrow = (await read(list({ from: shift(today, -3), to: shift(today, -1) }))).result;
  assert.ok(narrow.rows.every(r => r.day >= shift(today, -3) && r.day <= shift(today, -1)));
  assert.ok(narrow.rows.length >= 1);

  const exportBase = { view: "export", from, to, entries: true, reviews: true, content: false };
  const index = (await read(exportBase)).result;
  const exportedEntries = expected.length + 1; // export includes the archived entry
  assert.equal(index.records.length, exportedEntries + 2);
  assert.ok(index.records.some(r => r.id === bulk[21].id && r.archived));
  for (const r of index.records) {
    assert.equal("body" in r, false);
    assert.equal("evidence" in r, false);
    if (r.kind === "Morning") assert.equal(r.captured, null);
    else if (r.kind === "Day") assert.ok(r.captured);
    else assert.equal(r.captured, null);
  }
  const content = (await read({ ...exportBase, content: true })).result;
  assert.equal(content.records.length, exportedEntries + 2);
  for (const r of content.records) {
    assert.equal("owner_id" in r, false);
    assert.ok(Array.isArray(r.body));
    if (r.kind === "Day") assert.ok(r.evidence);
    else assert.equal(r.evidence, null);
  }
  assert.equal(content.records.find(r => r.id === morning.id).body.length, 3);
  const entriesOnly = (await read({ ...exportBase, reviews: false })).result;
  assert.ok(entriesOnly.records.every(r => !periods.includes(r.kind)));
  const reviewsOnly = (await read({ ...exportBase, entries: false })).result;
  assert.deepEqual(reviewsOnly.records.map(r => r.kind).sort(), ["Day", "Morning"]);
  const narrowExport = (await read({ ...exportBase, from: today, to: today, entries: false })).result;
  assert.deepEqual(narrowExport.records.map(r => r.id).sort(), [morning.id, dayReview.id].sort());

  // Invalid ranges and malformed SQL parameters.
  await assert.rejects(rawRead({ ...exportBase, from: today, to: shift(today, -1) }), /Invalid range/);
  await assert.rejects(rawRead(list({ from: today, to: shift(today, -1) })), /Invalid range/);
  await assert.rejects(rawRead({ view: "unknown" }), /Invalid request/);

  // Owner isolation, RLS, anon denial and write denial through direct table access.
  await db.exec(`set test.uid='${other}'`);
  await assert.rejects(save(entry()), /Forbidden/);
  await assert.rejects(rawRead(list()), /Forbidden/);
  await assert.rejects(db.query("select review_evidence($1::date,'Day')", [today]), /Forbidden/);
  assert.equal((await db.query("select count(*)::int n from public.journal_entries")).rows[0].n, 0);
  assert.equal((await db.query("select count(*)::int n from public.journal_revisions")).rows[0].n, 0);
  await db.exec("reset role");
  await db.exec("set role authenticated");
  await db.exec(`set test.uid='${owner}'`);
  assert.ok((await db.query("select count(*)::int n from public.journal_entries")).rows[0].n > 0);
  for (const sql of [
    "insert into public.journal_entries(owner_id,id,day,kind,body,archived,timeline,created,edited,version) values(auth.uid(),gen_random_uuid(),current_date,'Journal',array['x'],false,false,now(),now(),1)",
    `update public.journal_entries set title='x' where id='${item.id}'`,
    `delete from public.journal_entries where id='${item.id}'`,
  ]) await assert.rejects(db.exec(sql), /permission denied/);
  await db.exec("reset role");
  await db.exec("set role anon");
  await assert.rejects(rawRead(list()), /permission denied/);
  await assert.rejects(save(entry()), /permission denied/);
  await assert.rejects(db.query("select review_evidence($1,'Day')", [today]), /permission denied/);
  await db.exec("reset role");
  await db.exec("set role authenticated");
  await db.exec(`set test.uid='${owner}'`);
});

test("review evidence uses the calling statement's snapshot and timestamp", async t => {
  const { db, save, read } = await setup(t);
  const goal = { action: "define", id: uuid(), version: 0, name: "New goal", description: null, why: null,
    category: "Personal", start: today, due: null, position: 0, kind: "milestone",
    baseline: null, target: null, unit: null };
  // Force the write to run first within the same statement, without a second connection.
  const { rows: [same] } = await db.query(`
    with written as materialized (select save_goal($1,$2) as ok)
    select review_evidence($3,'Day') as data, statement_timestamp() as stamp
    from written where ok`, [JSON.stringify(goal), uuid(), today]);
  assert.deepEqual(same.data.goals, []);
  assert.equal(same.data.captured, same.stamp.toISOString());
  assert.equal(await save(review("Day", today)), true);
  const { result } = await read({ view: "review", period: "Day", day: today, revision: null });
  assert.deepEqual(result.row.evidence.goals.map(g => g.id), [goal.id]);
  assert.deepEqual(result.live.goals, result.row.evidence.goals);
});

test("a milestone completed before its goal's planned start counts only in its event period", async t => {
  const { db, read } = await setup(t);
  const id = uuid(), step = uuid();
  const change = item => db.query("select save_goal($1,$2)", [JSON.stringify({ id, ...item }), uuid()]);
  await change({ action: "define", version: 0, name: "Early start", description: null, why: null,
    category: "Personal", start: shift(today, 1), due: null, position: 0, kind: "milestone",
    baseline: null, target: null, unit: null });
  await change({ action: "milestone", version: 1, step, name: "Draft", position: 0, due: null, edit: false });
  const goals = async day => (await read({ view: "review", period: "Day", day, revision: null })).result.live.goals;
  assert.deepEqual(await goals(today), []);
  await change({ action: "complete", version: 2, step, done: true });
  const expected = [{ id, name: "Early start", unit: null, next: null, points: [],
    milestones: [{ day: today, name: "Draft" }] }];
  assert.deepEqual(await goals(today), expected);
  await change({ action: "shelve", version: 3, step, archived: true });
  assert.deepEqual(await goals(today), expected);
  assert.deepEqual(await goals(shift(today, -1)), []);
});

test("review evidence math, archived completions, frozen snapshots, revisions and refresh capture", async t => {
  const { db, owner, save, read, rawRead, asSuper } = await setup(t);
  const weekStart = monday(shift(today, -30));
  const weekEnd = shift(weekStart, 6);
  const day = i => shift(weekStart, i);
  assert.ok(weekEnd < today);
  const task1 = uuid(), task2 = uuid();
  const hA = uuid(), hB = uuid(), hC = uuid(), hD = uuid(), hE = uuid();
  const g1 = uuid(), g2 = uuid(), g3 = uuid(), e1 = uuid(), e2 = uuid(), e3 = uuid(), e4 = uuid(), e5 = uuid();
  const m1 = uuid(), m2 = uuid(), m3 = uuid(), m4 = uuid(), m5 = uuid();
  const sM1 = uuid(), sM2 = uuid(), sM3 = uuid(), sM4 = uuid(), sM5 = uuid();
  await asSuper(async () => {
    for (const id of [task1, task2]) {
      await db.query(`insert into public.tasks(id,owner_id,title,planned,time,cutoff,deadline,done,completed_at,version)
        values($1,$2,$3,null,null,null,null,true,$4,1)`, [id, owner, `Task ${id.slice(0, 4)}`, at(day(0), "12:00:00")]);
    }
    const activities = [
      [task1, "completed", at(day(0))], [task1, "completed", at(day(2), "12:00:00")],
      [task1, "reopened", at(day(3))], [task1, "rescheduled", at(day(4))],
      [task2, "completed", at(weekEnd, "23:59:59.999")],
      [task1, "completed", at(shift(weekStart, -1), "23:59:59.999")],
      [task2, "completed", at(shift(weekEnd, 1))],
      [task2, "reopened", at(shift(weekStart, -1))],
    ];
    for (const [taskId, kind, occurred] of activities)
      await db.query("insert into public.task_activity(owner_id,task_id,kind,occurred_at) values($1,$2,$3,$4)",
        [owner, taskId, kind, occurred]);

    const addHabit = async (id, name, kind, start, position, retired, rules) => {
      await db.query(`insert into public.habits
        (owner_id,id,name,description,kind,start,retired,routine,position,version)
        values($1,$2,$3,null,$4,$5,$6,'Morning',$7,1)`, [owner, id, name, kind, start, retired, position]);
      for (const r of rules) await db.query(`insert into public.habit_rules
        (owner_id,id,effective,days,target,unit) values($1,$2,$3,$4,$5,$6)`,
        [owner, id, r.effective, r.days, r.target, r.unit]);
    };
    const dailyRule = { days: [1, 2, 3, 4, 5, 6, 7], target: null, unit: null };
    await addHabit(hA, "Stretch", "boolean", shift(weekStart, -10), 0, null,
      [{ ...dailyRule, effective: shift(weekStart, -10) }]);
    await addHabit(hB, "Walk", "numeric", shift(weekStart, -10), 1, null,
      [{ effective: shift(weekStart, -10), days: dailyRule.days, target: 10, unit: "km" },
        { effective: day(4), days: dailyRule.days, target: 20, unit: "km" }]);
    await addHabit(hC, "Retired", "boolean", shift(weekStart, -10), 2, weekStart,
      [{ ...dailyRule, effective: shift(weekStart, -10) }]);
    await addHabit(hD, "Later", "boolean", shift(weekEnd, 1), 3, null,
      [{ ...dailyRule, effective: shift(weekEnd, 1) }]);
    await addHabit(hE, "New", "boolean", day(3), 4, null,
      [{ ...dailyRule, effective: day(3) }]);
    const addLog = async (id, d, result, value = null) =>
      db.query(`insert into public.habit_logs(owner_id,id,day,result,value,version,updated_at)
        values($1,$2,$3,$4,$5,1,now())`, [owner, id, d, result, value]);
    for (const [id, d, result, value] of [
      [hA, day(0), "done", null], [hA, day(1), "failed", null], [hA, day(2), "excused", null],
      [hA, day(6), "done", null],
      [hB, day(0), "amount", 0], [hB, day(2), "amount", 10], [hB, day(4), "amount", 15], [hB, day(6), "amount", 25],
      [hE, day(3), "done", null], [hE, day(5), "done", null], [hE, day(6), "failed", null],
    ]) await addLog(id, d, result, value);
    // A log before a habit's start and a log after retirement are not valid occurrences,
    // and a habit without rules before the period is not expected from valid writers.

    const addGoal = async (id, name, unit, start, position, version) => {
      await db.query(`insert into public.goals
        (owner_id,id,name,description,why,category,start,due,position,kind,baseline,target,unit,archived,version)
        values($1,$2,$3,null,null,'Personal',$4,null,$5,'numeric',0,100,$6,false,$7)`,
        [owner, id, name, start, position, unit, version]);
    };
    await addGoal(g1, "Read", "books", shift(weekStart, -30), 0, 10);
    await addGoal(g2, "Run", "km", shift(weekStart, -30), 1, 10);
    await addGoal(g3, "Future", "km", shift(weekEnd, 1), 2, 1);
    const addObs = async (goal, entryId, seq, d, value) =>
      db.query(`insert into public.goal_observations(owner_id,goal_id,entry,seq,day,value,note,at)
        values($1,$2,$3,$4,$5,$6,null,now())`, [owner, goal, entryId, seq, d, value]);
    for (const row of [
      [g1, e1, 2, day(1), 3], [g1, e1, 3, day(2), 4], [g1, e2, 4, day(3), 6],
      [g1, e3, 5, shift(weekStart, -1), 9], [g1, e4, 6, day(4), 8], [g1, e5, 7, shift(weekEnd, 1), 7],
    ]) await addObs(...row);
    const addMilestone = async (goal, step, name, position, archived, events) =>
      db.query(`insert into public.goal_milestones(owner_id,goal_id,step,name,due,position,archived,events)
        values($1,$2,$3,$4,null,$5,$6,$7::jsonb)`,
        [owner, goal, step, name, position, archived, JSON.stringify(events)]);
    await addMilestone(g2, sM1, "Start", 0, false, [{ done: true, at: at(day(0), "10:00:00") }]);
    await addMilestone(g2, sM2, "Halfway", 1, false,
      [{ done: true, at: at(day(2), "09:00:00") }, { done: false, at: at(day(3), "09:00:00") }]);
    await addMilestone(g2, sM3, "Shelved", 2, false, [{ done: true, at: at(day(4), "09:00:00") }]);
    await addMilestone(g2, sM4, "Outside", 3, false, [{ done: true, at: at(shift(weekStart, -2), "09:00:00") }]);
    await addMilestone(g2, sM5, "Empty", 4, false, []);
    void [m1, m2, m3, m4, m5];
  })();

  const item = review("Week", weekStart, { body: ["Weekly reflection first"] });
  assert.equal(await save(item), true);
  const query = { view: "review", period: "Week", day: weekStart, revision: null };
  const raw = await rawRead(query);
  assert.equal(raw.view, "review");
  assert.ok(Array.isArray(raw.live.habits[0].rules));
  assert.ok(Array.isArray(raw.row.evidence.logs));
  const first = (await read(query)).result;
  assert.equal(first.latest, 1);
  assert.equal(first.row.version, 1);
  assert.equal(first.row.day, weekStart);
  assert.equal(first.row.kind, "Week");
  const saved = first.row.evidence;
  const live = first.live;
  const expectedTasks = { distinct: 2, completions: 3, reopened: 1, rescheduled: 1 };
  const expectedHabits = [
    { id: hA, name: "Stretch", done: 2, eligible: 6, missing: 3, failed: 1, partial: 0 },
    { id: hB, name: "Walk", done: 2, eligible: 7, missing: 3, failed: 1, partial: 1 },
    { id: hE, name: "New", done: 2, eligible: 4, missing: 1, failed: 1, partial: 0 },
  ];
  const expectedGoals = [
    { id: g1, name: "Read", unit: "books", next: null,
      points: [{ day: day(2), value: 4 }, { day: day(3), value: 6 }, { day: day(4), value: 8 }], milestones: [] },
    { id: g2, name: "Run", unit: "km", next: "Halfway", points: [],
      milestones: [{ day: day(0), name: "Start" }, { day: day(2), name: "Halfway" },
        { day: day(4), name: "Shelved" }] },
  ];
  for (const snapshot of [saved, live]) {
    assert.equal(snapshot.start, weekStart);
    assert.equal(snapshot.end, weekEnd);
    assert.deepEqual(snapshot.tasks, expectedTasks);
    assert.deepEqual(snapshot.habits, expectedHabits);
    assert.deepEqual(snapshot.goals, expectedGoals);
    assert.equal(snapshot.today, ist(new Date(snapshot.captured)));
  }
  assert.equal(saved.captured, first.row.evidence.captured);

  // Archive a completed step and a reopened step. Only the next action should change.
  for (const [version, step] of [[10, sM3], [11, sM2]]) {
    await db.query("select save_goal($1,$2)", [JSON.stringify({
      action: "shelve", id: g2, version, step, archived: true,
    }), uuid()]);
  }
  const afterArchive = [expectedGoals[0], { ...expectedGoals[1], next: "Empty" }];
  await asSuper(async () => {
    await db.query(`insert into public.habit_logs(owner_id,id,day,result,value,version,updated_at)
      values($1,$2,$3,'done',null,1,now())`, [owner, hA, day(3)]);
  })();
  const afterLive = (await read(query)).result;
  assert.deepEqual(afterLive.row.evidence, saved);
  assert.deepEqual(afterLive.live.goals, afterArchive);
  assert.equal(afterLive.live.habits[0].done, 3);
  assert.equal(afterLive.live.habits[0].missing, 2);
  assert.equal(afterLive.row.evidence.habits[0].done, 2);
  assert.equal(afterLive.row.evidence.captured, saved.captured);

  // An edit without capture freezes the original evidence and appends revision 1.
  const edit1 = review("Week", weekStart, { id: item.id, version: 1, body: ["Weekly reflection edited"] });
  assert.equal(await save(edit1), true);
  const revision1 = (await read({ ...query, revision: 1 })).result;
  assert.equal(revision1.latest, 2);
  assert.equal(revision1.row.version, 1);
  assert.deepEqual(revision1.row.body, item.body);
  assert.deepEqual(revision1.row.evidence, saved);
  const current2 = (await read(query)).result;
  assert.equal(current2.row.version, 2);
  assert.deepEqual(current2.row.body, edit1.body);
  assert.deepEqual(current2.row.evidence, saved);
  assert.equal((await read({ ...query, revision: 2 })).result.row.version, 2);
  await assert.rejects(read({ ...query, revision: 0 }), /Invalid revision/);
  await assert.rejects(read({ ...query, revision: 3 }), /Invalid revision/);

  // capture=true refreshes evidence and stores the prior state as revision 2.
  const edit2 = review("Week", weekStart, { id: item.id, version: 2, body: ["Weekly refreshed"], capture: true });
  const request = uuid();
  assert.equal(await save(edit2, request), true);
  assert.equal(await save(edit2, request), true);
  const current3 = (await read(query)).result;
  assert.deepEqual(current3.row.evidence.goals, afterArchive);
  assert.equal(current3.latest, 3);
  assert.equal(current3.row.version, 3);
  assert.deepEqual(current3.row.body, ["Weekly refreshed"]);
  assert.equal(current3.row.evidence.habits[0].done, 3);
  assert.equal(current3.row.evidence.habits[0].missing, 2);
  assert.ok(Date.parse(current3.row.evidence.captured) >= Date.parse(saved.captured));
  const revision2 = (await read({ ...query, revision: 2 })).result;
  assert.equal(revision2.row.version, 2);
  assert.deepEqual(revision2.row.evidence, saved);
  assert.deepEqual(revision2.row.body, edit1.body);
  const revision1Again = (await read({ ...query, revision: 1 })).result;
  assert.deepEqual(revision1Again.row.evidence, saved);
  assert.deepEqual(revision1Again.row.body, item.body);

  // A second review for the same period is rejected.
  await assert.rejects(save(review("Week", weekStart)), /Stale journal/);
  // A missing review returns a null row and live evidence.
  const otherWeek = shift(weekStart, -7);
  const missing = (await read({ view: "review", period: "Week", day: otherWeek, revision: null })).result;
  assert.equal(missing.row, null);
  assert.equal(missing.latest, null);
  assert.ok(missing.live);
  assert.equal(missing.live.start, otherWeek);
  await assert.rejects(read({ view: "review", period: "Week", day: otherWeek, revision: 1 }), /Invalid revision/);
  // Monday week alignment and morning/day boundaries are enforced.
  await assert.rejects(save(review("Week", shift(weekStart, 1))), /Invalid review/);
  await assert.rejects(rawRead({ view: "review", period: "Day", day: shift(today, 1), revision: null }), /Future period/);
  await assert.rejects(rawRead({ view: "review", period: "Morning", day: shift(today, 1), revision: null }), /Future period/);
});

test("current-day exclusions, morning/day reviews, input validation and direct SQL guards", async t => {
  const { db, owner, save, read, rawRead, asSuper } = await setup(t);
  const ids = [uuid(), uuid(), uuid(), uuid(), uuid(), uuid()];
  await asSuper(async () => {
    const rules = [{ effective: shift(today, -5), days: [1, 2, 3, 4, 5, 6, 7], target: null, unit: null }];
    const add = async (index, name, kind, start, rule) => {
      await db.query(`insert into public.habits(owner_id,id,name,description,kind,start,retired,routine,position,version)
        values($1,$2,$3,null,$4,$5,null,'Morning',$6,1)`, [owner, ids[index], name, kind, start, index]);
      await db.query(`insert into public.habit_rules(owner_id,id,effective,days,target,unit)
        values($1,$2,$3,$4,$5,$6)`, [owner, ids[index], rule.effective, rule.days, rule.target, rule.unit]);
    };
    const bool = { effective: today, days: [1, 2, 3, 4, 5, 6, 7], target: null, unit: null };
    await add(0, "Open", "boolean", shift(today, -5), rules[0]);
    await add(1, "Partial", "numeric", today, { effective: today, days: [1, 2, 3, 4, 5, 6, 7], target: 10, unit: "km" });
    await add(2, "Done", "boolean", today, bool);
    await add(3, "Failed", "boolean", today, bool);
    await add(4, "Yesterday", "boolean", shift(today, -1), { ...bool, effective: shift(today, -1) });
    await add(5, "Excused", "boolean", today, bool);
    const log = (index, result, value = null, day = today) => db.query(`insert into public.habit_logs
      (owner_id,id,day,result,value,version,updated_at) values($1,$2,$3,$4,$5,1,now())`,
      [owner, ids[index], day, result, value]);
    await log(1, "amount", 5);
    await log(2, "done");
    await log(3, "failed");
    await log(4, "done", null, shift(today, -1));
    await log(5, "excused");
  })();

  const day = review("Day", today, { body: ["Good", "Bad", "Learned", "Tomorrow"] });
  assert.equal(await save(day), true);
  const q = { view: "review", period: "Day", day: today, revision: null };
  const result = (await read(q)).result;
  assert.deepEqual(result.row.body, day.body);
  assert.ok(result.row.evidence);
  assert.equal(result.row.evidence.start, today);
  assert.equal(result.row.evidence.end, today);
  const zeros = { done: 0, eligible: 0, missing: 0, failed: 0, partial: 0 };
  assert.deepEqual(result.row.evidence.habits, [
    { id: ids[0], name: "Open", ...zeros },
    { id: ids[1], name: "Partial", ...zeros },
    { id: ids[2], name: "Done", done: 1, eligible: 1, missing: 0, failed: 0, partial: 0 },
    { id: ids[3], name: "Failed", done: 0, eligible: 1, missing: 0, failed: 1, partial: 0 },
    { id: ids[4], name: "Yesterday", ...zeros },
    { id: ids[5], name: "Excused", ...zeros },
  ]);
  assert.deepEqual(result.live.habits, result.row.evidence.habits);

  const morning = review("Morning", today);
  assert.equal(await save(morning), true);
  const mq = { view: "review", period: "Morning", day: today, revision: null };
  const morningResult = (await read(mq)).result;
  assert.equal(morningResult.live, null);
  assert.equal(morningResult.row.evidence, null);
  assert.equal(morningResult.row.body.length, 3);
  assert.equal(await save(review("Morning", today, { id: morning.id, version: 1, body: ["A", "B", "C"] })), true);
  assert.equal((await read(mq)).result.row.version, 2);
  await assert.rejects(save(review("Morning", today)), /Stale journal/);
  await assert.rejects(save(review("Morning", today, { capture: true })), /Invalid capture/);

  // Direct SQL validation guards.
  const valid = entry();
  await assert.rejects(save({ ...valid, id: "not-a-uuid" }), /Invalid journal/);
  await assert.rejects(save({ ...valid, version: 2147483647 }), /Invalid journal/);
  await assert.rejects(save({ ...valid, version: 1.5 }), /Invalid journal/);
  await assert.rejects(save({ ...valid, day: "2026-2-3" }), /Invalid journal/);
  await assert.rejects(save({ ...valid, day: "2026-02-30" }), /Invalid journal/);
  await assert.rejects(save({ ...valid, day: shift(today, 1) }), /Invalid journal/);
  await assert.rejects(save({ ...valid, kind: "Unknown" }), /Invalid journal/);
  await assert.rejects(save({ ...valid, mood: "Sleepy" }), /Invalid journal/);
  await assert.rejects(save({ ...valid, body: [""] }), /./);
  await assert.rejects(save({ ...valid, body: ["a", "b"] }), /Invalid body/);
  await assert.rejects(save({ ...valid, capture: true }), /Invalid capture/);
  const withoutCapture = { ...valid, id: uuid() }; delete withoutCapture.capture;
  await assert.rejects(save(withoutCapture), /Invalid journal/);
  for (const change of [{ title: "Not allowed" }, { mood: "Calm" }, { archived: true }, { timeline: true }])
    await assert.rejects(save(review("Day", today, change)), /Invalid review/);
  await assert.rejects(save(review("Day", today, { body: ["one"] })), /Invalid body/);
  // Monthly and yearly review starts align to their calendar period.
  const monthStart = `${today.slice(0, 7)}-01`;
  const yearStart = `${today.slice(0, 4)}-01-01`;
  await assert.rejects(save(review("Month", shift(monthStart, 1))), /Invalid review/);
  await assert.rejects(save(review("Year", shift(yearStart, 1))), /Invalid review/);
  const month = review("Month", monthStart);
  assert.equal(await save(month), true);
  const monthResult = (await read({ view: "review", period: "Month", day: monthStart, revision: null })).result;
  assert.equal(monthResult.row.evidence.start, monthStart);
  assert.equal(monthResult.row.evidence.end, calendarRange(monthStart, "Month")[1]);

  // Malformed API queries are rejected by schemas before reaching SQL.
  for (const query of [
    { view: "list", from: today, to: shift(today, -1), archived: false, timeline: false, term: "", type: null, before: null },
    { view: "export", from: today, to: today, entries: false, reviews: false, content: false },
    { view: "review", period: "Week", day: shift(monday(monthStart), 1), revision: null },
    { view: "review", period: "Day", day: shift(today, 1), revision: null },
    { view: "entry", id: uuid(), revision: 0 },
    { view: "entry", id: "bad", revision: null },
  ]) assert.equal(journalRequest.safeParse({ query }).success, false);
});

test("journal API authorizes, maps failures and verifies private projections", async () => {
  const email = "owner@example.invalid";
  const user = { email, email_confirmed_at: "yes", app_metadata: { provider: "google" } };
  const list = { view: "list", from: today, to: today, archived: false, timeline: false, term: "", type: null, before: null };
  const empty = { view: "list", rows: [] };
  const request = (body = { query: list }) => new Request("https://local.invalid/api/journal", {
    method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const database = ({ owner = true, identity = user, authError = null, stored = empty, save = true,
    saveError = null, readError = null, saveStatus, readStatus } = {}) => {
    const calls = [];
    return {
      calls,
      auth: { getUser: async () => ({ data: { user: identity }, error: authError }) },
      rpc: async (name, args) => {
        calls.push([name, args]);
        if (name === "life_owner") return { data: owner };
        if (name === "save_journal") return saveError ? { error: saveError, status: saveStatus } : { data: save };
        if (name === "read_journal") return readError ? { error: readError, status: readStatus } : { data: stored };
        throw new Error(`Unexpected RPC ${name}`);
      },
    };
  };
  const expect = async (db, body, code, payload) => {
    const r = await journalResponse(request(body), db, email);
    assert.equal(r.status, code);
    assert.match(r.headers.get("cache-control"), /private.*no-store/);
    assert.equal(r.headers.get("expires"), "0");
    if (code === 200) assert.deepEqual(await r.json(), payload);
    else assert.equal(await r.text(), "");
    return r;
  };
  await expect(database(), { query: list }, 200, empty);
  const noSave = database();
  await expect(noSave, { query: list }, 200, empty);
  assert.deepEqual(noSave.calls.map(c => c[0]), ["life_owner", "read_journal"]);
  assert.deepEqual(noSave.calls[1][1], { q: list });

  await expect(database({ identity: null }), { query: list }, 401);
  await expect(database({ identity: { ...user, email: "other@example.invalid" } }), { query: list }, 403);
  await expect(database({ identity: { ...user, email_confirmed_at: null } }), { query: list }, 403);
  await expect(database({ identity: { ...user, app_metadata: { provider: "email" } } }), { query: list }, 403);
  await expect(database({ owner: false }), { query: list }, 403);
  await expect(database({ owner: "yes" }), { query: list }, 500);
  await expect(database({ authError: { code: "session_expired" } }), { query: list }, 401);
  await expect(database(), "{bad", 400);
  await expect(database(), { query: { ...list, extra: true } }, 400);

  const change = { request: uuid(), item: entry() };
  const saved = database();
  await expect(saved, { query: list, change }, 200, empty);
  assert.deepEqual(saved.calls.map(c => c[0]), ["life_owner", "save_journal", "read_journal"]);
  assert.deepEqual(saved.calls[1][1], { item: change.item, request_id: change.request });
  const rejected = database();
  await expect(rejected, { query: { view: "export", from: today, to: today, entries: true, reviews: true, content: false }, change }, 400);
  assert.deepEqual(rejected.calls.map(c => c[0]), ["life_owner"]);
  await expect(database(), { query: list, change: { ...change, item: entry({ day: shift(today, 1) }) } }, 400);

  for (const [code, status] of [["22023", 400], ["23503", 400], ["23505", 400], ["23514", 400],
    ["40001", 409], ["42501", 403], ["XX000", 500]]) {
    const db = database({ saveError: { code } });
    await expect(db, { query: list, change }, status);
    assert.deepEqual(db.calls.map(c => c[0]), ["life_owner", "save_journal"]);
  }
  await expect(database({ save: false }), { query: list, change }, 500);
  await expect(database({ saveError: { message: "Unavailable" }, saveStatus: 503 }), { query: list, change }, 503);
  for (const [code, status] of [["22023", 400], ["42501", 403], ["XX000", 500]])
    await expect(database({ readError: { code } }), { query: list }, status);
  await expect(database({ readError: { message: "Timeout" }, readStatus: 503 }), { query: list }, 503);

  const now = new Date().toISOString();
  const indexRow = (id, day) => ({ id, day, kind: "Journal", title: null, mood: null, archived: false,
    timeline: false, created: now, edited: now, version: 1 });
  for (const stored of [
    null, {}, { view: "entry", row: null, latest: null }, { view: "list", rows: [{}] },
    { view: "list", rows: [
      indexRow("00000000-0000-4000-8000-000000000000", today),
      indexRow("ffffffff-ffff-4fff-8fff-ffffffffffff", today)] },
    { view: "list", rows: [indexRow(uuid(), shift(today, -1))] },
  ]) await expect(database({ stored }), { query: list }, 500);

  const row = { id: uuid(), day: today, kind: "Journal", title: null, mood: null, body: ["x"],
    archived: false, timeline: false, created: new Date().toISOString(), edited: new Date().toISOString(),
    version: 1, evidence: null };
  const entryQuery = { view: "entry", id: row.id, revision: null };
  await expect(database({ stored: { view: "entry", row, latest: 1 } }), { query: entryQuery }, 200,
    { view: "entry", row, latest: 1 });
});
