import { RequestFailure } from "./access";
import { historySize, type Change, type Cursor, type Snapshot, type Task } from "./tasks";

function record(item: Task, updated_at = new Date().toISOString()) {
  return { id: item.id, item, state: item.done ? "done" : "active", updated_at };
}

export function localData(change?: Change, before?: Cursor): Promise<Snapshot> {
  return new Promise((resolve, reject) => {
    const conn = indexedDB.open("lifeos-local-v1", 2);
    conn.onupgradeneeded = (event) => {
      const store = event.oldVersion === 0
        ? conn.result.createObjectStore("tasks", { keyPath: "id" })
        : conn.transaction!.objectStore("tasks");
      if (!event.oldVersion) conn.result.createObjectStore("requests");
      store.createIndex("byState", ["state", "updated_at", "id"]);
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
      const tx = db.transaction(["tasks", "requests"], change ? "readwrite" : "readonly");
      const store = tx.objectStore("tasks"), receipts = tx.objectStore("requests");
      const data: Snapshot = { active: [], completed: [], next: null };
      function read() {
        const index = store.index("byState");
        if (!before) {
          const active = index.getAll(IDBKeyRange.bound(["active"], ["active", []]));
          active.onsuccess = () => { data.active = active.result.map((row) => row.item); };
        }
        const end = before ? ["done", before.updated_at, before.id] : ["done", []];
        const q = index.openCursor(IDBKeyRange.bound(["done"], end, false, true), "prev");
        let last: Cursor | null = null;
        q.onsuccess = () => {
          const row = q.result;
          if (!row) return;
          if (data.completed.length === historySize) {
            data.next = last;
            return;
          }
          data.completed.push(row.value.item);
          last = { updated_at: row.value.updated_at, id: row.value.id };
          row.continue();
        };
      }
      tx.oncomplete = () => { db.close(); resolve(data); };
      tx.onabort = () => { db.close(); reject(tx.error ?? new RequestFailure(409)); };
      if (!change) return read();
      const { item, request } = change;
      const check = receipts.get(request);
      check.onsuccess = () => {
        if (check.result) return read();
        const old = store.get(item.id);
        old.onsuccess = () => {
          if ((old.result?.item.version ?? 0) !== item.version) return tx.abort();
          store.put(record({ ...item, version: item.version + 1 }));
          receipts.put(true, request);
          read();
        };
      };
    };
  });
}
