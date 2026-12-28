import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { GET } from "../app/sw.js/route.ts";

test("worker bypasses non-launch requests and passes through real HTTP errors without storage", async () => {
  const origin = "https://example.invalid";
  const handlers = {};
  const denied = new Response(null, { status: 401, headers: { "Cache-Control": "private, no-store" } });
  let calls = 0;
  vm.runInNewContext(await GET().text(), {
    self: {
      location: { origin },
      addEventListener(name, handle) { handlers[name] = handle; },
    },
    Response,
    async fetch(request, options) {
      calls++;
      assert.equal(request.url, origin + "/");
      assert.equal(options.cache, "no-store");
      return denied;
    },
  });
  function dispatch(path, method = "GET", mode = "navigate") {
    let result;
    handlers.fetch({
      request: { url: new URL(path, origin).href, method, mode, credentials: "include" },
      respondWith(response) { result = response; },
    });
    return result;
  }
  for (const path of ["/auth", "/auth/callback?code=synthetic", "/?error=login", "/?private=1",
    "/api/tasks", "/api/goals", "/api/habits", "/api/journal", "/api/reminders", "/lifeos-192.png", "https://other.invalid/"]) {
    assert.equal(dispatch(path), undefined);
    assert.equal(dispatch(path, "POST"), undefined);
  }
  assert.equal(dispatch("/", "POST"), undefined);
  assert.equal(dispatch("/", "GET", "cors"), undefined);
  assert.equal(calls, 0);
  assert.equal(await dispatch("/"), denied);
  assert.equal(calls, 1);
});

test("push validates version, tag and category, shows generic copy and ignores click destinations", async () => {
  const origin = "https://example.invalid", handlers = {}, shown = [], actions = [];
  const windows = [{ url: "https://other.invalid", focus: () => actions.push("wrong") },
    { url: origin + "/", focus: () => actions.push("focus") }];
  vm.runInNewContext(await GET().text(), { URL, self: {
    location: { origin }, addEventListener(name, handle) { handlers[name] = handle; },
    registration: { showNotification: async (title, options) => shown.push({ title, ...options }) },
    clients: { matchAll: async () => windows, openWindow: url => actions.push(url) },
  } });
  async function dispatch(name, event) {
    let work;
    handlers[name]({ ...event, waitUntil: promise => { work = promise; } });
    await work;
  }
  const tag = `lifeos-${crypto.randomUUID()}`, valid = { v: 1, tag, category: "task_plan" };
  for (const data of [null, "{", "x".repeat(513), { ...valid, title: "secret" }, { ...valid, v: 2 },
    { ...valid, category: "__proto__" }, { ...valid, tag: "private" }, valid, valid])
    await dispatch("push", { data: { text: () => typeof data === "string" ? data : JSON.stringify(data) } });
  assert.deepEqual(shown.map(row => row.tag), [tag, tag]);
  assert.equal(shown[0].title, "LifeOS reminder");
  assert.equal(shown[0].renotify, false);
  assert.doesNotMatch(JSON.stringify(shown), /secret|private|https:/);
  const event = { notification: { close() {}, data: { url: "https://other.invalid" } } };
  await dispatch("notificationclick", event);
  windows.pop();
  await dispatch("notificationclick", event);
  assert.deepEqual(actions, ["focus", origin + "/"]);
});
