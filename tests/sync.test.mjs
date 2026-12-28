import test from "node:test";
import assert from "node:assert/strict";
import { createSync, initialState } from "../lib/sync.ts";
import { RequestFailure } from "../lib/access.ts";
import { ist } from "../lib/tasks.ts";

const item = {
  id: crypto.randomUUID(), title: "Original", planned: null, time: null,
  cutoff: null, deadline: null, done: false, version: 1,
};
const edited = { ...item, title: "Edited", version: 2 };
const daily = { day: ist(), focus: { ids: [], version: 0 }, finished: [] };
const data = (...active) => ({ active, completed: [], next: null, daily });

// Intentionally ignore abort signals: a late response must be safe even when
// the underlying operation was impossible to cancel.
function fixture() {
  const queue = [], updates = [initialState];
  const sync = createSync((signal, change, before, query) => new Promise((resolve, reject) => {
    queue.push({ signal, change, before, query, resolve, reject });
  }), (state) => updates.push(state));
  return { sync, queue, state: () => updates.at(-1), updates };
}
async function loaded() {
  const f = fixture();
  const read = f.sync.refresh();
  f.queue.shift().resolve(data(item));
  await read;
  return f;
}
test("manual refresh supersedes slow reads, including late authentication failures", async () => {
  const { sync, queue, state } = fixture();
  const first = sync.refresh(), second = sync.refresh(), third = sync.refresh();
  assert.ok(queue[0].signal.aborted);
  queue[2].resolve(data(edited));
  await third;
  queue[1].resolve(data(item));
  queue[0].reject(new RequestFailure(401));
  await Promise.all([first, second]);
  assert.deepEqual(state().data, data(edited));
  assert.equal(state().phase, "ready");
});
test("saves supersede outstanding reads and block focus, refresh and duplicate submissions", async () => {
  const { sync, queue, state } = await loaded();
  const read = sync.refresh();
  const save = sync.save({ ...item, title: "Edited" });
  sync.focus();
  await sync.refresh();
  await sync.save(item);
  assert.equal(queue.length, 2);
  assert.equal(state().save, "saving");
  queue[1].resolve(data(edited));
  assert.ok(await save);
  queue[0].resolve(data(item));
  await read;
  assert.deepEqual(state().data, data(edited));
  assert.equal(state().save, "idle");
});
test("focus bursts coalesce and disposal prevents late updates", async () => {
  const { sync, queue, updates } = fixture();
  const request = sync.focus();
  sync.focus();
  queue[0].resolve(data(item));
  await request;
  sync.focus();
  assert.equal(queue.length, 1);
  const pending = sync.refresh();
  const length = updates.length;
  sync.dispose();
  assert.ok(queue[1].signal.aborted);
  queue[1].resolve(data(edited));
  await pending;
  assert.equal(updates.length, length);
});
test("reconnecting during an unconfirmed write only refreshes reads, then expiry clears retry data", async () => {
  const { sync, queue, state } = await loaded();
  const save = sync.save(edited);
  sync.reconnect();
  sync.reconnect();
  assert.equal(queue.length, 1);
  queue.shift().reject(new TypeError("offline"));
  assert.equal(await save, false);
  assert.equal(state().save, "failed");
  assert.equal(queue.length, 1);
  assert.equal(queue[0].change, undefined);
  queue.shift().reject(new RequestFailure(401));
  await Promise.resolve();
  assert.equal(state().phase, "signedOut");
  assert.equal(state().data, null);
  assert.equal(sync.retry(), undefined);
});
test("initial failure has no data or empty success; retry recovers and clears error", async () => {
  const { sync, queue, state } = fixture();
  const read = sync.refresh();
  queue.shift().reject(new RequestFailure(503));
  await read;
  assert.equal(state().phase, "failed");
  assert.equal(state().data, null);
  assert.equal(state().syncedAt, null);
  const retry = sync.refresh();
  queue.shift().resolve(data());
  await retry;
  assert.equal(state().phase, "empty");
  assert.equal(state().error, "");
  assert.ok(state().syncedAt);
});
test("background and malformed refresh failures preserve data and last successful sync", async () => {
  const { sync, queue, state } = await loaded();
  const at = state().syncedAt;
  for (const failure of [500, 503, "malformed"]) {
    const read = sync.refresh();
    assert.equal(state().phase, "refreshing");
    if (failure === "malformed") queue.shift().resolve(data({ ...item, version: 0 }));
    else queue.shift().reject(new RequestFailure(failure));
    await read;
    assert.equal(state().phase, "stale");
    assert.equal(state().syncedAt, at);
    assert.deepEqual(state().data, data(item));
    assert.ok(state().error);
  }
});
test("access loss clears private data and retry identities, then authentication can recover", async () => {
  const { sync, queue, state } = await loaded();
  for (const status of [401, 403]) {
    const save = sync.save(item);
    queue.shift().reject(new RequestFailure(status));
    await save;
    assert.equal(state().phase, status === 401 ? "signedOut" : "forbidden");
    assert.equal(state().data, null);
    assert.equal(state().query, undefined);
    assert.equal(state().syncedAt, null);
    assert.equal(sync.retry(), undefined);
    const read = sync.refresh();
    queue.shift().resolve(data(edited));
    await read;
    assert.equal(state().phase, "ready");
    assert.deepEqual(state().data, data(edited));
  }
});
test("an origin mismatch denies the write without discarding an authorized draft", async () => {
  const { sync, queue, state } = await loaded();
  const save = sync.save(item);
  queue.shift().reject(new RequestFailure(403, true));
  assert.equal(await save, false);
  assert.equal(state().save, "failed");
  assert.deepEqual(state().data, data(item));
  assert.match(state().saveError, /address/);
});
test("unconfirmed saves reuse the receipt only for identical input", async () => {
  const { sync, queue, state } = await loaded();
  const save = sync.save(item);
  queue[0].reject(new Error("offline"));
  assert.equal(await save, false);
  assert.equal(state().save, "failed");
  const retry = sync.retry();
  assert.deepEqual(queue[1].change, queue[0].change);
  queue[1].reject(new RequestFailure(503));
  await retry;
  const changed = sync.save({ ...item, title: "Edited" });
  assert.notEqual(queue[2].change.request, queue[0].change.request);
  queue[2].resolve(data(edited));
  assert.equal(await changed, true);
  assert.equal(state().saveError, "");
});
test("version conflict refreshes stored rows without accepting the stale draft", async () => {
  const { sync, queue, state } = await loaded();
  const save = sync.save(item);
  queue.shift().reject(new RequestFailure(409));
  await Promise.resolve();
  queue.shift().resolve(data(edited));
  assert.equal(await save, false);
  assert.equal(state().save, "conflict");
  assert.deepEqual(state().data, data(edited));
  assert.equal(sync.retry(), undefined);
});
test("older history is appended once, preserving active tasks and sync time", async () => {
  const { sync, queue, state } = fixture();
  const done = { ...item, done: true, id: crypto.randomUUID() };
  const next = { id: done.id, updated_at: new Date().toISOString() };
  const read = sync.refresh();
  queue.shift().resolve({ active: [item], completed: [done], next, daily });
  await read;
  const at = state().syncedAt;
  const more = sync.more();
  assert.deepEqual(queue[0].before, next);
  const older = { ...done, id: crypto.randomUUID() };
  queue.shift().resolve({ completed: [done, older], next: null });
  await more;
  assert.deepEqual(state().data, { active: [item], completed: [done, older], next: null, daily });
  assert.equal(state().syncedAt, at);
});
test("a missing or wrong daily projection cannot replace a verified day", async () => {
  const { sync, queue, state } = await loaded();
  const day = "2025-04-03";
  const read = sync.select({ day });
  assert.equal(queue[0].query.day, day);
  queue.shift().resolve({ ...data(), daily: { ...daily, day: "2025-04-02" } });
  assert.equal(await read, false);
  assert.equal(state().phase, "stale");
  assert.deepEqual(state().data, data(item));
  const retry = sync.refresh();
  queue.shift().resolve({ ...data(), daily: undefined });
  assert.equal(await retry, false);
  const valid = sync.refresh();
  queue.shift().resolve({ ...data(), daily: { ...daily, day } });
  assert.ok(await valid);
  assert.equal(state().data.daily.day, day);
});
