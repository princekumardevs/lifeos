import { RequestFailure } from "./access.ts";
import { historyPage, ist, snapshot, type Change, type Cursor, type Query, type Snapshot } from "./tasks.ts";

export type SyncState = {
  phase: "loading" | "ready" | "empty" | "refreshing" | "failed" | "stale" | "signedOut" | "forbidden";
  save: "idle" | "saving" | "failed" | "conflict";
  data: Snapshot | null;
  query?: Query;
  syncedAt: number | null;
  error: string;
  saveError: string;
};

export const initialState: SyncState = {
  phase: "loading", save: "idle", data: null, query: undefined, syncedAt: null, error: "", saveError: "",
};

type Transport = (signal: AbortSignal, change: Change | undefined, before: Cursor | undefined, query: Query) => Promise<unknown>;

export const cloudData: Transport = async (signal, change, before, query) => {
  // Keep private search terms out of URLs, browser history and access logs.
  const response = await fetch("/api/tasks", {
    signal, cache: "no-store",
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...change, query, before }),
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
  if (status === 422) return "Edit this linked deadline in Career.";
  return "Check your connection or browser storage.";
}

export function createSync(request: Transport, notify: (s: SyncState) => void) {
  let state = initialState;
  let active: AbortController | undefined;
  let pending: Change | undefined;
  let lastFocus = -Infinity;
  let reconnectPending = false;
  let disposed = false;
  let options: Partial<Query> = {};

  function update(patch: Partial<SyncState>) {
    state = { ...state, ...patch };
    notify(state);
  }

  function loseAccess(status: 401 | 403) {
    active?.abort();
    active = undefined;
    pending = undefined;
    reconnectPending = false;
    options = {};
    update({ ...initialState, phase: status === 401 ? "signedOut" : "forbidden" });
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
    const started = ist();
    const query: Query = { day: started, ...options };
    try {
      const result = await request(controller.signal, change, before, query);
      if (active !== controller) return false;
      const data = before && state.data
        ? appendHistory(state.data, result) : snapshot.parse(result);
      if (!before && (data.daily?.day !== query.day || (query.activity && data.history?.id !== query.activity)))
        throw new RequestFailure(503);
      if (change) pending = undefined;
      update({
        phase: data.active.length || data.completed.length ? "ready" : "empty",
        data, query, syncedAt: before ? state.syncedAt : Date.now(),
        ...(change && { save: "idle" }),
      });
      return true;
    } catch (e) {
      if (active !== controller) return false;
      const status = e instanceof RequestFailure ? e.status : 0;
      const originMismatch = e instanceof RequestFailure && e.originMismatch;
      if (status === 401 || (status === 403 && !originMismatch)) {
        loseAccess(status);
      } else if (change) {
        const conflict = status === 409;
        update({
          phase: "stale", save: conflict ? "conflict" : "failed",
          saveError: conflict && "task_id" in change.item ? "Focus has changed. Review today's selections and try again." : conflict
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
      if (active === controller) {
        active = undefined;
        if (reconnectPending || (state.data && started !== ist() && !options.day)) {
          reconnectPending = false;
          void run();
        }
      }
    }
  }

  return {
    loseAccess,
    refresh: () => run(),
    reconnect() {
      if (state.save === "saving") reconnectPending = true;
      else return run();
    },
    select(next: Partial<Query>) {
      if (state.save === "saving") return;
      options = next;
      return run();
    },
    history(id?: string) {
      options = { ...options, activity: id };
      if (id) return run();
    },
    // A history-only read cannot establish freshness of the active list.
    more: () => state.data?.next && state.phase === "ready" && !active
      ? run(undefined, state.data.next) : undefined,
    focus() {
      const now = Date.now();
      if (active || now - lastFocus < 3000) return;
      lastFocus = now;
      return run();
    },
    save(item: Change["item"]) {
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
