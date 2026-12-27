"use client";
import { useCallback, useMemo, useState } from "react";
import {
  CalendarDays, CircleAlert, CircleCheck, CircleUserRound, Inbox, ListChecks, LoaderCircle,
  LogOut, Monitor, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Sun,
} from "lucide-react";
import { activeFor, inView, ist, views, zone, type Task, type View } from "../lib/tasks";
import type { SyncState } from "../lib/sync";
import { AccessScreen, Brand, ThemeSwitch } from "./identity";
import { TaskEditor } from "./task-editor";
import { TaskList } from "./task-list";
import { usePlanner } from "./use-planner";

export default function Planner({ local, notice }: { local: boolean; notice: string }) {
  const { clock, state, controller } = usePlanner(local);
  const refresh = () => void controller.current?.refresh();
  if (state.phase === "signedOut" || state.phase === "forbidden") {
    const denied = state.phase === "forbidden";
    return (
      <AccessScreen>
        <h1>{denied ? "Access denied" : "Sign in to LifeOS"}</h1>
        <p role={notice || denied ? "alert" : undefined}>
          {notice || (denied ? "This account is not authorized. Choose the owner’s Google account."
            : "This workspace is private. Use the owner’s Google account to continue.")}
        </p>
        <form method="post" action="/auth">
          <button className="solid">Continue with Google</button>
          <button type="button" onClick={refresh}><RefreshCw />Retry</button>
        </form>
      </AccessScreen>
    );
  }
  if (!state.data || !clock)
    return (
      <AccessScreen>
        {state.phase === "failed" ? (
          <>
            <h1>Couldn’t load tasks</h1>
            <p role="alert">{state.error}</p>
            <button className="solid" onClick={refresh}><RefreshCw />Retry</button>
          </>
        ) : <p className="opening" role="status"><LoaderCircle className="spin" />Opening LifeOS…</p>}
      </AccessScreen>
    );
  // Unmount the entire private workspace (including drafts) on access loss.
  return <Workspace local={local} clock={clock} state={state} controller={controller} data={state.data} />;
}

const names = { Today: "Today", Inbox: "Inbox", All: "All tasks" };
const icons = { Today: Sun, Inbox, All: ListChecks };
const empty = {
  Today: "Your day is clear. Add a task or review your inbox.",
  Inbox: "No unplanned tasks. Add a task without a plan date to keep it here.",
  All: "No active tasks. Add a task to get started.",
};

function SyncStatus({ state }: { state: SyncState }) {
  const last = state.syncedAt !== null && new Date(state.syncedAt).toLocaleString("en-IN", {
    timeZone: zone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  return (
    <span className="sync-status" role="status">
      {state.save === "saving" ? "Saving…" : state.phase === "refreshing" ? "Refreshing…" : <>
        {state.phase === "stale" && "May be out of date · "}
        {last && <>Last sync <span>{last} IST</span></>}
      </>}
    </span>
  );
}

type PlannerState = ReturnType<typeof usePlanner>;
function Workspace({ local, clock, state, controller: controllerRef, data }: PlannerState & {
  local: boolean;
  clock: Date;
  data: NonNullable<SyncState["data"]>;
}) {
  const [view, setView] = useState<View>("Today");
  const [collapsed, setCollapsed] = useState(false);
  const [draft, edit] = useState<Task | null>(null);
  // A modal already makes the shell inert. Keep its invoker focusable on close.
  const saving = state.save === "saving" && !draft;
  const refreshing = state.phase === "refreshing";
  const today = ist(clock);
  const rows = useMemo(() => activeFor(data.active, view, today), [data.active, view, today]);
  const completed = useMemo(() => data.completed.filter((t) => inView(t, view, today)), [data.completed, view, today]);
  const counts = useMemo(() => ({
    Today: data.active.filter((t) => inView(t, "Today", today)).length,
    Inbox: data.active.filter((t) => inView(t, "Inbox", today)).length,
    All: data.active.length,
  }), [data.active, today]);

  const open = useCallback((item: Task | null) => {
    controllerRef.current?.dismiss();
    edit(item);
  }, [controllerRef]);
  const toggle = useCallback((item: Task) => {
    void controllerRef.current?.save({ ...item, done: !item.done });
  }, [controllerRef]);
  function select(next: View) {
    setView(next);
    window.scrollTo(0, 0);
  }
  const refresh = () => void controllerRef.current?.refresh();
  const collapse = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const EmptyIcon = icons[view];
  return (
    <div className="workspace" data-collapsed={collapsed}>
      <a href="#tasks" className="skip">Skip to tasks</a>
      <header className="shell">
        <div className="identity">
          <Brand />
          {local && <small>Local preview</small>}
          <button className="sidebar-toggle" onClick={() => setCollapsed(!collapsed)}
            aria-label={collapse} title={collapse}>
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </button>
        </div>
        <nav aria-label="Task views">
          {views.map((key) => {
            const Icon = icons[key];
            return (
              <button key={key} aria-pressed={key === view} title={names[key]}
                onClick={() => select(key)}>
                <Icon /><span>{names[key]}</span>
                <span className="nav-count" aria-hidden="true">{counts[key]}</span>
              </button>
            );
          })}
        </nav>
        <div className="sync">
          <SyncStatus state={state} />
          <button aria-label="Refresh" title="Refresh" disabled={refreshing} onClick={refresh}>
            <RefreshCw className={refreshing ? "spin" : ""} />
          </button>
        </div>
        <ThemeSwitch />
        {local ? (
          <div className="preview" title="Local preview · This browser only">
            <Monitor /><span>Local preview<small>This browser only</small></span>
          </div>
        ) : (
          <div className="account">
            <button popoverTarget="owner-menu" aria-label="Owner account" title="Owner account">
              <CircleUserRound /><span>Owner account</span>
            </button>
            <form popover="auto" id="owner-menu" method="post" action="/auth">
              <button name="logout" disabled={saving}><LogOut />Sign out</button>
            </form>
          </div>
        )}
      </header>
      <main id="tasks" tabIndex={-1}>
        <div className="page-head">
          <div>
            <h1>{names[view]}</h1>
            <p className="overview">
              <span><CalendarDays />{clock.toLocaleDateString("en-IN", {
                timeZone: zone, weekday: "long", day: "numeric", month: "long", year: "numeric",
              })}</span>
              <span>{rows.length} open {rows.length === 1 ? "task" : "tasks"}</span>
            </p>
          </div>
          <button className="solid add-task" disabled={saving} aria-label="Add task"
            onClick={() => open({
              id: crypto.randomUUID(), title: "", done: false,
              planned: view === "Today" ? today : null, time: null,
              cutoff: null, deadline: null, version: 0,
            })}>
            <Plus /><span>Add task</span>
          </button>
        </div>
        {state.error && <div role="alert" className="notice">
          <CircleAlert /><span>{state.error}</span><button onClick={refresh}>Retry</button>
        </div>}
        {!draft && state.saveError && <div role="alert" className="notice">
          <CircleAlert /><span>{state.saveError}</span>
          {state.save === "failed" && <button onClick={() => void controllerRef.current?.retry()}>Retry save</button>}
          <button onClick={() => controllerRef.current?.dismiss()}>Dismiss</button>
        </div>}
        {!rows.length && (state.phase === "ready" || state.phase === "empty") && (
          <div className="empty">
            {view === "Today" ? <CircleCheck /> : <EmptyIcon />}
            <p>{empty[view]}</p>
          </div>
        )}
        <TaskList view={view} clock={clock} rows={rows} completed={completed} saving={saving}
          edit={open} toggle={toggle} />
        {data.next && (view === "All"
          ? <button className="secondary more" disabled={state.phase !== "ready"}
              onClick={() => void controllerRef.current?.more()}>Load older completed tasks</button>
          : <button className="more" onClick={() => select("All")}>See All tasks for older completions</button>)}
      </main>
      {draft && <TaskEditor key={draft.id} item={draft} state={state} cancel={() => open(null)}
        save={async (item) => {
          if (await controllerRef.current?.save(item)) edit(null);
        }} />}
    </div>
  );
}
