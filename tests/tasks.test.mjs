import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { ist, task } from "../lib/tasks.ts";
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
    const put = (id) =>
      db.query("select public.save_task($1,$2)", [JSON.stringify(item), id]);
    const req = crypto.randomUUID();
    await put(req);
    await put(req);
    assert.equal((await db.query("select * from tasks")).rows.length, 1);
    await assert.rejects(put(crypto.randomUUID()), /Stale edit/);
    await db.exec(`set test.uid='${crypto.randomUUID()}'`);
    assert.equal((await db.query("select * from tasks")).rows.length, 0);
    await assert.rejects(put(crypto.randomUUID()), /Forbidden/);
  } finally {
    await db.close();
  }
});
