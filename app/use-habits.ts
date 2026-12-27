import { useCallback, useEffect, useRef, useState } from "react";
import { RequestFailure } from "../lib/access";
import { habitSnapshot, type HabitItem, type HabitRequest, type HabitSnapshot } from "../lib/habits";
import { localHabits } from "../lib/local-habits";
import { ist } from "../lib/tasks";

async function cloudHabits(body: HabitRequest, signal: AbortSignal) {
  const response = await fetch("/api/habits", {
    method: "POST", cache: "no-store", signal,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new RequestFailure(response.status, response.headers.get("X-LifeOS-Error") === "origin");
  return response.json();
}

export function useHabits(local: boolean, today: string, visible: boolean, loseAccess: (code: 401 | 403) => void) {
  const [selected, select] = useState<string | null>(null);
  const [detail, inspect] = useState<string | null>(null);
  const day = selected ?? today;
  const [snapshot, setSnapshot] = useState<HabitSnapshot>();
  const [synced, setSynced] = useState<number>();
  const [busy, setBusy] = useState<"saving" | "reading">();
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [conflict, setConflict] = useState(false);
  const active = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const afterSave = useRef<(() => void) | undefined>(undefined);
  const pending = useRef<HabitRequest["change"]>(undefined);

  const run = useCallback(async function request(item?: HabitItem): Promise<boolean> {
    if (writing.current || !visible) return false;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    writing.current = !!item;
    setBusy(item ? "saving" : "reading");
    setError("");
    if (item) {
      setSaveError("");
      setConflict(false);
      if (JSON.stringify(pending.current?.item) !== JSON.stringify(item))
        pending.current = { request: crypto.randomUUID(), item };
    }
    const body = { day, detail, change: item ? pending.current : undefined };
    try {
      const raw = local ? await localHabits(body) : await cloudHabits(body, controller.signal);
      if (controller.signal.aborted) return false;
      const result = habitSnapshot.parse(raw);
      if (result.day !== day || result.detail !== detail || (result.today !== today && result.today !== ist()))
        throw new RequestFailure(503);
      setSnapshot(result);
      setSynced(Date.now());
      if (item) pending.current = undefined;
      return true;
    } catch (e) {
      if (controller.signal.aborted) return false;
      const code = e instanceof RequestFailure ? e.status : 0;
      const origin = e instanceof RequestFailure && e.originMismatch;
      if (code === 401 || (code === 403 && !origin)) {
        pending.current = undefined;
        loseAccess(code);
      } else if (item) {
        setConflict(code === 409);
        setSaveError(code === 409 ? "Habit changed. Close and review the latest version before reapplying."
          : origin ? "Save blocked. Check the configured LifeOS address."
          : code === 400 ? "Check the habit, date and value."
          : "Habit save not confirmed. Check your connection or browser storage.");
        if (code === 409) {
          writing.current = false;
          void request();
        }
      } else setError("Couldn’t refresh habits. Check your connection or browser storage.");
      return false;
    } finally {
      if (active.current === controller) {
        active.current = null;
        writing.current = false;
        setBusy(undefined);
        const next = afterSave.current;
        afterSave.current = undefined;
        if (!controller.signal.aborted) next?.();
      }
    }
  }, [day, today, detail, local, loseAccess, visible]);

  useEffect(() => {
    if (!visible) return;
    let lastFocus = Date.now();
    const resume = () => {
      if (document.hidden || active.current || Date.now() - lastFocus < 3000) return;
      lastFocus = Date.now();
      void run();
    };
    // A day rollover can arrive while yesterday's save is still in flight.
    const timer = setTimeout(() => {
      if (writing.current) afterSave.current = run;
      else void run();
    }, 0);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearTimeout(timer);
      if (!writing.current) active.current?.abort();
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [run, visible]);
  useEffect(() => () => {
    active.current?.abort();
    pending.current = undefined;
  }, []);
  const data = snapshot?.day === day && snapshot.detail === detail && snapshot.today === today ? snapshot : undefined;
  return {
    data, day, detail, today, error, saveError, conflict, synced, busy,
    saving: busy === "saving", save: run, refresh: () => run(),
    retry: () => pending.current && run(pending.current.item),
    dismiss() {
      pending.current = undefined;
      setSaveError("");
      setConflict(false);
    },
    select, inspect,
  };
}
export type HabitState = ReturnType<typeof useHabits>;
