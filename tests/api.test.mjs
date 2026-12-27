import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { appOrigin, authorize, errorStatus, sameOrigin } from "../lib/access.ts";
import { readTasks, taskResponse } from "../lib/task-api.ts";
import { activeFor, clearFilters, historySize } from "../lib/tasks.ts";

test("canonical application origin permits root slash, localhost and standard URL normalization", () => {
  for (const [raw, expected] of [
    ["HTTPS://Planner.EXAMPLE:443/", "https://planner.example"], ["http://localhost:3000", "http://localhost:3000"],
    ["http://127.0.0.1:81/", "http://127.0.0.1:81"], ["http://[::1]:3000/", "http://[::1]:3000"],
  ]) {
    const origin = appOrigin(raw);
    assert.equal(origin, expected);
    for (const path of ["/auth", "/api/tasks"]) {
      const request = headers => new Request(expected + path, { method: "POST", headers });
      assert.ok(sameOrigin(request({ origin: expected }), origin));
      assert.ok(!sameOrigin(request({ origin: "https://foreign.invalid", host: expected, "x-forwarded-host": expected }), origin));
      assert.ok(!sameOrigin(request({}), origin));
    }
  }
});
test("invalid origin settings fail closed including normalized-away paths and credentials", () => {
  for (const value of [undefined, "", "null", "https:example.org", "file://localhost", "https://", "https:///host",
    "https://x:99999", "http://host:", "https://a:b@host", "https://@host", "https://host/path",
    "https://host/a/..", "https://host/?", "https://host#x", "https://host?x=1", "https://host/#", "http://h\\x"]) {
    assert.equal(appOrigin(value), "");
    assert.equal(sameOrigin(new Request("https://x", { headers: { origin: "" } }), appOrigin(value)), false);
  }
});

const email = "owner@example.invalid";
const user = { email, email_confirmed_at: "2026-12-01", app_metadata: { provider: "google" } };
const owner = { data: true, error: null, status: 200 };
function account(identity = user, lookup = owner, error = null) {
  return {
    auth: { getUser: async () => ({ data: { user: identity }, error }) },
    rpc: async (name) => {
      assert.equal(name, "life_owner");
      return lookup;
    },
  };
}
const endpoint = "https://planner.example.invalid/api/tasks";
test("session absence and invalid sessions return 401; unauthorized identities return 403", async () => {
  assert.equal(await authorize(account(null), email), 401);
  assert.equal(await authorize(account(null, owner, { name: "AuthSessionMissingError" }), email), 401);
  assert.equal(await authorize(account(null, owner, { code: "session_expired" }), email), 401);
  assert.equal(await authorize(account(null, owner, { code: "user_not_found", status: 404 }), email), 401);
  assert.equal(await authorize(account(null, owner, { code: "user_banned", status: 400 }), email), 403);
  for (const identity of [
    { ...user, email_confirmed_at: null }, { ...user, email: "other@example.invalid" },
    { ...user, app_metadata: { provider: "email" } },
  ]) {
    assert.equal(await authorize(account(identity), email), 403);
  }
  assert.equal(await authorize(account(), email.toUpperCase()), 200);
  assert.equal(await authorize(account(user, { data: false }), email), 403);
});
test("API rejects both reads and writes before task access; errors are private", async () => {
  for (const method of ["GET", "POST"]) {
    for (const [db, expected] of [
      [account(null), 401], [account(user, { data: false }), 403],
      [account(user, { data: null }), 500],
      [account(user, { error: { message: "sensitive provider detail" }, status: 503 }), 503],
    ]) {
      const r = await taskResponse(new Request(endpoint, { method }), db, email);
      assert.equal(r.status, expected);
      assert.match(r.headers.get("cache-control"), /private.*no-store/);
      assert.equal(await r.text(), "");
    }
  }
});
test("authentication errors fail closed and distinguish internal and upstream failures", async () => {
  assert.equal(await authorize(account(null, owner, { status: 503 }), email), 503);
  assert.equal(await authorize(account(null, owner, { name: "AuthRetryableFetchError" }), email), 503);
  assert.equal(await authorize(account(user, { error: {}, status: 0 }), email), 503);
  assert.equal(await authorize(account(user, { error: {}, status: 404 }), email), 500);
  assert.equal(await authorize({ auth: { getUser() { throw new Error("unexpected"); } } }, email), 500);
  assert.equal(errorStatus({ code: "40001" }), 409);
  assert.equal(errorStatus({ code: "42501" }), 403);
});

function row(done, n) {
  return {
    id: crypto.randomUUID(), title: `Task ${n}`, done, version: n + 1,
    planned: null, time: null, cutoff: "2027-01-01", deadline: null,
    updated_at: done ? `2027-01-01T00:00:00.12345${n % 2}+00:00` : "2026-01-01T00:00:00+00:00",
  };
}

// Exercise the installed PostgREST query builder with an entirely in-memory
// fetch implementation, including Content-Range caps smaller than our limit.
function database(rows, cap = 1000, afterActive = () => {}) {
  const calls = [];
  const client = createClient("https://example.invalid", "synthetic", {
    accessToken: async () => "synthetic",
    global: { fetch: async (url, options) => {
      const params = new URL(url).searchParams;
      calls.push(params);
      assert.match(new Headers(options.headers).get("prefer"), /count=exact/);
      const done = params.get("done") === "eq.true";
      assert.equal(params.get("done"), `eq.${done}`);
      assert.equal(params.get("order"), done ? "updated_at.desc,id.desc" : "id.asc");
      let found = rows.filter((t) => t.done === done);
      if (new URL(url).pathname.endsWith("/rpc/search_completed")) {
        const { term } = JSON.parse(options.body);
        found = found.filter(t => t.description?.includes(term) || t.title.includes(term));
      }
      if (done) {
        found.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id));
        if (params.has("or")) {
          const [, time, id] = params.get("or").match(/^\(updated_at\.lt\.([^,]+),and\(updated_at\.eq\.\1,id\.lt\.([^)]+)\)\)$/);
          found = found.filter((t) => t.updated_at < time || (t.updated_at === time && t.id < id));
        }
      } else {
        found.sort((a, b) => a.id.localeCompare(b.id));
        if (params.has("id")) found = found.filter((t) => t.id > params.get("id").slice(3));
      }
      const page = found.slice(0, Math.min(cap, Number(params.get("limit"))))
        .map((t) => Object.fromEntries(params.get("select").split(",").map((key) => [key, t[key]])));
      if (!done) afterActive();
      return Response.json(page, { headers: { "Content-Range": `${page.length ? `0-${page.length - 1}` : "*"}/${found.length}` } });
    } },
  });
  return { ...account(), calls, from: client.from.bind(client),
    rpc(name, args, options) {
      const revision = String(rows.reduce((n, r) => n + r.version, 0));
      if (name === "planner_revision") return { data: revision };
      if (name === "planner_day") return { data: { revision, day: args.target, focus: { ids: [], version: 0 }, finished: [] } };
      if (name === "search_completed") return client.rpc(name, args, options);
      return account().rpc(name);
    },
  };
}

test("REL-001: reopen between active and completed reads returns one row or retryable failure", async () => {
  const task = row(true, 1);
  const db = database([task], 1000, () => {
    task.done = false;
    task.version++;
  });
  try {
    const { active, completed } = await readTasks(db);
    assert.equal([...active, ...completed].filter(t => t.id === task.id).length, 1);
  } catch (error) {
    if (!error.status) throw error;
    assert.equal(error.status, 503);
  }
  assert.equal(task.done, false);
});

test("an old unfinished task survives 1000 newer completed tasks in Today and Inbox", async () => {
  const old = row(false, 0);
  const db = database([old, ...Array.from({ length: 1000 }, (_, i) => row(true, i))]);
  const response = await taskResponse(new Request(endpoint), db, email);
  assert.match(response.headers.get("cache-control"), /private.*no-store/);
  const data = await response.json();
  for (const view of ["Today", "Inbox", "All"])
    assert.deepEqual(activeFor(data.active, view, "2027-01-01").map((t) => t.id), [old.id]);
  assert.equal(data.completed.length, historySize);
  assert.ok(data.next);
  assert.equal(db.calls.length, 2);
});
test("active keyset pagination handles 2001 tasks and lower database caps without duplicates", async () => {
  const tasks = Array.from({ length: 2001 }, (_, i) => row(false, i));
  for (const cap of [1000, 87]) {
    const db = database(tasks, cap);
    const { active } = await readTasks(db);
    assert.deepEqual(active.map((t) => [t.id, t.version]), tasks.map((t) => [t.id, t.version]).sort());
    assert.equal(db.calls.length, Math.ceil(tasks.length / cap) + 1);
  }
});
test("history cursors preserve microseconds and break timestamp ties across capped pages", async () => {
  const tasks = Array.from({ length: 105 }, (_, i) => row(true, i));
  const db = database(tasks, 11);
  let page = await readTasks(db);
  const ids = [];
  while (true) {
    ids.push(...page.completed.map((t) => t.id));
    assert.ok(ids.length <= tasks.length);
    if (!page.next) break;
    const req = new Request(`${endpoint}?${new URLSearchParams(page.next)}`);
    page = await (await taskResponse(req, db, email)).json();
  }
  const expected = tasks.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || b.id.localeCompare(a.id));
  assert.deepEqual(ids, expected.map((t) => t.id));
  assert.equal(db.calls.length, 1 + Math.ceil(tasks.length / 11));
});
test("malformed cursors and truncated pages fail explicitly", async () => {
  const db = database([row(false, 0)], 0);
  const response = await taskResponse(new Request(`${endpoint}?id=bad&updated_at=no`), db, email);
  assert.equal(response.status, 400);
  assert.equal(db.calls.length, 0);
  await assert.rejects(readTasks(db), { status: 500 });
});

test("private query validates parameters and searches completed metadata before pagination", async () => {
  const term = "%_(), or(id.eq.invalid)";
  const older = { ...row(true, 1), updated_at: "2025-12-10T00:00:00+00:00", description: term, priority: "urgent" };
  const db = database([older, ...Array.from({ length: 80 }, (_, i) => row(true, i))]);
  const post = (filters, before) => taskResponse(new Request(endpoint, { method: "POST",
    body: JSON.stringify({ query: { day: "2027-01-01", filters: { ...clearFilters, ...filters } }, before }),
  }), db, email);
  for (const bad of [{ term: "x".repeat(121) }, { status: "unknown" }, { plan: "bad" }, { schedule: "now" }, { other: true }])
    assert.equal((await post(bad)).status, 400);
  assert.equal((await post({}, { updated_at: "bad" })).status, 400);
  assert.equal(db.calls.length, 0);
  const result = await (await post({ term })).json();
  assert.deepEqual(result.completed.map(t => t.id), [older.id]);
  assert.equal(result.completed[0].priority, "urgent");
  assert.equal(result.next, null);
  assert.equal(result.daily.day, "2027-01-01");
  const page = await (await post({ term: "Task" })).json();
  assert.ok(page.next);
  const more = await (await post({ term: "Task" }, page.next)).json();
  assert.equal(new Set([...page.completed, ...more.completed].map(t => t.id)).size, 60);
});
test("save sends the original ID, version and receipt, returning a fresh snapshot or conflict", async () => {
  const { updated_at, ...item } = row(false, 1);
  const stored = { ...item, version: item.version + 1 };
  const db = database([{ ...stored, updated_at }]);
  const request = crypto.randomUUID();
  const post = () => new Request(endpoint, {
    method: "POST", body: JSON.stringify({ request, item }),
  });
  const writes = [];
  db.rpc = async (name, params) => {
    if (name === "life_owner") return owner;
    if (name === "planner_revision") return { data: "1" };
    assert.equal(name, "save_task");
    writes.push(params);
    return { data: true, error: null };
  };
  const response = await taskResponse(post(), db, email);
  assert.deepEqual(writes, [{ item, request_id: request }]);
  assert.deepEqual((await response.json()).active, [stored]);
  assert.match(response.headers.get("cache-control"), /private.*no-store/);
  db.rpc = async (name) => name === "life_owner" ? owner : { error: { code: "40001" }, status: 500 };
  assert.equal((await taskResponse(post(), db, email)).status, 409);
  assert.equal(db.calls.length, 2);
});
