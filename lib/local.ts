import type { Task } from "./tasks";
export function localData(item?: Task, request?: string): Promise<Task[]> {
  return new Promise((resolve, reject) => {
    const conn = indexedDB.open("lifeos-local-v1", 1);
    conn.onupgradeneeded = () => {
      conn.result.createObjectStore("tasks", { keyPath: "id" });
      conn.result.createObjectStore("requests");
    };
    conn.onerror = () => reject(Error("Storage unavailable"));
    conn.onsuccess = () => {
      const db = conn.result,
        tx = db.transaction(["tasks", "requests"], "readwrite"),
        store = tx.objectStore("tasks"),
        receipts = tx.objectStore("requests");
      let data: Task[] = [];
      function read() {
        const q = store.getAll();
        q.onsuccess = () => {
          data = q.result;
        };
      }
      tx.oncomplete = () => {
        db.close();
        resolve(data);
      };
      tx.onabort = () => {
        db.close();
        reject(Error(tx.error ? "Storage unavailable" : "Conflict"));
      };
      if (!item || !request) {
        read();
        return;
      }
      const check = receipts.get(request);
      check.onsuccess = () => {
        if (check.result) {
          read();
          return;
        }
        const old = store.get(item.id);
        old.onsuccess = () => {
          if ((old.result?.version ?? 0) !== item.version) {
            tx.abort();
            return;
          }
          store.put({ ...item, version: item.version + 1 });
          receipts.put(true, request);
          read();
        };
      };
    };
  });
}
