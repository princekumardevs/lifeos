import { RequestFailure } from "./access.ts";
import { historyPage, snapshot, type Change, type Cursor, type Snapshot, type Task } from "./tasks.ts";

export type SyncState = {
  phase: "loading" | "ready" | "empty" | "refreshing" | "failed" | "stale" | "signedOut" | "forbidden";
  save: "idle" | "saving" | "failed" | "conflict";
  data: Snapshot | null;
  syncedAt: number | null;
  error: string;
  saveError: string;
};

export const initialState: SyncState = {
  phase: "loading", save: "idle", data: null, syncedAt: null, error: "", saveError: "",
};

type Transport = (signal: AbortSignal, change?: Change, before?: Cursor) => Promise<unknown>;

export const cloudData: Transport = async (signal, change, before) => {
  const url = "/api/tasks" + (before ? "?" + new URLSearchParams(before) : "");
  const response = await fetch(url, {
    signal, cache: "no-store",
    ...(change && {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
    }),
  });
  if (!response.ok)
    throw new RequestFailure(response.status, response.headers.get("X-LifeOS-Error") === "origin");
  return response.json();
};

function appendHistory(current: Snapshot, result: unknown): Snapshot {
  const page = historyPage.parse(result);
  const seen = new Set([...current.active, ...current.completed].map((t) => t.id));
  const added = page.completed.filter((t) => !seen.has(t.id));
  return { ...current, completed: current.completed.concat(added), next: page.next };
}

function reason(status: number) {
  if (status === 503) return "Service temporarily unavailable.";
  if (status === 500) return "LifeOS could not process the request.";
  if (status === 400) return "Check the task details.";
  return "Check your connection or browser storage.";
}

export function createSync(request: Transport, notify: (s: SyncState) => void) {
  let state = initialState;
  let active: AbortController | undefined;
  let pending: Change | undefined;
  let lastFocus = -Infinity;
  let disposed = false;

  function update(patch: Partial<SyncState>) {
    state = { ...state, ...patch };
    notify(state);
  }

  async function run(change?: Change, before?: Cursor) {
    if (disposed || state.save === "saving") return false;
    // Cancellation saves work; identity also protects against transports
    // (including IndexedDB) that cannot cancel an already dispatched read.
    active?.abort();
    const controller = new AbortController();
    active = controller;
    update({
      phase: state.data ? "refreshing" : "loading", error: "",
      ...(change && { save: "saving", saveError: "" }),
    });
    try {
      const result = await request(controller.signal, change, before);
      if (active !== controller) return false;
      const data = before && state.data
        ? appendHistory(state.data, result) : snapshot.parse(result);
      if (change) pending = undefined;
      update({
        phase: data.active.length || data.completed.length ? "ready" : "empty",
        data, syncedAt: before ? state.syncedAt : Date.now(),
        ...(change && { save: "idle" }),
      });
      return true;
    } catch (e) {
      if (active !== controller) return false;
      const status = e instanceof RequestFailure ? e.status : 0;
      const originMismatch = change && e instanceof RequestFailure && e.originMismatch;
      if (status === 401 || (status === 403 && !originMismatch)) {
        pending = undefined;
        update({ ...initialState, phase: status === 401 ? "signedOut" : "forbidden" });
      } else if (change) {
        const conflict = status === 409;
        update({
          phase: "stale", save: conflict ? "conflict" : "failed",
          saveError: conflict
            ? "Another edit was saved. Review the latest task before reapplying your changes."
            : originMismatch
              ? "Save blocked. Check that you are using the configured LifeOS address."
              : `Save not confirmed. ${reason(status)}`,
        });
        if (conflict) await run();
      } else {
        update({
          phase: state.data ? "stale" : "failed",
          error: `${before ? "Unable to load older tasks." : "Unable to refresh."} ${reason(status)}`,
        });
      }
      return false;
    } finally {
      if (active === controller) active = undefined;
    }
  }

  return {
    refresh: () => run(),
    // A history-only read cannot establish freshness of the active list.
    more: () => state.data?.next && state.phase === "ready" && !active
      ? run(undefined, state.data.next) : undefined,
    focus() {
      const now = Date.now();
      if (active || now - lastFocus < 3000) return;
      lastFocus = now;
      return run();
    },
    save(item: Task) {
      if (!state.data || disposed || state.save === "saving") return Promise.resolve(false);
      if (!pending || JSON.stringify(pending.item) !== JSON.stringify(item))
        pending = { request: crypto.randomUUID(), item };
      return run(pending);
    },
    retry: () => pending && state.save === "failed" ? run(pending) : undefined,
    dismiss() {
      if (state.save === "saving") return;
      pending = undefined;
      update({ save: "idle", saveError: "" });
    },
    dispose() {
      disposed = true;
      active?.abort();
      active = undefined;
      pending = undefined;
      state = initialState;
    },
  };
}
