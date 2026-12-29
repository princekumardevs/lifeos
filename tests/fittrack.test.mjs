import { test } from "node:test";
import assert from "node:assert/strict";
import { fitTrackResponse } from "../lib/fittrack-api.ts";
import { summary } from "../lib/fittrack.ts";

const origin = "https://life.invalid", base = "https://fit.invalid", token = "ab".repeat(32);
const email = "owner@example.invalid";
const user = { email, email_confirmed_at: "2026-01-01", app_metadata: { provider: "google" } };
const data = {
  schemaVersion: 1, source: "fittrack", scope: "server_only",
  generatedAt: "2026-12-29T13:00:00.000Z", date: "2026-12-29",
  block: { program: "hybrid", start: "2026-12-21", week: 2 },
  workout: { plan: { key: "D7", kind: "rest", name: "Rest", program: null }, state: "completed", reason: null },
  week: { start: "2026-12-28", end: "2027-01-03", completedSessions: 3, trainingDays: 2 },
  latestWeight: { date: "2026-12-27", kg: 63.4 },
  daily: { date: "2026-12-29", updatedAt: null, confirmationAt: null, steps: 0,
    sleepHours: 7.5, calories: 0, proteinG: null, caloriesComplete: true },
};

function read(opts = {}) {
  const { path = "", body, headers, identity = user, owner = true, url = base, secret = token } = opts;
  const req = new Request(origin + "/api/fittrack" + path, { method: "POST", headers: { origin, ...headers }, body });
  const db = { auth: { getUser: async () => ({ data: { user: identity } }) },
    rpc: async name => ({ data: name === "life_owner" && owner }) };
  return fitTrackResponse(req, db, origin, email, url, secret);
}

async function denied(response, status, code = null) {
  assert.equal(response.status, status);
  assert.match(response.headers.get("cache-control"), /private.*no-store/);
  assert.equal(response.headers.get("X-LifeOS-Error"), code);
  assert.equal(await response.text(), "");
  assert.ok(!JSON.stringify([...response.headers]).includes(token));
}

test("owner, origin and strict zero-byte request checks precede any FitTrack traffic", async t => {
  const fetch = t.mock.method(globalThis, "fetch", () => { throw Error(); });
  await denied(await read({ identity: null }), 401);
  await denied(await read({ identity: { ...user, email: "other@example.invalid" } }), 403);
  await denied(await read({ owner: false }), 403);
  await denied(await read({ headers: { origin: base } }), 403, "origin");
  await denied(await read({ headers: { origin: "" } }), 403, "origin");
  for (const body of ["{}", " ", "\0", "null", '{"url":"https://other.invalid"}'])
    await denied(await read({ body }), 400);
  await denied(await read({ headers: { "content-length": "3" } }), 400);
  await denied(await read({ path: "?source=fittrack" }), 400);
  assert.equal(fetch.mock.callCount(), 0);
});

test("absent, ambiguous and non-HTTPS settings disable the integration", async t => {
  const fetch = t.mock.method(globalThis, "fetch", () => { throw Error(); });
  for (const url of ["", "http://fit.invalid", "https://a:b@fit.invalid", "https://@fit.invalid",
    base+"?", base+"#", base+"/a/..", base+"/api", base+"\\", "https://bad host", "https://"+token+".invalid"])
    await denied(await read({ url }), 503, "configuration");
  for (const secret of ["", "x".repeat(64), token.slice(1), token+" ", token+"\n"])
    await denied(await read({ secret }), 503, "configuration");
  assert.equal(fetch.mock.callCount(), 0);
});

test("one fixed GET, no forwarding, private dated result preserves zero, missing and rest-day training", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(data.generatedAt) });
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(data));
  const response = await read({ url: base+"/", headers: { cookie: "private", authorization: "untrusted" } });
  assert.equal(fetch.mock.callCount(), 1);
  const [url, init] = fetch.mock.calls[0].arguments;
  assert.equal(url, base+"/api/v1/integrations/lifeos/summary");
  assert.deepEqual(init.headers, { Authorization: `Bearer ${token}` });
  assert.equal(init.method, "GET");
  assert.equal(init.body, undefined);
  assert.equal(init.credentials, "omit");
  assert.equal(init.cache, "no-store");
  assert.equal(init.redirect, "manual");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /private.*no-store/);
  assert.deepEqual(await response.json(), { origin: base, summary: data });
});

test("no redirects, raw errors or upstream 401 escape; rate advice is sanitized", async t => {
  let status;
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(token, {
    status, headers: { location: "https://foreign.invalid", "Retry-After": "27" },
  }));
  for (const [upstream, expected, code] of [[301,503,"source"],[307,503,"source"],[401,502,"credential"],
    [429,429,"rate"],[503,503,"source"]]) {
    status = upstream;
    const r = await read();
    await denied(r, expected, code);
    assert.equal(r.headers.get("retry-after"), status === 429 ? "27" : null);
    assert.equal(r.headers.has("location"), false);
  }
  assert.equal(fetch.mock.callCount(), 5);
});

test("network failure and deadline have separate safe responses", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw Error(token); });
  await denied(await read(), 502, "network");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  fetch.mock.mockImplementation((_, { signal }) => new Promise((_, reject) => {
    signal.onabort = () => reject(Error(token));
    t.mock.timers.tick(8000);
  }));
  await denied(await read(), 504, "timeout");
});

test("strict v1 validates nested keys, timestamps, bounds and calorie confirmation semantics", () => {
  for (const patch of [{ scope: "public" }, { source: "other" }, { generatedAt: "2026-12-29T12:00:00Z" },
    { block: { ...data.block, week: 13 } }, { extra: 1 }, { daily: undefined },
    { latestWeight: { ...data.latestWeight, kg: 301 } }, { week: { ...data.week, trainingDays: 8 } },
    { workout: { ...data.workout, reason: "skipped" } },
    ...[{ key: "D8" }, { name: "a".repeat(121) }, { extra: 0 }].map(p =>
      ({ workout: { ...data.workout, plan: { ...data.workout.plan, ...p } } })),
    ...[{ steps: 1.2 }, { steps: 100001 }, { sleepHours: 25 }, { calories: 20001 }, { proteinG: -1 },
      { calories: null }, { caloriesComplete: null }, { confirmationAt: undefined }, { extra: 1 }]
      .map(p => ({ daily: { ...data.daily, ...p } }))])
    assert.equal(summary.safeParse({ ...data, ...patch }).success, false);
  for (const patch of [{ daily: null, block: null, latestWeight: null },
    { workout: { plan: null, state: "unknown", reason: "unresolved" } },
    { daily: { ...data.daily, calories: null, caloriesComplete: null } },
    { daily: { ...data.daily, confirmationAt: data.generatedAt, caloriesComplete: false } }])
    assert.deepEqual(summary.parse({ ...data, ...patch }), { ...data, ...patch });
});

test("reject mismatched days, unsupported versions, reflected credentials, invalid and oversized JSON", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(data.generatedAt) });
  let result;
  t.mock.method(globalThis, "fetch", async () => result);
  for (const patch of [{ date: "2026-12-28" }, { generatedAt: "2026-12-29T18:30:00.000Z" },
    { daily: { ...data.daily, date: "2026-12-28" } }, { week: { ...data.week, end: "2027-01-04" } },
    { latestWeight: { date: "2027-01-01", kg: 60 } }]) {
    result = Response.json({ ...data, ...patch });
    await denied(await read(), 502, "date");
  }
  result = Response.json({ schemaVersion: 2 });
  await denied(await read(), 502, "version");
  for (result of [Response.json({ ...data, source: "other" }), new Response(JSON.stringify(data)),
    Response.json({ ...data, workout: { ...data.workout, plan: { ...data.workout.plan, name: token } } }),
    Response.json(data, { headers: { "content-length": "20000" } }),
    new Response(" ".repeat(16384)+JSON.stringify(data), { headers: { "content-type": "application/json" } }),
    new Response("{", { headers: { "content-type": "application/json" } })])
    await denied(await read(), 502, "payload");
  t.mock.timers.tick(6 * 3600000);
  result = Response.json(data);
  await denied(await read(), 502, "date");
});
