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
    "/api/tasks", "/api/goals", "/api/habits", "/api/journal", "/lifeos-192.png", "https://other.invalid/"]) {
    assert.equal(dispatch(path), undefined);
    assert.equal(dispatch(path, "POST"), undefined);
  }
  assert.equal(dispatch("/", "POST"), undefined);
  assert.equal(dispatch("/", "GET", "cors"), undefined);
  assert.equal(calls, 0);
  assert.equal(await dispatch("/"), denied);
  assert.equal(calls, 1);
});
