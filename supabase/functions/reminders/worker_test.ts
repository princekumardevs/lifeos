import assert from "node:assert/strict";
import { handle, makeSender } from "./worker.ts";

const secret = "test-only".repeat(5);
const encode = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function syntheticKeys() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const privateKey = (await crypto.subtle.exportKey("jwk", pair.privateKey)).d!;
  const publicKey = encode(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { publicKey, privateKey, subject: "mailto:owner@example.invalid" };
}
const request = (token: string, method = "POST") => new Request("https://test.invalid/reminders",
  { method, headers: { Authorization: `Bearer ${token}` } });

Deno.test("scheduler fails closed without its dedicated secret; valid calls complete only after heartbeat", async () => {
  const keys = await syntheticKeys();
  const env: Record<string, string> = {
    SUPABASE_URL: "https://test.invalid", SUPABASE_SERVICE_ROLE_KEY: "service".repeat(5),
    VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: keys.subject,
  };
  const calls: string[] = [];
  const time = { enabled: false, time: "09:00" };
  const run = (token: string, method?: string) => handle(request(token, method), key => env[key], (url, init) => {
    assert.equal(init.redirect, "manual");
    const name = url.split("/").pop()!;
    calls.push(name);
    if (name === "reminder_worker_state") return Promise.resolve(Response.json({
      now: "2027-01-03T04:00:00Z", today: "2027-01-03", devices: [], tasks: [], habits: [], logs: [], reviews: [],
      settings: { enabled: false, enabledAt: null, activeSince: {}, quietEnabled: false, quietStart: "22:00",
        quietEnd: "06:00", taskPlan: time, taskDeadline: { enabled: false, leadMinutes: 0 }, habits: time,
        morningReview: time, eveningReview: time, weeklyReview: time },
    }));
    if (name === "reminder_claim") return Promise.resolve(Response.json([]));
    return Promise.resolve(Response.json(name === "reminder_heartbeat" ? true : 0));
  });
  assert.equal((await run(secret)).status, 401);
  env.LIFEOS_REMINDER_SECRET = secret;
  assert.equal((await run(secret, "GET")).status, 405);
  assert.equal((await run(env.SUPABASE_SERVICE_ROLE_KEY)).status, 401);
  assert.deepEqual(calls, []);
  assert.equal((await run(secret)).status, 200);
  assert.deepEqual(calls, ["reminder_worker_state", "reminder_reconcile_occurrences", "reminder_claim", "reminder_heartbeat"]);
  env.VAPID_PRIVATE_KEY = "";
  assert.equal((await run(secret)).status, 500);
  assert.equal(calls.length, 5);
});

Deno.test("real VAPID and aes128gcm, mocked HTTP only, redirects blocked and errors sanitized", async () => {
  const keys = await syntheticKeys();
  const target = { endpoint: "https://fcm.googleapis.com/fcm/send/synthetic",
    auth: encode(crypto.getRandomValues(new Uint8Array(16)).buffer), p256dh: (await syntheticKeys()).publicKey };
  const options = { ttlSeconds: 90 };
  const calls: RequestInit[] = [];
  const send = makeSender(keys, (_url, init) => {
    calls.push(init);
    return Promise.resolve(new Response(null, { status: 307, headers: { location: "https://other.invalid", "retry-after": "120" } }));
  });
  const payload = JSON.stringify({ v: 1, tag: `lifeos-${crypto.randomUUID()}`, category: "test" });
  assert.deepEqual(await send(target, payload, options), { type: "response", status: 307, retryAfterSeconds: 120 });
  const headers = new Headers(calls[0].headers);
  assert.match(headers.get("authorization")!, /^vapid t=.+, k=/);
  assert.equal(headers.get("content-encoding"), "aes128gcm");
  assert.equal(headers.get("ttl"), "90");
  assert.equal(calls[0].redirect, "manual");
  assert.ok(calls[0].signal);
  const body = calls[0].body as Uint8Array;
  assert.equal(body.length, 4096);
  assert.ok(!new TextDecoder().decode(body).includes(payload));
  for (const endpoint of ["https://127.0.0.1/", "https://evil.invalid/", "https://fcm.googleapis.com:443/test"])
    assert.equal((await send({ ...target, endpoint }, payload, options)).type, "failed");
  assert.equal((await send(target, "x".repeat(3994), options)).type, "failed");
  assert.equal((await send({ ...target, p256dh: "B" + "A".repeat(86) }, payload, options)).type, "failed");
  assert.equal(calls.length, 1);
  const lost = makeSender(keys, () => Promise.reject(new Error(target.endpoint)));
  assert.deepEqual(await lost(target, payload, options), { type: "indeterminate", reason: "network_error" });
});
