import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { daily, consistency, habitItem, habitSnapshot, period, scheduled, status, streaks } from "../lib/habits.ts";
import { ist, shift } from "../lib/tasks.ts";
import { habitResponse } from "../lib/habit-api.ts";

const id = crypto.randomUUID();
const start = "2026-12-28";
const rule = { days: daily, target: null, unit: null };
const definition = { id, action: "define", name: "Read", description: null, kind: "boolean",
  version: 0, routine: "Morning", position: 1, start, rule };
const h = { ...definition, rules: [{ ...rule, effective: start }], version: 1, retired: null };
const log = (day, result = "done", value = null, version = 0) => ({ action: "log", id, day, result, value, version });

test("IST midnight, Monday week across years and leap February", () => {
  assert.equal(ist(new Date("2026-12-31T18:29:59Z")), "2026-12-31");
  const day = ist(new Date("2026-12-31T18:30Z"));
  assert.equal(day, "2027-01-01");
  assert.deepEqual(period(day, true), Array.from({ length: 7 }, (_, i) => shift(start, i)));
  assert.equal(period("2028-02-01").length, 29);
  assert.equal(period("2026-12-31").at(-1), "2026-12-31");
});
test("daily then selected weekdays, future start and retirement are date-specific", () => {
  const changed = { ...h, rules: [...h.rules, { ...rule, days: [3], effective: shift(start, 1) }], retired: "2027-01-05" };
  assert.deepEqual([-1,0,1,2,3,9].map(i => scheduled(changed, shift(start,i))), [false,true,false,true,false,false]);
  assert.equal(status(changed, start), "unlogged");
  assert.equal(status(changed, shift(start, 1)), "rest");
});
test("numeric and duration targets are historical; exceeding the target keeps the amount", () => {
  for (const kind of ["duration", "numeric"]) {
    const r = { ...rule, target: 10, unit: "min", effective: start };
    const next = shift(start, 1);
    const habit = { ...h, kind, rules: [r, { ...r, effective: next, target: 20 }] };
    assert.equal(status(habit, start, log(start, "amount", 12)), "done");
    assert.equal(status(habit, next, log(next, "amount", 12)), "partial");
    assert.equal(status(habit, next, log(next, "amount", 0)), "failed");
    const above = habitItem.parse(log(next, "amount", 24.5));
    assert.equal(status(habit, next, above), "done");
    assert.equal(above.value, 24.5);
  }
});
test("avoidance never infers success; explicit failure counts today without breaking the streak", () => {
  const habit = { ...h, kind: "avoidance" };
  const today = shift(start,1);
  assert.equal(status(habit, today), "unlogged");
  assert.equal(status(habit, today, log(today, "failed")), "failed");
  assert.deepEqual(streaks(habit,[log(start),log(today,"failed")],today), { current: 1, longest: 1 });
  assert.equal(consistency([today], today, () => "failed").eligible, 1);
});
test("strict runs ignore rest and excuses; elapsed missing and partial days break runs", () => {
  const dates = Array.from({length: 10}, (_, i) => shift(start,i));
  const habit = { ...h, kind: "numeric", rules: [{ effective: start, days: [1,2,3,4,5,6], target: 2, unit: "km" }] };
  const logs = [0,1,3,5,7,8,9].map(i => log(dates[i], "amount", i===8 ? 1 : 2));
  logs.push(log(dates[2],"excused"));
  assert.deepEqual(streaks(habit, logs, dates[8]), { current: 2, longest: 3 });
  assert.deepEqual(streaks(habit, logs, dates[9]), { current: 1, longest: 3 });
  const state = d => status(habit, d, logs.find(l => l.day === d));
  assert.deepEqual(consistency(dates,dates[8],state), { done: 5, eligible: 6, percent: 83 });
  assert.deepEqual(consistency(dates,dates[9],state), { done: 6, eligible: 8, percent: 75 });
  assert.deepEqual(consistency([dates[2],dates[6]],dates[9],state), { done: 0, eligible: 0, percent: null });
  assert.equal(consistency([start],start,() => "unlogged").eligible, 0);
});
test("reject malformed dates, rules, quantities, units and ambiguous logs", () => {
  for (const change of [{days:[]},{days:[0]},{days:[1,1]},{target:1},{unit:"ml"}])
    assert.equal(habitItem.safeParse({...definition,rule:{...rule,...change}}).success,false);
  for (const item of [log("2026-02-29"),log(start,"amount",-1),log(start,"amount",0.0001),
    log(start,"amount"),log(start,"done",1),{...definition,kind:"numeric"},
    {...definition,kind:"duration",rule:{...rule,unit:"sec",target:10}}])
    assert.equal(habitItem.safeParse(item).success,false);
});

test("habit API authorizes, verifies private responses and fails closed on malformed snapshots", async () => {
  const email = "owner@example.invalid", user = { email, email_confirmed_at: start, app_metadata: { provider: "google" } };
  const query = { day: start, detail: null };
  const snapshot = { ...query, today:start, habits:[], logs:[], corrections:[], streaks:null };
  const post = (db, body=query) => habitResponse(new Request("https://example.invalid/api/habits",
    {method:"POST",body:JSON.stringify(body)}),db,email);
  const db = (owner=true, data=snapshot, error=null) => ({
    auth:{getUser:async()=>({data:{user},error})}, rpc:async name=>({data:name==="life_owner"?owner:data}),
  });
  for (const [r,code] of [[await post(db()),200],[await post(db(false)),403],
    [await post(db(true,null,{code:"session_expired"})),401],[await post(db(true,{})),500],
    [await post(db(),{...query,change:{}}),400]]) {
    assert.equal(r.status,code);
    assert.match(r.headers.get("cache-control"),/private.*no-store/);
    if (code!==200) assert.equal(await r.text(),"");
  }
});

async function database(t, populated) {
  const db = new PGlite();
  t.after(() => db.close());
  const owner=crypto.randomUUID();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key); insert into auth.users values ('${owner}');
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    grant usage on schema auth to authenticated; set test.uid='${owner}'`);
  const apply = file => db.exec(readFileSync(`supabase/migrations/${file}.sql`,"utf8"));
  await apply("202612220001_tasks");
  await apply("202612270001_daily_planning");
  if (populated) {
    await db.exec(`insert into life_private.owner(uid) values ('${owner}')`);
    const task={id,title:"Keep",version:0,done:false,planned:null,time:null,cutoff:null,deadline:null};
    await db.query("select save_task($1,$2)",[JSON.stringify(task),id]);
    await db.query("select save_focus($1,$2)",[JSON.stringify({task_id:id,selected:true,day:ist(),version:0}),crypto.randomUUID()]);
    await db.query("select save_task($1,$2)",[JSON.stringify({...task,version:1,done:true}),crypto.randomUUID()]);
  }
  await apply("202612270002_habits");
  if (!populated) await db.exec(`insert into life_private.owner(uid) values ('${owner}')`);
  await db.exec("set role authenticated");
  const save = (item, request=crypto.randomUUID()) => db.query("select save_habit($1,$2)",[JSON.stringify(item),request]);
  const read = async (day=ist(),detail=id) => habitSnapshot.parse(
    (await db.query("select habit_day($1,$2) as data",[day,detail])).rows[0].data);
  return {db,save,read,owner};
}

test("populated upgrade preserves planner data and revision; receipt, version and correction rollback", async t => {
  const {db,save,read}=await database(t,true);
  const today=ist(), tomorrow=shift(today,1);
  const create={...definition,start:today};
  await assert.rejects(save(create,id), /Request mismatch/);
  await assert.rejects(save({...create,start:shift(today,-1)}),/Invalid definition/);
  await save(create);
  await assert.rejects(save(log(tomorrow)),/Invalid occurrence/);
  await assert.rejects(save(log(today,"amount",4)),/Invalid occurrence/);
  const key=crypto.randomUUID();
  await save(log(today),key);
  await save(log(today),key);
  await assert.rejects(save(log(today,"failed"),key),/Request mismatch/);
  const undo=log(today,"unlogged",null,1);
  await db.exec(`reset role; alter table habit_corrections add constraint injected check(false); set role authenticated`);
  const retry=crypto.randomUUID();
  await assert.rejects(save(undo,retry),/injected/);
  assert.equal((await read()).logs[0].version,1);
  await db.exec(`reset role; alter table habit_corrections drop constraint injected; set role authenticated`);
  await save(undo,retry);
  const result=await read();
  assert.equal(result.logs[0].result,"unlogged");
  assert.deepEqual(result.corrections.map(c=>c.result),["done"]);
  const pair=await Promise.allSettled(["failed","done"].map(r=>save(log(today,r,null,2))));
  assert.equal(pair.filter(p=>p.status==="fulfilled").length,1);
  assert.match(pair.find(p=>p.status==="rejected").reason.message,/Stale log/);
  await save({...create,version:1,rule:{...rule,days:[1]}});
  await assert.rejects(save({...create,version:1}),/Stale habit/);
  await save({...create,version:2,rule:{...rule,days:[2]}});
  await save({id,action:"retire",version:3});
  const retired=await read();
  assert.equal(retired.habits[0].retired,tomorrow);
  assert.deepEqual(retired.habits[0].rules.map(r=>r.days),[daily,[2]]);
  assert.equal(retired.logs[0].version,3);
  assert.equal((await db.query("select planner_revision() r")).rows[0].r,"3");
  for(const table of ["tasks","daily_focus","task_activity"])
    assert.equal((await db.query(`select * from ${table}`)).rows.length,1);
});
test("fresh migration, owner RLS, invalid schedules, denied direct writes and anonymous access",async t=>{
  const {db,save,read}=await database(t,false);
  const today=ist(), create={...definition,start:today};
  for(const days of [[],[1,1],[8],[null]]) await assert.rejects(save({...create,rule:{...rule,days}}));
  for(const target of [0,-1,0.0001,null])
    await assert.rejects(save({...create,kind:"numeric",rule:{...rule,target,unit:"ml"}}));
  const future=crypto.randomUUID(), rest=crypto.randomUUID();
  await save({...create,id:future,start:shift(today,7)});
  await save({...create,id:rest,rule:{...rule,days:[new Date(today).getUTCDay()+1]}});
  for (const other of [future,rest]) await assert.rejects(save({...log(today),id:other}),/Invalid occurrence/);
  await save({...create,kind:"avoidance"});
  await save(log(today,"failed"));
  await save(log(today,"done",null,1));
  assert.equal((await read()).streaks.current,1);
  for(const table of ["habits","habit_rules","habit_logs","habit_corrections"]) {
    await assert.rejects(db.exec(`delete from ${table}`),/permission denied/);
    await assert.rejects(db.exec(`insert into ${table} default values`),/permission denied/);
    await assert.rejects(db.exec(`update ${table} set id=id`),/permission denied/);
  }
  await db.exec(`set test.uid='${crypto.randomUUID()}'`);
  for(const table of ["habits","habit_rules","habit_logs","habit_corrections"])
    assert.equal((await db.query(`select * from ${table}`)).rows.length,0);
  await assert.rejects(save(create),/Forbidden/);
  await db.exec("set role anon");
  await assert.rejects(read(),/permission denied/);
  await assert.rejects(save(create),/permission denied/);
});
test("one synthetic year: bounded detail, SQL streak parity, past correction and changing units",async t=>{
  const {db,read,save,owner}=await database(t,false);
  const today=ist(), first=shift(today,-364), change=shift(today,-10);
  await db.exec(`reset role;
    insert into habits values('${owner}','${id}','Distance',null,'numeric','${first}',null,'Morning',1,2);
    insert into habit_rules values('${owner}','${id}','${first}',array[1,2,3,4,5,6],2,'km'),
      ('${owner}','${id}','${change}',array[1,2,3,4,5,6,7],3000,'m');
    insert into habit_logs select '${owner}','${id}',d,'amount',
      case when d='${today}' then 1 when d>='${change}' then 4000 else 2 end,1,now()
      from (select date '${first}'+i d from generate_series(0,364) i) days
      where d>='${change}' or extract(isodow from d)<>7;
    set role authenticated`);
  const before=performance.now();
  const data=await read();
  t.diagnostic(`PGlite detail incl validation ${(performance.now()-before).toFixed(1)} ms, ${JSON.stringify(data).length} bytes, ${data.logs.length} logs`);
  assert.ok(data.logs.length<=37);
  assert.equal((await read(today,null)).logs.length,1);
  const old=await read(first);
  assert.equal(old.habits[0].rules[0].unit,"km");
  const logs=async()=> (await db.query("select id,day::text,result,value::float from habit_logs")).rows;
  assert.deepEqual(data.streaks,streaks(old.habits[0],await logs(),today));
  await save(log(change,"amount",1,1));
  const corrected=await read(change);
  assert.equal(corrected.corrections[0].value,4000);
  assert.equal(corrected.streaks.current,9);
  assert.deepEqual(corrected.streaks,streaks(old.habits[0],await logs(),today));
  await save(log(change,"excused",null,2));
  assert.deepEqual((await read()).streaks,streaks(old.habits[0],await logs(),today));
  await save(log(change,"unlogged",null,3));
  assert.equal((await read()).streaks.current,9);
  await save(log(today,"amount",5000,1));
  assert.equal((await read()).streaks.current,10);
});
