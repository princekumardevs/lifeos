import { RequestFailure } from "./access.ts";
import { progress, type Goal } from "./goals.ts";
import {
  databaseResult, isReview, journalRequest, journalResult, matchesQuery,
  type JournalItem, type JournalQuery, type JournalRequest, type JournalResult,
} from "./journal.ts";
import { range, type Evidence, type Period } from "./reviews.ts";
import { ist, shift } from "./tasks.ts";

type Entry = {
  id: string; day: string; kind: string; title: string | null; mood: string | null;
  body: string[]; archived: boolean; timeline: boolean;
  created: string; edited: string; version: number; evidence: Evidence | null;
};
type Receipt = string;
const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

async function journalDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("lifeos-journal", 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("entries", { keyPath: "id" });
      db.createObjectStore("revisions", { keyPath: ["id", "version"] });
      db.createObjectStore("receipts");
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}
async function existingDb(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve, reject) => {
    let absent = false;
    const req = indexedDB.open(name);
    req.onupgradeneeded = () => {
      absent = true;
      req.transaction!.abort();
    };
    req.onerror = () => absent ? resolve(null) : reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
}
function all<T>(db: IDBDatabase, store: string) {
  return new Promise<T[]>((resolve, reject) => {
    const tx = db.transaction([store]);
    const query = tx.objectStore(store).getAll();
    tx.oncomplete = () => resolve(query.result as T[]);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

type TaskCounts = Evidence["tasks"];
async function taskEvidence(start: string, end: string): Promise<TaskCounts> {
  const counts = { distinct: 0, completions: 0, reopened: 0, rescheduled: 0 };
  const db = await existingDb("lifeos-local-v1");
  if (!db) return counts;
  try {
    if (!db.objectStoreNames.contains("activity")) return counts;
    const events = await all<{
      task_id?: string; kind?: string; occurred_at?: string;
    }>(db, "activity");
    const from = Date.parse(`${start}T00:00:00+05:30`);
    const to = Date.parse(`${shift(end, 1)}T00:00:00+05:30`);
    const done = new Set<string>();
    for (const event of events) {
      const at = Date.parse(event.occurred_at ?? "");
      if (!Number.isFinite(at) || at < from || at >= to) continue;
      if (event.kind === "completed") {
        counts.completions++;
        if (event.task_id) done.add(event.task_id);
      } else if (event.kind === "reopened") counts.reopened++;
      else if (event.kind === "rescheduled") counts.rescheduled++;
    }
    counts.distinct = done.size;
    return counts;
  } finally { db.close(); }
}
type LocalHabit = Evidence["habits"][number];
async function habitEvidence(start: string, end: string, today: string) {
  const db = await existingDb("lifeos-habits");
  if (!db) return { habits: [] as LocalHabit[], logs: [] as Evidence["logs"] };
  try {
    if (!db.objectStoreNames.contains("habits") || !db.objectStoreNames.contains("logs"))
      return { habits: [] as LocalHabit[], logs: [] as Evidence["logs"] };
    const [habits, logs] = await Promise.all([
      all<LocalHabit>(db, "habits"), all<Evidence["logs"][number]>(db, "logs"),
    ]);
    return {
      habits: habits.filter(h => h.start <= end && (h.retired === null || h.retired > start))
        .map(h => ({
          id: h.id, version: h.version, name: h.name, description: h.description ?? null, kind: h.kind,
          start: h.start, routine: h.routine, position: h.position, retired: h.retired ?? null,
          rules: h.rules.filter(r => r.effective <= end)
            .sort((a, b) => cmp(a.effective, b.effective))
            .map(r => ({ days: [...r.days], target: r.target, unit: r.unit, effective: r.effective })),
        })),
      logs: logs.filter(l => l.day >= start && l.day <= end && l.day <= today)
        .sort((a, b) => cmp(a.id, b.id) || cmp(a.day, b.day))
        .map(l => ({ id: l.id, version: l.version, day: l.day, result: l.result, value: l.value })),
    };
  } finally { db.close(); }
}
type LocalGoals = { goals: Goal[] };
type GoalEvidence = Evidence["goals"];
async function goalEvidence(start: string, end: string, today: string): Promise<GoalEvidence> {
  const db = await existingDb("lifeos-goals");
  if (!db) return [];
  try {
    if (!db.objectStoreNames.contains("records")) return [];
    const records = await new Promise<LocalGoals>((resolve, reject) => {
      const tx = db.transaction(["records"]);
      const query = tx.objectStore("records").get("data");
      tx.oncomplete = () => resolve((query.result as LocalGoals | undefined) ?? { goals: [] });
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return records.goals.flatMap(g => {
      const latest = new Map<string, Goal["observations"][number]>();
      for (const row of g.observations)
        if (!latest.has(row.entry) || row.seq > latest.get(row.entry)!.seq) latest.set(row.entry, row);
      const points = [...latest.values()]
        .filter(o => o.day >= start && o.day <= end && o.day <= today)
        .sort((a, b) => cmp(a.day, b.day) || a.seq - b.seq)
        .map(o => ({ day: o.day, value: o.value }));
      const milestones = g.milestones.flatMap(m =>
        m.events.filter(e => e.done).map(e => ({ day: ist(new Date(e.at)), name: m.name, position: m.position, step: m.step })))
        .filter(m => m.day >= start && m.day <= end)
        .sort((a, b) => cmp(a.day, b.day) || a.position - b.position || cmp(a.step, b.step))
        .map(({ day, name }) => ({ day, name }));
      if (g.start > end && !milestones.length) return [];
      return {
        id: g.id, name: g.name, unit: g.unit, next: progress(g).next?.name ?? null, points, milestones,
      };
    });
  } finally { db.close(); }
}
async function rawEvidence(day: string, period: Period, now = new Date()): Promise<Evidence> {
  const [start, end] = range(day, period);
  const captured = now.toISOString();
  const today = ist(now);
  const [tasks, { habits, logs }, goals] = await Promise.all([
    taskEvidence(start, end), habitEvidence(start, end, today), goalEvidence(start, end, today),
  ]);
  return { captured, today, start, end, tasks, habits, logs, goals };
}

function result(query: JournalQuery, raw: unknown): JournalResult {
  const stored = databaseResult.parse(raw);
  const data = journalResult.parse(stored);
  if (!matchesQuery(query, data)) throw new RequestFailure(500);
  return data;
}

async function read(db: IDBDatabase, query: JournalQuery): Promise<JournalResult> {
  const [entries, revisions] = await Promise.all([
    all<Entry>(db, "entries"), all<Entry>(db, "revisions"),
  ]);
  if (query.view === "list") {
    const term = query.term.toLowerCase();
    const rows = entries.filter(e => !isReview(e.kind) && e.day >= query.from && e.day <= query.to &&
        e.archived === query.archived && (!query.timeline || e.timeline) &&
        (!query.type || e.kind === query.type) && (!term ||
          (e.title !== null && e.title.toLowerCase().includes(term)) ||
          e.body.some(b => b.toLowerCase().includes(term))) &&
        (!query.before || e.day < query.before.day ||
          (e.day === query.before.day && e.id < query.before.id)))
      .sort((a, b) => cmp(b.day, a.day) || cmp(b.id, a.id))
      .slice(0, 21)
      .map(({ id, day, kind, title, mood, archived, timeline, created, edited, version }) =>
        ({ id, day, kind, title, mood, archived, timeline, created, edited, version }));
    return result(query, { view: "list", rows });
  }
  if (query.view === "entry") {
    const cur = entries.find(e => e.id === query.id && !isReview(e.kind));
    if (!cur) {
      if (query.revision !== null) throw new RequestFailure(400);
      return result(query, { view: "entry", row: null, latest: null });
    }
    let row = cur;
    if (query.revision !== null && query.revision !== cur.version) {
      const found = revisions.find(r => r.id === cur.id && r.version === query.revision);
      if (!found) throw new RequestFailure(400);
      row = found;
    }
    return result(query, { view: "entry", row, latest: cur.version });
  }
  if (query.view === "review") {
    const today = ist();
    if (query.day > today) throw new RequestFailure(400);
    const live = query.period === "Morning" ? null : await rawEvidence(query.day, query.period);
    const cur = entries.find(e => e.kind === query.period && e.day === query.day);
    if (!cur) {
      if (query.revision !== null) throw new RequestFailure(400);
      return result(query, { view: "review", row: null, latest: null, live });
    }
    let row = cur;
    if (query.revision !== null && query.revision !== cur.version) {
      const found = revisions.find(r => r.id === cur.id && r.version === query.revision);
      if (!found) throw new RequestFailure(400);
      row = found;
    }
    return result(query, { view: "review", row, latest: cur.version, live });
  }
  const records = entries.filter(e => e.day >= query.from && e.day <= query.to &&
      (isReview(e.kind) ? query.reviews : query.entries))
    .sort((a, b) => cmp(a.day, b.day) || Date.parse(a.created) - Date.parse(b.created) || cmp(a.id, b.id));
  return result(query, { view: "export", records: query.content ? records : records.map(e => ({
    id: e.id, day: e.day, kind: e.kind, title: e.title, mood: e.mood, archived: e.archived,
    timeline: e.timeline, created: e.created, edited: e.edited, version: e.version,
    captured: e.evidence?.captured ?? null,
  })) });
}

async function save(db: IDBDatabase, change: { request: string; item: JournalItem }, captured: Evidence | null) {
  const { request, item } = change;
  const payload = JSON.stringify(item);
  const needs = isReview(item.kind) && item.kind !== "Morning" && (item.version === 0 || item.capture);
  if (needs && !captured) throw new RequestFailure(500);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(["entries", "revisions", "receipts"], "readwrite");
    let reason: RequestFailure | undefined;
    const abort = (status: number) => { reason = new RequestFailure(status); tx.abort(); };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(reason ?? tx.error);
    tx.onabort = () => reject(reason ?? tx.error ?? new RequestFailure(409));
    const entries = tx.objectStore("entries");
    const receipts = tx.objectStore("receipts");
    const check = receipts.get(request);
    check.onsuccess = () => {
      const prior = check.result as Receipt | undefined;
      if (prior !== undefined) {
        if (prior !== payload) abort(409);
        return;
      }
      receipts.put(payload, request);
      const read = entries.get(item.id);
      read.onsuccess = () => {
        const old = read.result as Entry | undefined;
        const now = new Date().toISOString();
        const review = isReview(item.kind);
        if (item.version === 0) {
          if (old) return abort(409);
          entries.put({
            id: item.id, day: item.day, kind: item.kind, title: item.title, mood: item.mood,
            body: [...item.body], archived: item.archived, timeline: item.timeline,
            created: now, edited: now, version: 1,
            evidence: review && item.kind !== "Morning" ? captured : null,
          } satisfies Entry);
          return;
        }
        if (!old || old.version !== item.version || old.day !== item.day || old.kind !== item.kind)
          return abort(409);
        const revision = tx.objectStore("revisions");
        revision.put(old);
        entries.put({
          ...old, title: item.title, mood: item.mood, body: [...item.body],
          archived: item.archived, timeline: item.timeline, edited: now, version: item.version + 1,
          evidence: review && item.kind !== "Morning" ? (item.capture ? captured : old.evidence) : null,
        } satisfies Entry);
      };
    };
  });
}

export async function localJournal(input: JournalRequest): Promise<JournalResult> {
  let parsed: JournalRequest;
  try { parsed = journalRequest.parse(input); } catch { throw new RequestFailure(400); }
  const { query, change } = parsed;
  const db = await journalDb();
  try {
    if (change) {
      const needs = isReview(change.item.kind) && change.item.kind !== "Morning" &&
        (change.item.version === 0 || change.item.capture);
      const captured = needs ? await rawEvidence(change.item.day, change.item.kind as Period) : null;
      await save(db, change, captured);
    }
    return await read(db, query);
  } finally { db.close(); }
}
