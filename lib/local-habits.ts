import { RequestFailure } from "./access.ts";
import { accepts, habitRequest, period, scheduled, streaks,
  type Habit, type HabitItem, type HabitLog, type HabitRequest, type HabitSnapshot } from "./habits.ts";
import { ist, shift } from "./tasks.ts";

function write(tx: IDBTransaction, item: HabitItem, today: string) {
  const habits = tx.objectStore("habits"), logs = tx.objectStore("logs");
  const { id, version } = item;
  const read = habits.get(id);
  read.onsuccess = () => {
    const h: Habit | undefined = read.result;
    if (item.action === "log") {
      const { day, value, result } = item;
      if (!h || day > today || !scheduled(h, day) || !accepts(h, item)) return tx.abort();
      const old = logs.get([id, day]);
      old.onsuccess = () => {
        const previous: HabitLog | undefined = old.result;
        if ((previous?.version ?? 0) !== version) return tx.abort();
        if (previous || day < today) tx.objectStore("corrections").add({
          id, day, version, value: previous?.value ?? null, result: previous?.result ?? "unlogged",
          corrected: new Date().toISOString(),
        });
        logs.put({ id, day, value, result, version: version + 1 });
      };
      return;
    }
    if ((h?.version ?? 0) !== version || h?.retired) return tx.abort();
    const tomorrow = shift(today, 1);
    if (item.action === "retire") {
      if (!h) return tx.abort();
      habits.put({ ...h, version: version + 1, retired: tomorrow });
      return;
    }
    const { start, kind, name, description, position, routine, rule } = item;
    if (h ? h.start !== start || h.kind !== kind : start < today) return tx.abort();
    const effective = h && start < tomorrow ? tomorrow : start;
    const rules = h?.rules ?? [];
    const latest = rules.at(-1);
    if (!latest || latest.target !== rule.target || latest.unit !== rule.unit || String(latest.days) !== String(rule.days)) {
      if (latest?.effective === effective) rules.pop();
      rules.push({ ...rule, effective });
    }
    habits.put({ id, name, description, position, routine, kind, start, version: version + 1, retired: null, rules });
  };
}

// A separate database keeps existing preview versions and blocked upgrades independent.
export async function localHabits(input: HabitRequest): Promise<HabitSnapshot> {
  const { day, detail, change } = habitRequest.parse(input);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const conn = indexedDB.open("lifeos-habits", 1);
    conn.onupgradeneeded = () => {
      const db = conn.result;
      db.createObjectStore("habits", { keyPath: "id" });
      db.createObjectStore("logs", { keyPath: ["id", "day"] }).createIndex("byDay", "day");
      db.createObjectStore("corrections", { keyPath: ["id", "day", "version"] });
      db.createObjectStore("receipts");
    };
    conn.onerror = () => reject(conn.error);
    conn.onsuccess = () => resolve(conn.result);
  });
  try {
    const today = ist();
    if (change) await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["habits", "logs", "corrections", "receipts"], "readwrite");
      tx.onabort = () => reject(tx.error ?? new RequestFailure(409));
      tx.oncomplete = () => resolve();
      const receipts = tx.objectStore("receipts");
      const check = receipts.get(change.request);
      check.onsuccess = () => {
        const payload = JSON.stringify(change.item);
        if (check.result) return check.result === payload ? undefined : tx.abort();
        receipts.add(payload, change.request);
        write(tx, change.item, today);
      };
    });
    return await new Promise<HabitSnapshot>((resolve, reject) => {
      const tx = db.transaction(["habits", "logs", "corrections"]);
      const habits = tx.objectStore("habits").getAll();
      const logs = tx.objectStore("logs");
      const list = logs.index("byDay").getAll(day);
      const history = detail && logs.getAll(IDBKeyRange.bound([detail], [detail, []]));
      const changes = detail && tx.objectStore("corrections").getAll(IDBKeyRange.bound([detail, day], [detail, day, []]));
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        const h = habits.result.find(row => row.id === detail);
        const range = new Set([...period(day), ...period(day, true)]);
        const entries: HabitLog[] = history ? history.result : [];
        resolve({ today, day, detail, habits: habits.result, corrections: changes ? changes.result.reverse() : [],
          logs: list.result.concat(entries.filter(l => l.day !== day && range.has(l.day))),
          streaks: h ? streaks(h, entries, today) : null });
      };
    });
  } finally {
    db.close();
  }
}
