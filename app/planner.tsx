"use client";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Activity, Bell, BookOpen, BriefcaseBusiness, CalendarDays, CircleAlert, CircleCheck, CircleUserRound, Inbox, ListChecks, LoaderCircle, Repeat2,
  ChevronLeft, ChevronRight, Ellipsis, LogOut, Monitor, PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Sun, Star, Target, X,
} from "lucide-react";
import { activeFor, clearFilters, dailyPlan, date, inView, ist, matches, monday, shift, views, zone, type Change, type Filters, type Task, type View } from "../lib/tasks";
import type { Period } from "../lib/reviews";
import type { SyncState } from "../lib/sync";
import { AccessScreen, Brand, ThemeSwitch } from "./identity";
import { TaskEditor } from "./task-editor";
import { TaskList } from "./task-list";
import { TaskFilters } from "./task-filters";
import { usePlanner } from "./use-planner";
import { useHabits } from "./use-habits";
import { displayDate, displayRange } from "./display-date";
import { Habits } from "./habits";
import { Goals, TodayGoals } from "./goals";
import { useGoals } from "./use-goals";
import { Journal, TodayJournal } from "./journal";
import { useJournalWorkspace } from "./use-journal-workspace";
import { Offline, UpdateNotice, useInstall } from "./pwa";
import { Reminders } from "./reminders";
import { Career, CareerFeedback, TodayCareer } from "./career";
import { useCareer } from "./use-career";
import { Health, TodayHealth } from "./health";
import { useHealth } from "./use-health";
import { agendaActions, confirmedActions } from "../lib/career";

export default function Planner({ local, notice }: { local: boolean; notice: string }) {
  const planner = usePlanner(local);
  const { clock, state, controller, offline } = planner;
  const install = useInstall(local);
  const refresh = () => void controller.current?.refresh();
  if (state.phase === "signedOut" || state.phase === "forbidden") {
    const denied = state.phase === "forbidden";
    return (
      <AccessScreen>
        <h1>{denied ? "Access denied" : "Sign in to LifeOS"}</h1>
        {planner.cleanupFailed && <p role="alert">Push removal was not confirmed. Block notifications in this browser and check Reminders on another device.</p>}
        <p role={notice || denied ? "alert" : undefined}>
          {notice || (denied ? "This account is not authorized. Choose the owner’s Google account."
            : "This workspace is private. Use the owner’s Google account to continue.")}
        </p>
        <form method="post" action="/auth">
          <button className="solid">Continue with Google</button>
          <button type="button" onClick={refresh}><RefreshCw />Retry</button>
        </form>
        {install}
        <UpdateNotice blocked={offline} />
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
            {!local && <UpdateNotice blocked={offline} />}
          </>
        ) : <p className="opening" role="status"><LoaderCircle className="spin" />Opening LifeOS…</p>}
      </AccessScreen>
    );
  // Unmount the entire private workspace (including drafts) on access loss.
  return <Offline value={offline}>
    <Workspace {...planner} local={local} clock={clock} data={state.data} install={install} />
  </Offline>;
}

type Destination = View | "Habits" | "Goals" | "Journal" | "Reminders" | "Career" | "Health";
const personal = ["Goals", "Journal", "Health", "Career"] as const;
const names = { Today: "Today", Inbox: "Inbox", Upcoming: "Upcoming", All: "All tasks", Habits: "Habits",
  Goals: "Goals", Journal: "Journal", Career: "Career", Health: "Health" };
const icons = { Today: Sun, Inbox, Upcoming: CalendarDays, All: ListChecks, Habits: Repeat2, Goals: Target, Journal: BookOpen, Reminders: Bell, Career: BriefcaseBusiness, Health: Activity };
const empty = {
  Today: "Your day is clear. Add a task or review your inbox.",
  Inbox: "No unplanned tasks. Add a task without a plan date to keep it here.",
  All: "No active tasks. Add a task to get started.",
  Upcoming: "No plans or deadlines this week. Use + beside a day to plan it.",
};

function WeekStrip({ today }: { today: string }) {
  const first = monday(today);
  return <div className="week-strip" role="group" aria-label="Current week">
    <strong>{new Date(today).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</strong>
    {Array.from("MTWTFSS", (label, i) => {
      const day = shift(first, i);
      return <time key={day} dateTime={day} aria-label={displayDate(day)} aria-current={day === today ? "date" : undefined}>
        {label}<b>{Number(day.slice(-2))}</b>
      </time>;
    })}
  </div>;
}

function MoreMenu({ children, close }: { children: React.ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="quick-actions more-menu" aria-labelledby="more-title" onCancel={close}>
    <div className="editor-head"><h2 id="more-title">More</h2>
      <button onClick={close} aria-label="Close menu"><X /></button>
    </div>
    {children}
  </dialog>;
}

function SyncStatus({ state, offline }: { state: SyncState; offline: boolean }) {
  const last = state.syncedAt !== null && new Date(state.syncedAt).toLocaleString("en-IN", {
    timeZone: zone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
  });
  return (
    <span className="sync-status" role="status">
      {offline ? "Offline" : state.save === "saving" ? "Saving…" : state.phase === "refreshing" ? "Refreshing…" : <>
        {state.phase === "stale" && "May be out of date · "}
        {last && <>Last sync <span>{last} IST</span></>}
      </>}
    </span>
  );
}

type PlannerState = ReturnType<typeof usePlanner>;
function Workspace({ local, clock, state, controller: controllerRef, data, install,
  offline, signOut, signingOut, logoutFailed }: PlannerState & {
  local: boolean;
  install: React.ReactNode;
  clock: Date;
  data: NonNullable<SyncState["data"]>;
}) {
  const [view, setView] = useState<Destination>("Today");
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderDirty, setReminderDirty] = useState(false);
  const [reminderRefresh, setReminderRefresh] = useState(0);
  const [goalId, setGoalId] = useState<string | null>(null);
  const [careerId, setCareerId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [more, setMore] = useState(false);
  const [draft, edit] = useState<Task | null>(null);
  const [weekStart, setWeekStart] = useState<string | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filters>();
  // A modal already makes the shell inert. Keep its invoker focusable on close.
  const saving = state.save === "saving" && !draft;
  const refreshing = state.phase === "refreshing";
  const today = ist(clock);
  const loseAccess = useCallback((code: 401 | 403) => controllerRef.current?.loseAccess(code), [controllerRef]);
  const showGoals = view === "Goals" || (view === "Today" && !review);
  const health = useHealth(local, !signingOut && (view === "Health" || (view === "Today" && !review)) ? view : null,
    today, offline, loseAccess);
  const taskView = view === "Today" || view === "Inbox" || view === "Upcoming" || view === "All";
  const habits = useHabits(local, today, view === "Habits" || showGoals, view === "Habits", loseAccess);
  const goals = useGoals(local, today, showGoals, loseAccess);
  const journal = useJournalWorkspace(local, today, view === "Journal", loseAccess);
  const refreshTasks = useCallback(() => controllerRef.current?.refresh(), [controllerRef]);
  const career = useCareer(local, today, view === "Career" || view === "Upcoming" || (view === "Today" && !review), loseAccess, refreshTasks);
  const careerActions = useMemo(() => confirmedActions(career.snapshot?.applications ?? []), [career.snapshot]);
  const weekly = useMemo(() => {
    if (view !== "Upcoming") return { tasks: [], events: [] };
    const linked = new Map(career.snapshot?.tasks.map(t => [t.id, t]));
    const tasks = data.active.map(t => {
      const newer = linked.get(t.id);
      return newer && newer.version > t.version ? newer : t;
    }).filter(t => !t.done);
    return { tasks, events: agendaActions(careerActions, tasks) };
  }, [view, careerActions, career.snapshot, data.active]);
  const sourceTasks = useMemo(() => {
    if (view !== "Goals" && view !== "Career") return [];
    const tasks = new Map([...data.active, ...data.completed].map(t => [t.id,t]));
    for (const t of (view === "Career" ? career.snapshot : goals.data)?.tasks ?? []) {
      if ((tasks.get(t.id)?.version ?? 0) < t.version) tasks.set(t.id,t);
    }
    return [...tasks.values()];
  }, [data,goals.data,career.snapshot,view]);
  const week = weekStart ?? monday(today);
  const daily = data.daily?.day === (review ?? today) ? data.daily : undefined;
  const plan = useMemo(() => daily && dailyPlan(data.active, daily), [data.active, daily]);
  const filtered = filter && Object.entries(filter).some(([k, v]) => v && (view !== "Inbox" || k !== "plan"));
  const current = state.query?.filters === filter;
  const rows = useMemo(() => {
    if (!taskView || view === "Today") return [];
    if (view === "Upcoming") return weekly.tasks.filter(t =>
      [t.planned, t.cutoff].some(d => d && d >= week && d < shift(week, 7)));
    return activeFor(data.active, view, today).filter(t => !filter || matches(t, filter, clock));
  }, [data.active, taskView, view, today, filter, clock, week, weekly]);
  const completed = current ? data.completed : [];
  const count = view === "Today" ? plan?.open : rows.length;
  const counts: Partial<Record<Destination, number>> = useMemo(() => ({
    Today: review ? undefined : plan?.open,
    Inbox: data.active.filter((t) => inView(t, "Inbox", today)).length,
    Upcoming: data.active.filter((t) => inView(t, "Upcoming", today)).length,
    All: data.active.length,
  }), [data.active, today, plan, review]);

  const open = useCallback((item: Task | null) => {
    controllerRef.current?.dismiss();
    controllerRef.current?.history();
    edit(item);
  }, [controllerRef]);
  const save = useCallback((item: Change["item"]) => {
    void controllerRef.current?.save(item);
  }, [controllerRef]);
  function add(planned: string | null) {
    open({ id: crypto.randomUUID(), title: "", done: false, planned, time: null,
      cutoff: null, deadline: null, version: 0 });
  }
  function search(value?: Filters, target = view) {
    const next: Filters | undefined = target === "Inbox" ? { ...(value ?? clearFilters), plan: "unplanned" } : value;
    setFilter(next);
    void controllerRef.current?.select({ filters: next });
  }
  function reviewDay(day: string | null) {
    setReview(day);
    void controllerRef.current?.select(day ? { day } : {});
  }
  function select(next: Destination) {
    setMore(false);
    setGoalId(null);
    setCareerId(null);
    if (view === next && !review && next !== "Journal") return;
    if (reminderDirty && !window.confirm("Discard unsaved reminder settings?")) return;
    setReminderDirty(false);
    setView(next);
    setReview(null);
    setWeekStart(null);
    habits.select(null);
    habits.inspect(null);
    if (next === "Journal") journal.openTab("entries");
    if (review || filter || next === "Inbox") search(undefined, next);
    window.scrollTo(0, 0);
  }
  function openCareer(id: string) {
    select("Career");
    setCareerId(id);
  }
  function openJournal(period?: Period) {
    setGoalId(null);
    if (view !== "Journal") {
      setView("Journal");
      setReview(null);
      setWeekStart(null);
      habits.select(null);
      habits.inspect(null);
      if (review || filter) search(undefined, "Journal");
    }
    if (period) journal.openReview(period, today);
    else journal.openTab("entries");
    window.scrollTo(0, 0);
  }
  const refresh = () => {
    if (view === "Reminders" && !reminderBusy) setReminderRefresh(n => n + 1);
    void controllerRef.current?.refresh();
    void habits.refresh();
    void goals.refresh();
    void career.refresh();
    void health.refresh();
    void journal.state.refresh();
  };
  const moduleSaving = saving || habits.saving || goals.saving || career.saving || journal.state.saving || signingOut || reminderBusy;
  const collapse = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const EmptyIcon = icons[view];
  const isToday = view === "Today" && !review;
  const capture = () => add(view === "Today" ? today : view === "Upcoming" ? weekStart ?? today : null);
  function destination(key: keyof typeof names) {
    const Icon = icons[key];
    const name = names[key];
    return <button key={key} aria-pressed={key === view} title={name} disabled={moduleSaving} onClick={() => select(key)}>
      <Icon /><span>{name}</span>
      {counts[key] !== undefined && <span className="nav-count" aria-hidden="true">{counts[key]}</span>}
    </button>;
  }
  const accountActions = <>
    {install}
    <button type="button" disabled={moduleSaving} onClick={event => {
      event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
      select("Reminders");
    }}><Bell />Reminders</button>
    <button type="button" disabled={moduleSaving} onClick={event => {
      event.currentTarget.closest<HTMLElement>("[popover]")?.hidePopover();
      setMore(false);
      void signOut();
    }}><LogOut />{signingOut ? "Signing out…" : "Sign out"}</button>
  </>;
  return (
    <div className="workspace" data-collapsed={collapsed}>
      <a href="#tasks" className="skip">Skip to main content</a>
      <header className="shell">
        <div className="identity">
          <Brand />
          {local && <small>Local preview</small>}
          <button className="sidebar-toggle" onClick={() => setCollapsed(!collapsed)}
            aria-label={collapse} title={collapse}>
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
          </button>
        </div>
        <nav className="sidebar" aria-label="Workspace views">
          <p>Planner</p>
          {views.map(destination)}
          <p>Personal</p>
          {destination("Habits")}
          {personal.map(destination)}
        </nav>
        <nav className="dock" aria-label="Quick access">
          {destination("Today")}
          <button disabled={moduleSaving} aria-pressed={taskView && view !== "Today"} onClick={() => select("All")}>
            <ListChecks />Tasks
          </button>
          <button className="solid add-task" disabled={moduleSaving} aria-label="Add task" onClick={capture}><Plus /></button>
          {destination("Habits")}
          <button aria-haspopup="dialog" aria-pressed={!taskView && view !== "Habits"} onClick={() => setMore(true)}>
            <Ellipsis />More
          </button>
        </nav>
        {more && <MoreMenu close={() => setMore(false)}>
          <div className="module-nav">
            {destination("Inbox")}{destination("Upcoming")}
            {personal.map(destination)}
          </div>
          <div className="system-actions">
            <button disabled={refreshing} onClick={() => { setMore(false); refresh(); }}><RefreshCw />Refresh</button>
            <ThemeSwitch />
            {!local && accountActions}
          </div>
        </MoreMenu>}
        <div className="sync">
          <SyncStatus state={state} offline={offline} />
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
            <div popover="auto" id="owner-menu">{accountActions}</div>
          </div>
        )}
      </header>
      <main id="tasks" tabIndex={-1}>
        {logoutFailed && <div role="alert" className="notice">Sign-out could not be confirmed. Check your connection and try again.</div>}
        {offline && <div role="status" className="notice">Offline. Data may be out of date. Saves won’t be queued.</div>}
        {!local && <UpdateNotice blocked={offline || moduleSaving || reminderDirty || !!draft || state.save !== "idle" ||
          !!habits.saveError || !!goals.saveError || !!career.saveError || !!journal.state.saveError} />}
        {taskView && <div className={view === "Today" ? "page-head day-head" : "page-head"}>
          <div>
            <h1>{review ? "Daily review" : names[view]}</h1>
            <p className="overview">
              <span><CalendarDays />{view === "Upcoming" ? `${displayRange(week, shift(week, 6))} · IST` : review ? `${displayDate(review)} · IST`
                : `${clock.toLocaleDateString("en-GB", { timeZone: zone, weekday: "long" })}, ${displayDate(today)}`}</span>
              {count !== undefined && !isToday && <span>{count} open {count === 1 ? "task" : "tasks"}</span>}
            </p>
          </div>
          {isToday && plan && <div className="day-progress">
            {plan.total > 0 && <svg viewBox="0 0 28 28" aria-hidden="true">
              <circle cx="14" cy="14" r="11" />
              <circle cx="14" cy="14" r="11" pathLength="100" strokeDasharray={`${100 * plan.done / plan.total} 100`} />
            </svg>}
            <span>{plan.total > 0 && `${plan.done} of ${plan.total} done today · `}{plan.open} open</span>
          </div>}
          <button className="solid desktop-capture" disabled={saving} onClick={capture}>
            <Plus />Add task
          </button>
        </div>}
        {state.error && <div role="alert" className="notice">
          <CircleAlert /><span>{state.error}</span><button onClick={() => void controllerRef.current?.refresh()}>Retry</button>
        </div>}
        {!draft && state.saveError && <div role="alert" className="notice">
          <CircleAlert /><span>{state.saveError}</span>
          {state.save === "failed" && <button onClick={() => void controllerRef.current?.retry()}>Retry save</button>}
          <button onClick={() => controllerRef.current?.dismiss()}>Dismiss</button>
        </div>}
        {taskView && view !== "Today" && <div className="task-tabs" role="group" aria-label="Task views">
          {destination("All")}{destination("Inbox")}{destination("Upcoming")}
        </div>}
        {taskView && <div className={isToday ? "day-layout" : undefined}>
        <div className="task-flow">
        {view === "Today" && (review ? <>
          <div className="toolbar review-tools">
            <label>Review date<input type="date" max={today} value={review} disabled={saving} onChange={e => {
              const day = e.target.value;
              if (date.safeParse(day).success && day <= today) reviewDay(day);
            }} /></label>
            <button className="secondary" disabled={saving} onClick={() => reviewDay(null)}>Back to Today</button>
          </div>
          <p>Recorded completions and work still open now, using current plans and deadlines. Earlier records may be incomplete.</p>
        </> : <div className="toolbar day-tools">
          <div>
            {daily && plan && <div className="focus-summary"><Star />Focus · {daily.focus.ids.length} of 3 selected</div>}
            {!daily?.focus.ids.length && <p>Choose from a task’s ••• menu.</p>}
          </div>
          <button className="secondary" disabled={saving || habits.saving} onClick={() => reviewDay(today)}>Daily review</button>
        </div>)}
        {view === "Upcoming" && <div className="toolbar week">
          <button aria-label="Previous week" onClick={() => setWeekStart(shift(week, -7))}><ChevronLeft /></button>
          <button onClick={() => setWeekStart(null)}>Current week</button>
          <button onClick={() => {
            const tomorrow = shift(today, 1);
            setWeekStart(monday(tomorrow));
            requestAnimationFrame(() => document.getElementById(`agenda-${tomorrow}`)?.focus());
          }}>Tomorrow</button>
          <button aria-label="Next week" onClick={() => setWeekStart(shift(week, 7))}><ChevronRight /></button>
        </div>}
        {(view === "Inbox" || view === "All") && <TaskFilters key={view} inbox={view === "Inbox"} disabled={saving} apply={search} />}
        {view === "Upcoming" && <CareerFeedback state={career} />}
        {count === 0 && (view === "Today" || !completed.length || view === "Upcoming")
          && (view !== "Upcoming" || (career.snapshot && !career.busy && !career.error && !weekly.events.some(x => x.day >= week && x.day < shift(week,7))))
          && (state.phase === "ready" || state.phase === "empty") && (
          <div className="empty">
            {view === "Today" ? <CircleCheck /> : <EmptyIcon />}
            <p>{review ? "No outstanding work for this date." : view === "Today" &&
              (!habits.data || habits.error || habits.data.habits.length || !career.snapshot || career.busy || career.error ||
                careerActions.some(x => x.day === today)) ? "No open tasks today." :
              filtered
                ? "No matching tasks. Reset filters or try a different search." : empty[view]}</p>
          </div>
        )}
        <TaskList view={view} clock={clock} rows={rows} completed={completed} saving={saving} add={add}
          career={weekly.events} openCareer={openCareer}
          edit={open} save={save} week={week} daily={daily} plan={plan} review={!!review} />
        {current && data.next && (view === "All" || view === "Inbox") &&
          <button className="secondary more" disabled={state.phase !== "ready"}
            onClick={() => void controllerRef.current?.more()}>Load older completed tasks</button>}
        {isToday && <TodayGoals state={goals} disabled={saving || habits.saving}
          open={id => { select("Goals"); setGoalId(id); }} />}
        {isToday && <TodayCareer state={career} actions={careerActions} clock={clock} open={openCareer} disabled={moduleSaving} />}
        </div>
        {isToday && <aside aria-label="Daily overview">
          <WeekStrip today={today} />
          <Habits state={habits} compact manage={id => { select("Habits"); habits.inspect(id); }} />
          <TodayHealth state={health} disabled={moduleSaving} open={() => select("Health")} />
          <TodayJournal disabled={moduleSaving} open={openJournal} />
        </aside>}
        </div>}
        {view === "Habits" && <Habits state={habits} compact={false} manage={habits.inspect} />}
        {view === "Health" && <Health state={health} today={today} />}
        {view === "Career" && <Career state={career} clock={clock} selected={careerId} select={setCareerId}
          tasks={sourceTasks} openTask={open} />}
        {view === "Goals" && <Goals state={goals} selected={goalId} select={setGoalId} sources={{
          tasks: sourceTasks, habits, openTask: open,
          more: data.next && state.phase === "ready" ? () => void controllerRef.current?.more() : undefined,
          openHabit: id => { select("Habits"); habits.inspect(id); },
        }} />}
        {view === "Journal" && <Journal state={journal.state} control={journal} today={today} />}
        {view === "Reminders" && <Reminders offline={offline} busy={moduleSaving} setBusy={setReminderBusy}
          setDirty={setReminderDirty} refresh={reminderRefresh} loseAccess={loseAccess} />}
      </main>
      {draft && <TaskEditor key={draft.id} item={draft} state={state} cancel={() => open(null)}
        careerLinked={career.snapshot?.tasks.some(t => t.id === draft.id)}
        loadHistory={id => void controllerRef.current?.history(id)}
        save={async (item) => {
          controllerRef.current?.history();
          if (await controllerRef.current?.save(item)) edit(null);
        }} />}
    </div>
  );
}
