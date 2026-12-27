import { RequestFailure } from "./access.ts";
import { completed, goalRequest, locked, type GoalItem, type GoalRequest, type GoalSnapshot } from "./goals.ts";
import { ist, type Task } from "./tasks.ts";

type Records = Pick<GoalSnapshot, "goals" | "visions">;

function apply(data: Records, item: GoalItem, today: string) {
  const { version } = item;
  if (item.action === "vision") {
    const { year, statement } = item;
    const old = data.visions.find(v => v.year === year);
    if ((old?.version ?? 0) !== version) return false;
    const next = { year, statement, version: version + 1 };
    if (old) Object.assign(old, next);
    else data.visions.push(next);
    return true;
  }
  const g = data.goals.find(g => g.id === item.id);
  if ((g?.version ?? 0) !== version || (g?.archived && item.action !== "archive")) return false;
  if (item.action === "define") {
    const { id, name, description, why, start, due, category, position, baseline, target, unit, kind } = item;
    const fields = { id, name, description, why, start, due, category, position, baseline, target, unit, kind, version: version + 1 };
    if (g) {
      if (locked(g) && (g.start !== start || g.kind !== kind || g.baseline !== baseline ||
        g.target !== target || g.unit !== unit)) return false;
      Object.assign(g, fields);
    } else data.goals.push({ ...fields, archived: false, observations: [], milestones: [], tasks: [], habits: [] });
    return true;
  }
  if (!g) return false;
  const at = new Date().toISOString();
  if (item.action === "archive") g.archived = item.archived;
  else if (item.action === "link") {
    const ids = item.source === "task" ? g.tasks : g.habits;
    if (ids.includes(item.ref) === item.linked) return false;
    if (item.linked) ids.push(item.ref);
    else ids.splice(ids.indexOf(item.ref), 1);
  } else if (item.action === "observe") {
    const { entry, day, value, note } = item;
    if (day > today || day < g.start || g.kind !== "numeric" ||
      item.correction !== g.observations.some(o => o.entry === entry)) return false;
    g.observations.push({ entry, day, value, note, at, seq: version + 1 });
  } else {
    const m = g.milestones.find(m => m.step === item.step);
    if (item.action === "milestone") {
      const { step, name, position, due } = item;
      if (!!m !== item.edit || m?.archived) return false;
      if (m) Object.assign(m, { name, position, due });
      else g.milestones.push({ step, name, position, due, archived: false, events: [] });
    } else if (!m) return false;
    else if (item.action === "shelve") m.archived = item.archived;
    else {
      if (m.archived || completed(m) === item.done) return false;
      m.events.push({ done: item.done, at });
    }
  }
  g.version++;
  return true;
}

// Sources have stable identities and no deletion. Read through their existing stores.
async function sources(source: "task" | "habit", ids: string[]) {
  if (!ids.length) return [];
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    const conn = indexedDB.open(source === "task" ? "lifeos-local-v1" : "lifeos-habits");
    conn.onupgradeneeded = () => conn.transaction!.abort();
    conn.onsuccess = () => resolve(conn.result);
    conn.onerror = () => reject(conn.error);
  });
  try {
    return await new Promise<Task[]>((resolve,reject) => {
      const store = db.transaction(`${source}s`).objectStore(`${source}s`);
      const rows = ids.map(id => store.get(id));
      store.transaction.onabort = () => reject(store.transaction.error);
      store.transaction.oncomplete = () => {
        if (rows.some(r => !r.result)) reject(new RequestFailure(400));
        else resolve(source === "task" ? rows.map(r => r.result.item) : []);
      };
    });
  } finally { db.close(); }
}

export async function localGoals(input: GoalRequest): Promise<GoalSnapshot> {
  const { change } = goalRequest.parse(input);
  const today = ist();
  if (change?.item.action === "link" && change.item.linked)
    await sources(change.item.source, [change.item.ref]);
  const data = await new Promise<Records>((resolve, reject) => {
    const conn = indexedDB.open("lifeos-goals", 1);
    conn.onupgradeneeded = () => {
      conn.result.createObjectStore("records");
      conn.result.createObjectStore("receipts");
    };
    conn.onerror = () => reject(conn.error);
    conn.onsuccess = () => {
      const db = conn.result;
      const tx = db.transaction(["records","receipts"], change ? "readwrite" : "readonly");
      db.close();
      const store = tx.objectStore("records"), receipts = tx.objectStore("receipts");
      const read = store.get("data");
      let data: Records;
      read.onsuccess = () => {
        data = read.result ?? { goals: [], visions: [] };
        if (!change) return;
        const check = receipts.get(change.request);
        check.onsuccess = () => {
          const payload = JSON.stringify(change.item);
          if (check.result) return check.result === payload ? undefined : tx.abort();
          if (!apply(data, change.item, today)) return tx.abort();
          receipts.add(payload, change.request);
          store.put(data,"data");
        };
      };
      tx.onabort = () => reject(tx.error ?? new RequestFailure(409));
      tx.oncomplete = () => resolve(data);
    };
  });
  const tasks = await sources("task", [...new Set(data.goals.flatMap(g => g.tasks))]);
  return { ...data, today, tasks };
}
