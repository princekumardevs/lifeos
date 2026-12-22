"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { ist, task, late, type Task } from "../lib/tasks";
import { localData } from "../lib/local";
export default function Planner({ local }: { local: boolean }) {
  const [items, set] = useState<Task[]>([]),
    [view, tab] = useState("Today"),
    [clock, tick] = useState<Date | null>(null),
    [message, msg] = useState(""),
    [logged, login] = useState(true),
    [draft, edit] = useState<Task | null>(null),
    [busy, lock] = useState(false);
  const retry = useRef({ key: "", request: "" });
  const load = useCallback(async () => {
    try {
      if (local) set(await localData());
      else {
        const r = await fetch("/api/tasks", { cache: "no-store" });
        if (r.status === 401) {
          login(false);
          set([]);
          return;
        }
        if (!r.ok) throw Error();
        set(await r.json());
      }
    } catch {
      msg("Unable to refresh. Check your connection and reload.");
    }
  }, [local]);
  useEffect(() => {
    function refresh() {
      tick(new Date());
      void load();
    }
    const id = setTimeout(refresh, 0),
      timer = setInterval(() => tick(new Date()), 15000);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(id);
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [load]);
  async function save(t: Task) {
    if (!task.safeParse(t).success) {
      msg("Check the title and include a date for each time.");
      return;
    }
    lock(true);
    msg("");
    try {
      const key = JSON.stringify(t);
      if (retry.current.key !== key)
        retry.current = { key, request: crypto.randomUUID() };
      const request = retry.current.request;
      if (local) set(await localData(t, request));
      else {
        const res = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ request, item: t }),
        });
        if (!res.ok)
          throw Error(res.status === 409 ? "Conflict" : "Save failed");
        await load();
      }
      edit(null);
    } catch (e) {
      msg(
        e instanceof Error && e.message === "Conflict"
          ? "Another edit was saved. Cancel and reopen the task."
          : "Save not confirmed. Please retry.",
      );
      await load();
    } finally {
      lock(false);
    }
  }
  if (!logged)
    return (
      <main>
        <h1>LifeOS</h1>
        <p>Private workspace · Authorized owner only</p>
        <form method="post" action="/auth">
          <button className="solid">Continue with Google</button>
        </form>
      </main>
    );
  if (!clock) return <main>Opening LifeOS…</main>;
  const today = ist(clock);
  const rows = items
    .filter(
      (x) =>
        view === "All" ||
        (view === "Inbox"
          ? !x.planned
          : x.planned === today || (!x.done && x.cutoff && x.cutoff <= today)),
    )
    .sort(
      (a, b) =>
        Number(a.done) - Number(b.done) ||
        (a.cutoff || "z").localeCompare(b.cutoff || "z") ||
        (a.time || "z").localeCompare(b.time || "z"),
    );
  return (
    <main>
      <header>
        <strong>◩ LifeOS</strong>
        {local ? (
          <small>Local preview · This browser only</small>
        ) : (
          <form method="post" action="/auth">
            <button name="logout">Sign out</button>
          </form>
        )}
      </header>
      <nav>
        {["Today", "Inbox", "All"].map((k) => (
          <button key={k} aria-pressed={k === view} onClick={() => tab(k)}>
            {k}
          </button>
        ))}
      </nav>
      <small>
        {clock.toLocaleDateString("en-IN", {
          timeZone: "Asia/Kolkata",
          weekday: "long",
          day: "numeric",
          month: "long",
        })}{" "}
        · IST
      </small>
      <header>
        <h1>{view}</h1>
        <button
          className="solid"
          disabled={!!draft || busy}
          onClick={() => {
            msg("");
            edit({
              id: crypto.randomUUID(),
              title: "",
              done: false,
              planned: view === "Today" ? today : null,
              time: null,
              cutoff: null,
              deadline: null,
              version: 0,
            });
          }}
        >
          ＋ Add task
        </button>
      </header>
      {draft && (
        <form
          className="editor"
          key={draft.id}
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const field = (k: string) => String(f.get(k) || "").trim() || null;
            void save({
              ...draft,
              title: field("title") || "",
              planned: field("planned"),
              time: field("time"),
              cutoff: field("cutoff"),
              deadline: field("deadline"),
            });
          }}
        >
          <label>
            Task
            <input
              required
              maxLength={120}
              name="title"
              defaultValue={draft.title}
            />
          </label>
          <div className="fields">
            {(["planned", "time", "cutoff", "deadline"] as const).map(
              (k, i) => (
                <label key={k}>
                  {
                    [
                      "Plan date",
                      "Plan time",
                      "Deadline date",
                      "Deadline time",
                    ][i]
                  }
                  <input
                    name={k}
                    type={i % 2 ? "time" : "date"}
                    defaultValue={draft[k] || ""}
                  />
                </label>
              ),
            )}
          </div>
          <button className="solid" disabled={busy}>
            Save
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              edit(null);
              msg("");
            }}
          >
            Cancel
          </button>
        </form>
      )}
      {message && <p role="alert">{message}</p>}
      {!rows.length && !draft && (
        <p>
          {view === "Today"
            ? "Your day is clear. Add a task or review your inbox."
            : "No tasks here yet."}
        </p>
      )}
      {rows.map((x) => (
        <article key={x.id}>
          <button
            aria-label={"Toggle " + x.title}
            aria-pressed={x.done}
            disabled={busy || !!draft}
            onClick={() => save({ ...x, done: !x.done })}
          >
            {x.done ? "✓" : "○"}
          </button>
          <button
            className="entry"
            disabled={busy || !!draft}
            onClick={() => {
              msg("");
              edit(x);
            }}
          >
            {x.done ? <s>{x.title}</s> : x.title}
            <small>
              {x.planned || "Inbox"} {x.time}
              {x.cutoff &&
                " · " +
                  (late(x, clock) ? "Overdue · " : "") +
                  "Due " +
                  x.cutoff +
                  " " +
                  (x.deadline || "Time unknown")}
            </small>
          </button>
        </article>
      ))}
      <footer>Tap a task to edit · Deadlines do not send alerts yet</footer>
    </main>
  );
}
