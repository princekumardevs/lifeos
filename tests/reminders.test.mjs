import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import test from "node:test";
import { reminderResponse } from "../lib/reminder-api.ts";
import { defaultReminderSettings as defaults, reminderSnapshot, validPushDevice, validPushEndpoint } from "../lib/reminders.ts";
import { parseWorkerState, runReminderWorker } from "../supabase/functions/_shared/reminder-engine.ts";
import { device, id, seed } from "./reminder-fixture.mjs";

async function setup(t) {
  const db = new PGlite();
  t.after(() => db.close());
  return { db, ...await seed(db) };
}

test("push registration validates canonical providers, uncompressed points and secret length", async () => {
  const item = await device();
  assert.deepEqual(await validPushDevice(item), item);
  assert.ok(validPushEndpoint("https://wns2-par02p.notify.windows.com/w/?token=abc"));
  for (const host of ["localhost", "127.0.0.1", "[::1]", "169.254.169.254", "10.0.0.1",
    "fcm.googleapis.com.evil.invalid", "user@fcm.googleapis.com", "fcm.googleapis.com:443",
    "wns-evil.notify.windows.com", "example.org"]) assert.equal(validPushEndpoint(`https://${host}/push`), null);
  for (const endpoint of [item.endpoint.replace("https:", "http:"), item.endpoint + "#x", item.endpoint + "\\x",
    item.endpoint + " ".repeat(8), item.endpoint + "a".repeat(2048), "https://fcm.googleapis.com/"])
    assert.equal(validPushEndpoint(endpoint), null);
  for (const invalid of [{ auth: "A".repeat(21) }, { p256dh: "B" + "A".repeat(86) }])
    assert.equal(await validPushDevice({ ...item, ...invalid }), null);
});

test("reminder API checks identity before parsing, rejects unsafe writes and strips RPC failures", async () => {
  const email = "owner@example.invalid", calls = [];
  const user = { email, app_metadata: { provider: "google" }, email_confirmed_at: "today" };
  const snapshot = { settings: defaults, history: [], devices: [],
    health: { healthy: false, lastSuccessAt: null, lastAttemptAt: null } };
  const db = { auth: { getUser: async () => ({ data: { user } }) }, rpc: async (name, args) => {
    calls.push({ name, args });
    if (name === "save_reminder_settings") return { error: { code: "40001", message: "private" } };
    return { data: name === "reminder_snapshot" ? snapshot : true };
  } };
  const post = (body, owner = email) => reminderResponse(new Request("https://example.invalid", {
    method: "POST", body: JSON.stringify(body),
  }), db, owner);
  assert.equal((await post({}, "other@example.invalid")).status, 403);
  assert.equal(calls.length, 0);
  const item = await device();
  for (const body of [null, { extra: true }, { extra: "x".repeat(9000) }, { device: { item: { ...item, endpoint: "https://localhost/private" }, request: id() } }])
    assert.equal((await post(body)).status, 400);
  assert.ok(calls.every(call => call.name === "life_owner"));
  const response = await post({ device: { item, request: id() } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /private.*no-store/);
  assert.equal(calls.at(-2).args.device_hash.length, 43);
  assert.ok(!(await response.text()).includes(item.endpoint));
  const stale = await post({ settings: { item: defaults, request: id() } });
  assert.equal(stale.status, 409);
  assert.ok(!(await stale.text()).includes("private"));
  snapshot.endpoint = item.endpoint;
  assert.equal((await post({})).status, 500);
  db.auth.getUser = async () => ({ data: { user: null } });
  assert.equal((await post({})).status, 401);
});

test("migration preserves existing tasks, restricts roles, checks owner and settings versions", async t => {
  const { db, sql, other, auth, worker } = await setup(t);
  for (const name of ["push_subscriptions", "reminder_preferences", "reminder_occurrences",
    "reminder_deliveries", "reminder_scheduler"]) {
    assert.equal(await sql(`select relrowsecurity v from pg_class where relname='${name}'`), true);
    for (const role of ["anon", "authenticated", "service_role"])
      assert.equal(await sql(`select has_table_privilege('${role}','${name}','SELECT,INSERT,UPDATE,DELETE') v`), false);
  }
  await assert.rejects(auth("reminder_claim(1)"), /permission denied/);
  await assert.rejects(worker("reminder_snapshot()"), /permission denied/);
  const save = (settings, request = id()) => auth("save_reminder_settings($1,$2)", [JSON.stringify(settings), request]);
  assert.deepEqual(reminderSnapshot.parse(await auth("reminder_snapshot()")).settings, defaults);
  for (const patch of [{ extra: 1 }, { enabled: undefined }, { version: -1 }, { quietStart: "24:00" },
    { quietEnabled: true, quietEnd: defaults.quietStart }, { taskDeadline: { enabled: true, leadMinutes: 10081 } }])
    await assert.rejects(save({ ...defaults, ...patch }), /Invalid reminder settings/);
  const key = id(), enabled = { ...defaults, enabled: true };
  assert.equal(await save(enabled, key), true);
  assert.equal(await save(enabled, key), true);
  await assert.rejects(save(defaults, key), /Request mismatch/);
  await assert.rejects(save(defaults), /Stale/);
  const state = parseWorkerState(await worker("reminder_worker_state()"));
  assert.equal(Object.keys(state.settings.activeSince).length, 6);
  assert.equal(JSON.stringify(state).includes("Private task"), false);
  await save({ ...defaults, version: 1 });
  assert.equal((await worker("reminder_worker_state()")).settings.enabledAt, null);
  await db.exec(`set test.uid='${other}'`);
  await assert.rejects(auth("reminder_snapshot()"), /Forbidden/);
  await assert.rejects(save(defaults), /Forbidden/);
});

test("registrations deduplicate, replace, isolate removal and sanitize receipts and history", async t => {
  const { sql, register, auth, queue, worker } = await setup(t);
  const one = await device(), two = await device(), key = id();
  await assert.rejects(register({ ...one, endpoint: "https://127.0.0.1/internal" }), /Invalid push device/);
  await register(one, key);
  await register(one, key);
  await assert.rejects(register({ ...one, auth: two.auth }, key), /Request mismatch/);
  await register(two);
  const testKey = id();
  await queue(one.id, testKey);
  await queue(one.id, testKey);
  await queue(two.id);
  await auth("remove_push_device($1,$2)", [one.id, id()]);
  assert.equal(await sql("select endpoint is null and p256dh is null and auth is null v from push_subscriptions where id=$1", [one.id]), true);
  await assert.rejects(queue(one.id), /Invalid push device/);
  const claims = await worker("reminder_claim(5)");
  assert.deepEqual(claims.map(row => row.deviceId), [two.id]);
  await register({ ...two, id: id() });
  const snapshot = reminderSnapshot.parse(await auth("reminder_snapshot()"));
  assert.equal(snapshot.devices.filter(d => d.state === "active").length, 1);
  assert.equal(snapshot.history.length, 2);
  assert.ok(snapshot.history.some(row => row.reason === "device_removed"));
  const safe = JSON.stringify([snapshot, await sql("select jsonb_agg(payload) v from life_private.receipts"),
    await worker("reminder_worker_state()")]);
  for (const item of [one, two]) for (const secret of [item.endpoint, item.auth, item.p256dh]) assert.ok(!safe.includes(secret));
});

test("SQL projects the effective habit rule and saved IST periods, omitting content and measured values", async t => {
  const { db, owner, auth, worker } = await setup(t);
  await auth("save_reminder_settings($1,$2)", [JSON.stringify({ ...defaults, enabled: true }), id()]);
  const { today } = await worker("reminder_worker_state()");
  const habit = id();
  await db.exec(`insert into habits values
    ('${owner}','${habit}','Private habit',null,'numeric',date '${today}'-5,null,'Morning',0,1);
    insert into habit_rules values
    ('${owner}','${habit}',date '${today}'-5,'{1}',100,'private unit'),
    ('${owner}','${habit}',date '${today}','{2,3}',120,'private unit'),
    ('${owner}','${habit}',date '${today}'+1,'{4}',150,'private unit');
    insert into habit_logs values
    ('${owner}','${habit}',date '${today}'-1,'amount',99,1,now()),
    ('${owner}','${habit}',date '${today}','amount',20,1,now());
    insert into journal_entries(owner_id,id,day,kind,body,archived,timeline,version,evidence,created,edited) values
    ('${owner}',gen_random_uuid(),'${today}','Morning','{private,b,c}',false,false,1,null,now(),now()),
    ('${owner}',gen_random_uuid(),'${today}','Day','{private,b,c,d}',false,false,1,'{}',now(),now()),
    ('${owner}',gen_random_uuid(),date_trunc('week',timestamp '${today}'),'Week','{private}',false,false,1,'{}',now(),now());`);
  const raw = await worker("reminder_worker_state()");
  assert.doesNotMatch(JSON.stringify(raw), /private|target|unit|value|body|evidence/i);
  const state = parseWorkerState(raw);
  assert.deepEqual(state.habits[0].days, [2, 3]);
  assert.equal(state.logs.length, 2);
  assert.deepEqual(state.reviews.map(row => row.kind), ["Day", "Morning", "Week"]);
});

test("sync handles activation, source revisions, deduplication, cancellation and reactivation", async t => {
  const { db, task, auth, worker, register, sql } = await setup(t);
  const sync = items => worker("reminder_sync_occurrences($1)", [JSON.stringify(items)]);
  await auth("save_reminder_settings($1,$2)", [JSON.stringify({ ...defaults, enabled: true }), id()]);
  await register(await device());
  const { now, today } = await worker("reminder_worker_state()");
  const instant = seconds => new Date(Date.parse(now) + seconds * 1000).toISOString();
  const item = { category: "task_plan", localDay: today, sourceId: task, sourceVersion: 1,
    dueAt: instant(30), expiresAt: instant(3600) };
  await assert.rejects(sync([{}]), /Invalid reminder occurrences/);
  assert.equal(await sync([{ ...item, dueAt: instant(-60) }, { ...item, sourceVersion: 2 }]), 0);
  assert.equal(await sync([item, item]), 1);
  assert.equal(await sync([item]), 0);
  assert.equal(await sql("select count(*)::int v from reminder_deliveries"), 1);
  await db.exec("update tasks set done=true,completed_at=now(),version=2");
  assert.equal(await worker("reminder_reconcile_occurrences('[]')"), 1);
  assert.equal(await sql("select reason v from reminder_deliveries"), "completed");
  await db.exec("update tasks set done=false,completed_at=null,version=3");
  await sync([{ ...item, sourceVersion: 3 }]);
  assert.equal(await sql("select state v from reminder_deliveries"), "scheduled");
  await auth("save_reminder_settings($1,$2)", [JSON.stringify({ ...defaults, version: 1 }), id()]);
  assert.equal(await sql("select reason v from reminder_deliveries"), "disabled");
});

test("real SQL worker loop guards tokens, replacements, interruption, expiry, health and retention", async t => {
  const { db, sql, auth, worker, register, queue } = await setup(t);
  const target = await device();
  await register(target);
  const claim = async () => (await worker("reminder_claim(1)"))[0];
  const begin = row => worker("reminder_begin_send($1,$2,$3)", [row.deliveryId, row.claimToken, row.deviceUpdatedAt]);
  const finish = row => worker("reminder_finish($1,$2,'failed','subscription_gone',null,null,$3)",
    [row.deliveryId, row.claimToken, row.deviceUpdatedAt]);
  await queue(target.id);
  const row = await claim();
  assert.equal(await claim(), undefined);
  assert.equal(await begin(row), true);
  assert.equal(await begin(row), false);
  assert.equal(await finish({ ...row, claimToken: id() }), false);
  await register({ ...await device(), id: target.id });
  assert.equal(await finish(row), true);
  assert.equal(await finish(row), false);
  await queue(target.id);
  const unsent = await claim();
  await db.exec("update reminder_deliveries set lease_expires_at=now()-interval '1 minute' where state='claimed'");
  const recovered = await claim();
  assert.equal(recovered.deliveryId, unsent.deliveryId);
  assert.notEqual(recovered.claimToken, unsent.claimToken);
  assert.equal(await begin(unsent), false);
  assert.equal(await begin(recovered), true);
  await db.exec("update reminder_deliveries set lease_expires_at=now()-interval '1 minute' where state='claimed'");
  assert.equal(await claim(), undefined);
  assert.equal(await sql("select state v from reminder_deliveries where reason='lease_expired'"), "indeterminate");
  await queue(target.id);
  const rpc = (name, args = {}) => worker(`${name}(${Object.keys(args).map((_, i) => `$${i+1}`).join(",")})`,
    Object.values(args).map(value => Array.isArray(value) ? JSON.stringify(value) : value));
  const run = () => runReminderWorker(rpc, async () => ({ type: "response", status: 201 }));
  assert.equal((await run()).accepted, 1);
  assert.equal((await run()).claimed, 0);
  await queue(target.id);
  await db.exec("update reminder_occurrences set due_at=now()-interval '31 days',expires_at=now()-interval '30 days'");
  assert.equal(await claim(), undefined);
  assert.equal(await sql("select count(*)::int v from reminder_deliveries where state='expired'"), 1);
  await worker("reminder_heartbeat(true)");
  await worker("reminder_heartbeat(false)");
  const snapshot = reminderSnapshot.parse(await auth("reminder_snapshot()"));
  assert.ok(snapshot.health.healthy);
  assert.equal(snapshot.history.length, 0);
  await queue(target.id);
  const gone = await claim();
  await begin(gone);
  await finish(gone);
  assert.equal((await auth("reminder_snapshot()")).devices[0].state, "revoked");
});
