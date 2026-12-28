import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { pushEndpointHash } from "../lib/reminder-api.ts";

export const id = () => crypto.randomUUID();
export async function device() {
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return {
    id: id(), name: "Windows Chrome", endpoint: `https://fcm.googleapis.com/fcm/send/${id()}`,
    p256dh: Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64url"),
    auth: crypto.getRandomValues(Buffer.alloc(16)).toString("base64url"),
  };
}

// Only call on a newly created, disposable database. No connection URL or app env.
export async function seed(db) {
  const owner = id(), other = id(), task = id();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; create table auth.users(id uuid primary key);
    insert into auth.users values ('${owner}'),('${other}');
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    grant usage on schema auth to authenticated,service_role;
    set test.uid='${owner}';`);
  const migrate = file => db.exec(readFileSync(`supabase/migrations/${file}.sql`, "utf8"));
  for (const name of ["202612220001_tasks", "202612270001_daily_planning", "202612270002_habits",
    "202612270003_goals", "202612270004_journal_reviews"]) await migrate(name);
  await db.exec(`insert into life_private.owner(uid) values ('${owner}');
    insert into tasks(owner_id,id,title,planned,done,version)
      values('${owner}','${task}','Private task',(now() at time zone 'Asia/Kolkata')::date,false,1);`);
  const inventory = async () => (await db.query("select to_jsonb(t) from tasks t")).rows;
  const before = await inventory();
  await migrate("202612280001_reminders");
  assert.deepEqual(await inventory(), before);
  const sql = async (query, params = []) => (await db.query(query, params)).rows[0]?.v;
  const rpc = role => async (query, params) => {
    await db.exec(`set role ${role}`);
    try { return await sql(`select ${query} as v`, params); }
    finally { await db.exec("reset role"); }
  };
  const auth = rpc("authenticated"), worker = rpc("service_role");
  const register = async (item, request = id()) => auth("register_push_device($1,$2,$3)",
    [JSON.stringify(item), await pushEndpointHash(item.endpoint), request]);
  const queue = (key, request = id()) => auth("queue_test_reminder($1,$2)", [key, request]);
  return { owner, other, task, sql, auth, worker, register, queue };
}
