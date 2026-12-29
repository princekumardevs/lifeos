import { RequestFailure } from "./access.ts";
import { careerRequest, careerSnapshot, projectedDeadline, type Application, type CareerData,
  type CareerItem, type CareerRequest } from "./career.ts";
import { record } from "./local.ts";
import type { Task } from "./tasks.ts";

function links(a: Application) {
  return a.activities.flatMap(x => x.task_id ? [x.task_id] : []);
}

function apply(data: Application[], tasks: Map<string, Task>, item: CareerItem, at: string) {
  const { id, version } = item;
  const a = data.find(row => row.id === id);
  if ((a?.version ?? 0) !== version || (a?.archived && item.action !== "archive")) return;
  if (item.action === "application") {
    const { profile, stage } = item;
    if (!a) return { id, profile, stage, version: 1, archived: false, offer: null,
      transitions: [{ stage, at }], activities: [], checks: [] };
    if (a.stage !== stage) a.transitions.push({ stage, at });
    Object.assign(a, { profile, stage });
  } else if (!a) return;
  else if (item.action === "archive") a.archived = item.archived;
  else if (item.action === "offer") a.offer = item.offer;
  else if (item.action === "check") {
    const old = a.checks.find(x => x.id === item.check.id);
    if (!!old !== item.edit) return;
    if (old) Object.assign(old, item.check);
    else a.checks.push(item.check);
  } else {
    const { activity, link } = item;
    const old = a.activities.find(x => x.id === activity.id);
    if (!!old !== item.edit) return;
    if (link) {
      const t = tasks.get(link.id);
      if ((t?.version ?? 0) !== link.version) return;
      if (old?.task_id !== link.id && (data.some(row => links(row).includes(link.id)) || t?.done ||
          (t?.cutoff && (activity.status !== "Confirmed" || t.cutoff !== activity.day || t.deadline !== activity.time)))) return;
      if ("title" in link) tasks.set(link.id, { ...link, category: "Career", done: false, planned: null,
        time: null, ...projectedDeadline(false, activity) });
    }
    const next = { ...activity, task_id: link?.id ?? null };
    if (old) {
      const { kind, label, status, day, time, source, history } = old;
      const before = { kind, label, status, day, time, source };
      if (Object.entries(before).some(([k,v]) => activity[k as keyof typeof activity] !== v))
        history.push({ ...before, at });
      Object.assign(old, next);
    } else a.activities.push({ ...next, history: [] });
  }
  a.version++;
  return a;
}

// Task startup upgrades the DB before Workspace mounts. One transaction covers
// the receipt, the application and every affected task, including archive/restore.
export function localCareer(input: CareerRequest): Promise<CareerData> {
  const { change } = careerRequest.parse(input);
  return new Promise((resolve, reject) => {
    const conn = indexedDB.open("lifeos-local-v1");
    conn.onupgradeneeded = () => conn.transaction!.abort();
    conn.onerror = () => reject(conn.error);
    conn.onsuccess = () => {
      const db = conn.result;
      const tx = db.transaction(["career", "tasks", "requests"], change ? "readwrite" : "readonly");
      const store = tx.objectStore("career"), tasks = tx.objectStore("tasks"), receipts = tx.objectStore("requests");
      const apps = store.getAll();
      const receipt = change && receipts.get(change.request);
      const all = tasks.getAll();
      let result: CareerData;
      all.onsuccess = () => {
        try {
          const rows: Application[] = apps.result.map(row => row.application);
          const byId = new Map<string,Task>(all.result.map(row => [row.id, row.item]));
          if (change) {
            const { item, request } = change;
            const payload = JSON.stringify({ career: item });
            if (receipt?.result && receipt.result !== payload) return tx.abort();
            if (!receipt?.result) {
              const at = new Date().toISOString();
              const old = rows.find(row => row.id === item.id);
              const previous = old ? links(old) : [];
              const a = apply(rows, byId, item, at);
              if (!a) return tx.abort();
              if (!old) rows.push(a);
              for (const id of new Set([...previous, ...links(a)])) {
                const x = a.activities.find(x => x.task_id === id);
                const due = x ? projectedDeadline(a.archived, x) : { cutoff: null, deadline: null };
                const task = byId.get(id);
                if (!task) return tx.abort();
                if (!task.version || task.cutoff !== due.cutoff || task.deadline !== due.deadline) {
                  Object.assign(task, due, { version: task.version + 1 });
                  tasks.put(record(task, at));
                }
              }
              store.put({ id: a.id, application: a, links: links(a) });
              receipts.add(payload, request);
            }
          }
          result = careerSnapshot.parse({ applications: rows, tasks: rows.flatMap(links).map(id => byId.get(id)) });
        } catch { reject(new RequestFailure(500)); tx.abort(); }
      };
      tx.oncomplete = () => { db.close(); resolve(result); };
      tx.onabort = () => { db.close(); reject(tx.error ?? new RequestFailure(409)); };
    };
  });
}
