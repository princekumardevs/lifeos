"use client";
import { useMemo, useState } from "react";
import { activeFor, inView, ist, late, missed, views, zone, type Task, type View } from "../lib/tasks";
import { TaskEditor } from "./task-editor";
import { usePlanner } from "./use-planner";

export default function Planner({ local, notice }: { local: boolean; notice: string }) {
  const { clock, state, controller } = usePlanner(local);
  const refresh = () => void controller.current?.refresh();
  if (state.phase === "signedOut" || state.phase === "forbidden")
    return (
      <main>
        <h1>LifeOS</h1>
        <p>{notice || (state.phase === "forbidden" ? "This account is not authorized." : "Private workspace · Authorized owner only")}</p>
        <form method="post" action="/auth">
          <button className="solid">Continue with Google</button>
          <button type="button" onClick={refresh}>Retry</button>
        </form>
      </main>
    );
  if (!state.data || !clock)
    return (
      <main>
        {state.phase === "failed" ? (
          <>
            <p role="alert">{state.error}</p>
            <button onClick={refresh}>Retry</button>
          </>
        ) : <p role="status">Opening LifeOS…</p>}
      </main>
    );
  // Unmount the entire private workspace (including drafts) on access loss.
  return <Workspace local={local} clock={clock} state={state} controller={controller}
    data={state.data} />;
}

type PlannerState = ReturnType<typeof usePlanner>;
function Workspace({ local, clock, state, controller, data }: PlannerState & {
  local: boolean;
  clock: Date;
  data: NonNullable<PlannerState["state"]["data"]>;
}) {
  const [view, setView] = useState<View>("Today");
  const [draft, edit] = useState<Task | null>(null);
  const saving = state.save === "saving";
  const refreshing = state.phase === "refreshing";
  const today = ist(clock);
  const rows = useMemo(() => activeFor(data.active, view, today), [data.active, view, today]);
  const completed = data.completed.filter((t) => inView(t, view, today));
  function open(item: Task | null) {
    controller.current?.dismiss();
    edit(item);
  }
  function row(x: Task) {
    return (
      <article key={x.id}>
        <button aria-label={"Toggle " + x.title} aria-pressed={x.done}
          disabled={saving || !!draft}
          onClick={() => void controller.current?.save({ ...x, done: !x.done })}>
          {x.done ? "✓" : "○"}
        </button>
        <button className="entry" disabled={saving || !!draft} onClick={() => open(x)}>
          {x.done ? <s>{x.title}</s> : x.title}
          <small>
            {missed(x, today) && "Missed plan · "}
            {x.planned || "Inbox"} {x.time}
            {x.cutoff && ` · ${late(x, clock) ? "Overdue · " : ""}Due ${x.cutoff}${x.deadline ? " " + x.deadline : ""}`}
          </small>
        </button>
      </article>
    );
  }
  return (
    <main>
      <header>
        <strong>◩ LifeOS</strong>
        {local ? <small>Local preview · This browser only</small> : (
          <form method="post" action="/auth">
            <button name="logout" disabled={saving}>Sign out</button>
          </form>
        )}
      </header>
      <nav>
        {views.map((k) => (
          <button key={k} aria-pressed={k === view} onClick={() => setView(k)}>{k}</button>
        ))}
      </nav>
      <small>
        {clock.toLocaleDateString("en-IN", {
          timeZone: zone, weekday: "long", day: "numeric", month: "long",
        })} · IST
      </small>
      <header>
        <h1>{view}</h1>
        <button className="solid" disabled={!!draft || saving} onClick={() => open({
          id: crypto.randomUUID(), title: "", done: false,
          planned: view === "Today" ? today : null, time: null,
          cutoff: null, deadline: null, version: 0,
        })}>＋ Add task</button>
      </header>
      <header>
        <small role="status">
          {saving ? "Saving…" : refreshing ? "Refreshing…" : <>
            {state.phase === "stale" && "May be out of date · "}
            {state.syncedAt !== null && `Last sync ${new Date(state.syncedAt).toLocaleString("en-IN", {
              timeZone: zone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit",
            })} IST`}
          </>}
        </small>
        <button disabled={refreshing} onClick={() => void controller.current?.refresh()}>
          {state.error ? "Retry" : "Refresh"}
        </button>
      </header>
      {state.error && <p role="alert">{state.error}</p>}
      {draft && <TaskEditor key={draft.id} item={draft} saving={saving}
        failed={state.save === "failed"} cancel={() => open(null)}
        save={async (item) => {
          if (await controller.current?.save(item)) edit(null);
        }} />}
      {state.saveError && <p role="alert">
        {state.saveError}
        {draft && state.save === "conflict" && " Copy your edits, then cancel and reopen the task."}
        {!draft && state.save === "failed" && <button onClick={() => void controller.current?.retry()}>Retry save</button>}
        {!draft && <button onClick={() => controller.current?.dismiss()}>Dismiss</button>}
      </p>}
      {!rows.length && !draft && (state.phase === "ready" || state.phase === "empty") && (
        <p>{view === "Today" ? "Your day is clear. Add a task or review your inbox." : "No active tasks here."}</p>
      )}
      {rows.map(row)}
      {completed.length > 0 && (
        <section>
          <h2>{view === "All" ? "Completed" : "Recently completed"}</h2>
          {completed.map(row)}
        </section>
      )}
      {data.next && (view === "All"
        ? <button disabled={state.phase !== "ready"} onClick={() => void controller.current?.more()}>Load older completed tasks</button>
        : <small>See All for older completed tasks.</small>)}
      <footer>Tap a task to edit · Deadlines do not send alerts yet</footer>
    </main>
  );
}
