import { useCallback, useEffect, useRef, useState } from "react";
import { RequestFailure } from "../lib/access";

export async function cloudModule(path: "/api/habits" | "/api/goals" | "/api/journal" | "/api/career", body: unknown, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(path, {
    method: "POST", cache: "no-store", signal,
    headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  if (!response.ok) throw new RequestFailure(response.status, response.headers.get("X-LifeOS-Error") === "origin");
  return response.json();
}

export function useModule<Item, Snapshot>(
  name: "Habit" | "Goal" | "Journal" | "Career", visible: boolean, loseAccess: (code: 401 | 403) => void,
  load: (change: { request: string; item: Item } | undefined, signal: AbortSignal) => Promise<Snapshot>,
) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [synced, setSynced] = useState<number>();
  const [busy, setBusy] = useState<"saving" | "reading">();
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [conflict, setConflict] = useState(false);
  const active = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const afterSave = useRef<(() => void) | undefined>(undefined);
  const pending = useRef<{ request: string; item: Item } | undefined>(undefined);

  const run = useCallback(async function request(item?: Item): Promise<boolean> {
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
    try {
      const result = await load(item ? pending.current : undefined, controller.signal);
      if (controller.signal.aborted) return false;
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
        setSaveError(code === 409 ? `${name} changed. Close and review the latest version before reapplying.`
          : origin ? "Save blocked. Check the configured LifeOS address."
          : code === 400 ? (name === "Journal"
            ? "Check the journal date, type and text." : `Check the ${name.toLowerCase()}, date and value.`)
          : `${name} save not confirmed. Check your connection or browser storage.`);
        if (code === 409) {
          writing.current = false;
          void request();
        }
      } else setError(`Couldn’t refresh ${name === "Journal" || name === "Career" ? name.toLowerCase() : `${name.toLowerCase()}s`}. Check your connection or browser storage.`);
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
  }, [name, load, loseAccess, visible]);

  useEffect(() => {
    if (!visible) return;
    let lastFocus = Date.now();
    const resume = () => {
      if (document.hidden || active.current || Date.now() - lastFocus < 3000) return;
      lastFocus = Date.now();
      void run();
    };
    // A day rollover can arrive while yesterday's save is still in flight.
    function refresh() {
      if (writing.current) afterSave.current = run;
      else void run();
    }
    const timer = setTimeout(refresh, 0);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", refresh);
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
  return {
    snapshot, error, saveError, conflict, synced, busy,
    saving: busy === "saving", save: run, refresh: () => run(),
    retry: () => pending.current && run(pending.current.item),
    dismiss() {
      pending.current = undefined;
      setSaveError("");
      setConflict(false);
    },
  };
}
