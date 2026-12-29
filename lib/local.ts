import { RequestFailure } from "./access";
import { historySize, ist, matches, type Change, type Cursor, type Query, type Snapshot, type Task } from "./tasks";

export function record(item: Task, updated_at = new Date().toISOString()) {
  return { id: item.id, item, state: item.done ? "done" : "active", updated_at };
}

export function localData(change: Change | undefined, before: Cursor | undefined, query: Query): Promise<Snapshot> {
  return new Promise((resolve, reject) => {
    const conn = indexedDB.open("lifeos-local-v1", 4);
    conn.onupgradeneeded = (event) => {
      conn.result.createObjectStore("career", { keyPath: "id" }).createIndex("linked", "links", { multiEntry: true, unique: true });
      if (event.oldVersion >= 3) return;
      const store = event.oldVersion === 0
        ? conn.result.createObjectStore("tasks", { keyPath: "id" })
        : conn.transaction!.objectStore("tasks");
      if (!event.oldVersion) conn.result.createObjectStore("requests");
      if (event.oldVersion < 2) store.createIndex("byState", ["state", "updated_at", "id"]);
      conn.result.createObjectStore("focus");
      const events = conn.result.createObjectStore("activity", { autoIncrement: true });
      events.createIndex("byDay", "day");
      events.createIndex("byTask", "task_id");
      if (event.oldVersion === 1) {
        const old = store.openCursor();
        old.onsuccess = () => {
          const row = old.result;
          if (!row) return;
          row.update(record(row.value, new Date(0).toISOString()));
          row.continue();
        };
      }
    };
    let blocked = false;
    conn.onblocked = () => {
      blocked = true;
      reject(Error("Close older preview tabs and retry."));
    };
    conn.onerror = () => reject(Error("Storage unavailable"));
    conn.onsuccess = () => {
      const db = conn.result;
      if (blocked) return db.close();
      const tx = db.transaction(["tasks", "requests", "focus", "activity", "career"], change ? "readwrite" : "readonly");
      const store = tx.objectStore("tasks"), receipts = tx.objectStore("requests");
      const focus = tx.objectStore("focus"), events = tx.objectStore("activity");
      const now = new Date();
      const data: Snapshot = { active: [], completed: [], next: null };
      const daily: NonNullable<Snapshot["daily"]> = { day: query.day, focus: { ids: [], version: 0 }, finished: [] };
      function read() {
        const index = store.index("byState");
        if (!before) {
          const active = index.getAll(IDBKeyRange.bound(["active"], ["active", []]));
          active.onsuccess = () => { data.active = active.result.map((row) => row.item); };
          data.daily = daily;
          const chosen = focus.get(query.day);
          chosen.onsuccess = () => { if (chosen.result) daily.focus = chosen.result; };
          const done = events.index("byDay").getAll(query.day);
          done.onsuccess = () => {
            const latest = new Map<string, string>();
            for (const event of done.result) latest.set(event.task_id, event.occurred_at);
            for (const [id, at] of latest) {
              const task = store.get(id);
              task.onsuccess = () => daily.finished.push({ item: task.result.item, at });
            }
          };
          const id = query.activity;
          if (id) {
            const history = events.index("byTask").getAll(id);
            history.onsuccess = () => { data.history = { id, events: history.result.reverse() }; };
          }
        }
        const end = before ? ["done", before.updated_at, before.id] : ["done", []];
        const q = index.openCursor(IDBKeyRange.bound(["done"], end, false, true), "prev");
        let last: Cursor | null = null;
        q.onsuccess = () => {
          const row = q.result;
          if (!row) return;
          if (query.filters && !matches(row.value.item, query.filters, now)) return row.continue();
          if (data.completed.length === historySize) {
            data.next = last;
            return;
          }
          data.completed.push(row.value.item);
          last = { updated_at: row.value.updated_at, id: row.value.id };
          row.continue();
        };
      }
      tx.oncomplete = () => {
        db.close();
        daily.finished.sort((a, b) => b.at.localeCompare(a.at) || a.item.id.localeCompare(b.item.id));
        resolve(data);
      };
      tx.onabort = () => { db.close(); reject(tx.error ?? new RequestFailure(409)); };
      if (!change) return read();
      const { item, request } = change;
      const check = receipts.get(request);
      check.onsuccess = () => {
        const payload = JSON.stringify(item);
        if (check.result) return check.result === true || check.result === payload ? read() : tx.abort();
        receipts.put(payload, request);
        const old = store.get("task_id" in item ? item.task_id : item.id);
        old.onsuccess = () => {
          const previous: Task | undefined = old.result?.item;
          if ("task_id" in item) {
            if (!previous || (item.selected && previous.done) || item.day !== ist(now)) return tx.abort();
            const get = focus.get(item.day);
            get.onsuccess = () => {
              const { ids, version }: typeof daily.focus = get.result ?? { ids: [], version: 0 };
              if (version !== item.version || ids.includes(item.task_id) === item.selected ||
                (item.selected && ids.length >= 3)) return tx.abort();
              focus.put({ ids: item.selected ? [...ids, item.task_id] : ids.filter(id => id !== item.task_id),
                version: version + 1 }, item.day);
              read();
            };
            return;
          }
          if ((previous?.version ?? 0) !== item.version) return tx.abort();
          if (previous && (previous.cutoff !== item.cutoff || previous.deadline !== item.deadline)) {
            const link = tx.objectStore("career").index("linked").getKey(item.id);
            link.onsuccess = () => {
              if (link.result) { reject(new RequestFailure(422)); tx.abort(); }
            };
          }
          store.put(record({ ...previous, ...item, version: item.version + 1 }, now.toISOString()));
          const event = { task_id: item.id, occurred_at: now.toISOString(),
            old_plan: null, old_time: null, new_plan: null, new_time: null };
          if (previous && (previous.planned !== item.planned || previous.time !== item.time))
            events.add({ ...event, kind: "rescheduled", old_plan: previous.planned, old_time: previous.time,
              new_plan: item.planned, new_time: item.time });
          if (item.done !== (previous?.done ?? false))
            events.add({ ...event, kind: item.done ? "completed" : "reopened", day: item.done ? ist(now) : undefined });
          read();
        };
      };
    };
  });
}
