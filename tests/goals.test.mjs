import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { goalItem, goalSnapshot, calendarRange, overlaps, progress, locked } from "../lib/goals.ts";
import { goalResponse } from "../lib/goal-api.ts";
import { ist, shift } from "../lib/tasks.ts";

const uuid = () => crypto.randomUUID();
const today = ist(), id = uuid(), entry = uuid(), step = uuid();
const create = { action:"define", id, version:0, name:"Synthetic", start:shift(today,-5), due:null,
  why:null, description:null, position:0, category:"Custom", kind:"numeric", baseline:0, target:10, unit:"km" };
const observe = { action:"observe", id, version:1, day:today, entry, value:5, note:"First", correction:false };
const milestone = { action:"milestone", id, step, version:1, name:"First", due:today, position:1, edit:false };
const bySteps = { ...create, kind:"milestone", baseline:null, target:null, unit:null };
const empty = { ...create, milestones:[], observations:[] };

test("numeric bounds, zero baseline, unavailable observations and both directions", () => {
  for (const target of [0, 0.0001, 1e9+1, -1e9-1, Infinity])
    assert.equal(goalItem.safeParse({...create,target}).success,false);
  assert.equal(progress(empty).current,0);
  assert.deepEqual(progress(empty).points,[]);
  for(const [baseline,target,value,ratio] of [[0,10,5,.5],[10,0,4,.6],[0,10,12,1.2],[10,0,12,-.2],[.1,.3,.2,.5]]) {
    const p=progress({...empty,baseline,target,observations:[{...observe,value}]});
    assert.equal(p.current,value);
    assert.equal(p.ratio,ratio);
    assert.equal(p.bar,Math.min(1,Math.max(0,ratio)));
    assert.equal(p.reached,ratio>=1);
  }
});
test("latest date then insertion order; correcting an earlier entry keeps its rank",()=>{
  const observations=[observe,{...observe,entry:uuid(),value:7},{...observe,value:2},
    {...observe,entry:uuid(),day:shift(today,-1),value:20}];
  const p=progress({...empty,observations});
  assert.deepEqual(p.points.map(x=>x.value),[20,2,7]);
  assert.equal(p.current,7);
});
test("no eligible milestones is unavailable; reopening remains substantive",()=>{
  const g={...empty,...bySteps};
  assert.equal(progress(g).ratio,null);
  const m={...milestone,events:[]};
  g.milestones.push(m);
  assert.equal(progress(g).ratio,0);
  m.events.push({done:true});
  assert.equal(progress(g).reached,true);
  m.events.push({done:false});
  assert.equal(progress(g).next,m);
  m.archived=true;
  assert.equal(progress(g).ratio,null);
  assert.equal(locked(g),true);
});
test("inclusive open and multi-year ranges, Monday, leap month and quarter",()=>{
  assert.deepEqual(calendarRange("2024-02-03","Month"),["2024-02-01","2024-02-29"]);
  assert.deepEqual(calendarRange("2024-12-31","Week"),["2024-12-30","2025-01-05"]);
  assert.deepEqual(calendarRange("2025-05-02","Quarter"),["2025-04-01","2025-06-30"]);
  const g={start:"2024-12-31",due:"2026-01-01"};
  for(const y of [2023,2024,2025,2026,2027])
    assert.equal(overlaps(g,...calendarRange(`${y}-01-01`,"Year")),y>=2024&&y<=2026);
  assert.equal(overlaps({...g,due:null},"2030-01-01","2030-12-31"),true);
});
test("goal API denies unverified requests and rejects malformed private payloads and projections",async()=>{
  const email="owner@example.invalid",user={email,email_confirmed_at:"yes",app_metadata:{provider:"google"}};
  const snapshot={today,goals:[],tasks:[],visions:[]};
  const change={item:create,request:uuid()};
  for(const [code,identity,owner,body,result] of [[401,null,true,{}],[403,user,false,{}],
    [403,{...user,email:"other@example.invalid"},true,{}],[400,user,true,{private:"x"}],
    [400,user,true,{change:{...change,item:{...observe,day:shift(today,1)}}}],
    [500,user,true,{}, {...snapshot,extra:true}],[200,user,true,{change},snapshot]]) {
    const r=await goalResponse(new Request("https://local.invalid/api/goals",{method:"POST",body:JSON.stringify(body)}),
      {auth:{getUser:async()=>({data:{user:identity}})},rpc:async(name,args)=>{
        if(name==="life_owner") return {data:owner};
        if(name==="save_goal") {assert.deepEqual(args,{item:create,request_id:change.request});return {data:true};}
        assert.equal(name,"goal_snapshot");
        return {data:result};
      }},email);
    assert.equal(r.status,code);
    assert.match(r.headers.get("cache-control"),/private.*no-store/);
    if(code!==200) assert.equal(await r.text(),"");
  }
});

const tables=["goals","goal_milestones","goal_observations","goal_links","goal_visions"];
async function setup(t,populated=false) {
  const db=new PGlite(), owner=uuid(), other=uuid();
  t.after(()=>db.close());
  const apply=name=>db.exec(readFileSync(`supabase/migrations/${name}.sql`,"utf8"));
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key); insert into auth.users values ('${owner}'),('${other}');
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    grant usage on schema auth to authenticated; set test.uid='${owner}'`);
  for(const name of ["202612220001_tasks","202612270001_daily_planning","202612270002_habits"]) await apply(name);
  await db.exec(`insert into life_private.owner(uid) values ('${owner}')`);
  const rpc=(name,item,key=uuid())=>db.query(`select save_${name}($1,$2)`,[JSON.stringify(item),key]);
  const previous=["life_private.owner","tasks","task_activity","daily_focus","habits","habit_rules","habit_logs","habit_corrections","life_private.receipts"];
  const inventory=()=>Promise.all(previous.map(async name=>(await db.query(`select to_jsonb(t) from ${name} t order by 1`)).rows));
  if(populated){
    const task={id,title:"Keep",version:0,planned:null,time:null,cutoff:null,deadline:null,done:false};
    await rpc("task",task,id);
    await rpc("focus",{task_id:id,selected:true,version:0,day:today});
    await rpc("task",{...task,version:1,done:true});
    await rpc("habit",{action:"define",id,name:"Keep",description:null,kind:"boolean",start:today,routine:"Morning",
      position:0,version:0,rule:{days:[1,2,3,4,5,6,7],target:null,unit:null}});
    for(const version of [0,1]) await rpc("habit",{action:"log",id,day:today,version,result:version?"failed":"done",value:null});
  }
  const before=await inventory();
  if(populated) assert.ok(before.every(rows=>rows.length));
  await apply("202612270003_goals");
  assert.deepEqual(await inventory(),before);
  await db.exec("set role authenticated");
  const read=async()=>goalSnapshot.parse((await db.query("select goal_snapshot() as s")).rows[0].s);
  return {db,owner,other,read,save:(item,key)=>rpc("goal",item,key),rpc};
}

test("populated Phase 4 upgrade, linked source identity, receipt envelope, duplicate and unlink",async t=>{
  const {db,read,save,rpc}=await setup(t,true);
  await assert.rejects(save(create,id),/Request mismatch/);
  await save(create);
  const link={action:"link",source:"task",id,ref:id,linked:true,version:1};
  await save(link);
  await assert.rejects(save({...link,version:2}),/duplicate/);
  await save({...link,source:"habit",version:2});
  await rpc("habit",{id,version:1,action:"retire"});
  const data=await read();
  assert.deepEqual(data.goals[0].habits,[id]);
  assert.equal(data.tasks[0].done,true);
  assert.equal(progress(data.goals[0]).ratio,0);
  await save({...link,linked:false,version:3});
  assert.deepEqual((await read()).tasks,[]);
  assert.equal((await db.query("select planner_revision() r")).rows[0].r,"3");
});
test("SQL append-only corrections, locked meaning, stale edits, replay, archival and rollback",async t=>{
  const {db,read,save}=await setup(t);
  for(const target of [0,0.0001,1e9+1]) await assert.rejects(save({...create,target}));
  await save(create);
  for(const day of [shift(today,1),shift(today,-6),"2024-02-30"]) await assert.rejects(save({...observe,day}));
  const key=uuid();
  await save(observe,key);
  await save(observe,key);
  await assert.rejects(save({...observe,value:3},key),/Request mismatch/);
  await assert.rejects(save(observe),/Stale/);
  for(const edit of [{target:11},{unit:"m"},{baseline:1},bySteps])
    await assert.rejects(save({...create,...edit,version:2}),/locked/);
  const correction={...observe,version:2,value:11,correction:true};
  await assert.rejects(save({...correction,entry:uuid()}),/Invalid observation/);
  await save(correction);
  await save({...create,version:3,name:"Renamed",due:today});
  await save({action:"archive",id,version:4,archived:true});
  assert.equal((await read()).goals[0].archived,true);
  await assert.rejects(save({...create,version:5}),/Stale/);
  await save({action:"archive",id,version:5,archived:false});
  const g=(await read()).goals[0];
  assert.deepEqual(g.observations.map(r=>r.value),[5,11]);
  assert.equal(progress(g).reached,true);
  await db.exec("reset role; alter table goals add constraint injected check(version<7); set role authenticated");
  const retry=uuid(), next={...correction,version:6,value:4};
  await assert.rejects(save(next,retry),/injected/);
  assert.deepEqual((await read()).goals[0],g);
  await db.exec("reset role; alter table goals drop constraint injected; set role authenticated");
  await save(next,retry);
  assert.equal(progress((await read()).goals[0]).reached,false);
  const plan=await db.exec(`set enable_seqscan=off; explain select * from goal_observations where owner_id=auth.uid() and goal_id='${id}' order by seq`);
  assert.match(JSON.stringify(plan),/goal_observations_pkey/);
});
test("milestone transitions and year statements have independent versions",async t=>{
  const {save,read}=await setup(t);
  await save(bySteps);
  await save(milestone);
  await save({action:"complete",id,step,version:2,done:true});
  assert.ok(progress((await read()).goals[0]).reached);
  await save({action:"complete",id,step,version:3,done:false});
  await save({action:"shelve",id,step,version:4,archived:true});
  assert.equal(progress((await read()).goals[0]).ratio,null);
  await save({action:"shelve",id,step,version:5,archived:false});
  await assert.rejects(save({...create,version:6}),/locked/);
  for(const year of [2024,2025]) await save({action:"vision",year,statement:String(year),version:0});
  await assert.rejects(save({action:"vision",year:2024,statement:null,version:0}),/Stale/);
  const data=await read();
  assert.deepEqual(data.visions.map(v=>v.statement).sort(),["2024","2025"]);
  assert.deepEqual(progress(data.goals[0]).next.events.map(e=>e.done),[true,false]);
});
test("RLS, direct write revocations, anonymous and non-owner denial, cross-owner foreign keys",async t=>{
  const {db,save,read,other}=await setup(t);
  await save(create);
  await db.exec(`reset role;
    insert into tasks(id,owner_id,title,done,version) values('${id}','${other}','Other',false,1);
    insert into habits values('${other}','${id}','Other',null,'boolean','${today}',null,'Morning',0,1);
    set role authenticated`);
  for(const source of ["task","habit"])
    await assert.rejects(save({action:"link",id,source,ref:id,version:1,linked:true}),/foreign key/);
  for(const table of tables) for(const sql of [`delete from ${table}`,`insert into ${table} default values`,`update ${table} set owner_id=owner_id`])
    await assert.rejects(db.exec(sql),/permission denied/);
  await db.exec(`set test.uid='${other}'`);
  assert.deepEqual((await read()).goals,[]);
  await assert.rejects(save(create),/Forbidden/);
  await db.exec("set role anon");
  await assert.rejects(read(),/permission denied/);
  await assert.rejects(save(create),/permission denied/);
});
