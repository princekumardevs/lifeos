import { useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Circle, Ellipsis, Plus, Repeat2, X } from "lucide-react";
import { displayDate } from "./display-date";
import { consistency, measured, period, routines, ruleOn, scheduled, status, weekdays,
  type Habit, type HabitLog, type HabitSnapshot, type Outcome, type Rule } from "../lib/habits";
import { date, shift, zone } from "../lib/tasks";
import { HabitEditor, logItem, type HabitDraft } from "./habit-editor";
import type { HabitState } from "./use-habits";

const labels = { done: "Completed", failed: "Unsuccessful", partial: "Partial", unlogged: "Unlogged", excused: "Excused", rest: "Rest" };
const symbols = { done: "✓", failed: "×", partial: "◐", unlogged: "?", excused: "↷", rest: "–" };
const timestamp = new Intl.DateTimeFormat("en-IN", { timeZone: zone, dateStyle: "medium", timeStyle: "medium" });
export function schedule(rule: Rule) {
  const days = rule.days.length === 7 ? "Daily" : rule.days.map(n => weekdays[n - 1]).join(", ");
  return rule.target ? `${days} · ${rule.target} ${rule.unit}` : days;
}
export function describe(h: Habit, day: string, log?: Outcome) {
  if (day < h.start) return `Starts ${displayDate(h.start)}`;
  if (h.retired && day >= h.retired) return `Retired ${displayDate(h.retired)}`;
  const rule = ruleOn(h, day);
  const text = labels[status(h, day, log)];
  return rule?.target && scheduled(h, day) ? `${text} · ${log?.value ?? "–"} / ${rule.target} ${rule.unit}` : text;
}
type Open = (draft: HabitDraft) => void;
function WeekHistory({ h, state, log }: { h?: Habit; state: HabitState; log?: HabitLog }) {
  const { day, today, history } = state;
  return <div className="week-cells" role="group" aria-label={h ? `${h.name} weekly history` : "Week dates"}>
    {period(day, true).map((d, i) => {
      const current = d === today ? "date" : undefined;
      if (!h) return <time key={d} dateTime={d} aria-current={current} data-selected={d === day}>
        {weekdays[i]}<b>{Number(d.slice(-2))}</b>
      </time>;
      const past = history?.get(d);
      const entry = d === day ? log : past?.get(h.id);
      const result = !scheduled(h, d) ? "rest" : d > today ? "upcoming"
        : d !== day && !past ? past === null ? "unavailable" : "loading" : status(h, d, entry);
      const text = result === "loading" ? "Loading" : result === "unavailable" ? "Unavailable"
        : result === "upcoming" ? "Upcoming" : describe(h, d, entry);
      const label = `${displayDate(d)}: ${text}`;
      return <span key={d} role="img" aria-label={`${h.name}, ${label}`} title={label}
        data-result={result} aria-current={current} data-selected={d === day}>
        {result === "loading" ? "…" : result === "unavailable" ? "!" : result === "upcoming" ? "·" : symbols[result]}
      </span>;
    })}
  </div>;
}

function HabitRow({ h, state, log, open, inspect, compact }: {
  h: Habit; state: HabitState; log?: HabitLog; open: Open; inspect: () => void; compact: boolean;
}) {
  const { day, saving } = state;
  const done = status(h, day, log) === "done";
  const target = ruleOn(h, day)?.target;
  const canLog = scheduled(h, day);
  const record = () => open({ mode: "log", habit: h, day, log });
  return <div className="habit-row">
    <button className="habit-title" disabled={saving} onClick={inspect} aria-label={`History for ${h.name}`}
      aria-describedby={`habit-result-${h.id}`}>
      {h.name}
      <span id={`habit-result-${h.id}`}>{describe(h, day, log)}{h.retired && day < h.retired ? ` · Retires ${displayDate(h.retired)}` : ""}</span>
      {target && canLog && <progress aria-label={`${h.name} progress`} value={Math.min(log?.value ?? 0, target)} max={target} />}
    </button>
    {canLog && <div className="log-controls">
      {measured(h.kind) ? <button className="secondary" disabled={saving} onClick={record}
        aria-label={`Log ${h.name}`}>Log</button> : <>
        <button disabled={saving} aria-label={`${done ? "Undo" : h.kind === "avoidance" ? "Kept" : "Complete"} ${h.name}`}
          aria-pressed={done} className={compact && h.kind === "boolean" ? "habit-check icon-only" : "habit-check"}
          onClick={() => void state.save(logItem(h, day, log, done ? "unlogged" : "done"))}>
          {done || h.kind === "avoidance" ? <Check /> : <Circle />}
          {(!compact || h.kind === "avoidance") && (done ? "Undo" : h.kind === "avoidance" ? "Kept" : "Complete")}
        </button>
        {h.kind === "avoidance" && <button disabled={saving} aria-label={`Failed ${h.name}`}
          aria-pressed={log?.result === "failed"} className="habit-check"
          onClick={() => void state.save(logItem(h, day, log, "failed"))}><X /></button>}
        <button disabled={saving} className="options" onClick={record} aria-label={`Log options for ${h.name}`}><Ellipsis /></button>
      </>}
    </div>}
    {!compact && <WeekHistory h={h} state={state} log={log} />}
  </div>;
}

function History({ state, data, h, open, pick }: {
  state: HabitState; data: HabitSnapshot; h: Habit; open: Open; pick: (d: string) => void;
}) {
  const { day, today, saving } = state;
  const entries = new Map(data.logs.filter(l => l.id === h.id).map(l => [l.day, l]));
  const at = (d: string) => status(h, d, entries.get(d));
  const month = period(day);
  const current = ruleOn(h, today);
  const latest = h.rules.at(-1)!;
  const actual = ruleOn(h, day);
  const monthName = new Date(day).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
  return <section className="habit-history">
    <h2>{h.name}</h2>
    {h.description && <p>{h.description}</p>}
    <p>{h.routine} · {h.kind} · From {displayDate(h.start)}{h.retired && ` · Retirement ${displayDate(h.retired)}`}</p>
    {current && <p>Current rule: {schedule(current)}</p>}
    {latest.effective > today && !h.retired && <p>From {displayDate(latest.effective)}: {schedule(latest)}</p>}
    {!h.retired && <div className="habit-actions">
      <button disabled={saving} className="secondary" onClick={() => open({ mode: "edit", habit: h })}>Edit habit</button>
      <button disabled={saving} onClick={() => open({ mode: "retire", habit: h })}>Retire habit</button>
    </div>}
    <dl className="habit-stats">
      <div><dt>Current streak</dt><dd>{data.streaks?.current} {data.streaks?.current === 1 ? "day" : "days"}</dd></div>
      <div><dt>Longest streak</dt><dd>{data.streaks?.longest} {data.streaks?.longest === 1 ? "day" : "days"}</dd></div>
      {[true, false].map(week => {
        const days = period(day, week);
        const { done, eligible, percent } = consistency(days, today, at);
        return <div key={String(week)}>
          <dt>{week ? `Week of ${displayDate(days[0])}` : monthName}</dt>
          <dd>{percent === null ? "N/A" : `${percent}%`} · {done}/{eligible}</dd>
        </div>;
      })}
    </dl>
    <p>Completed / eligible days. Rest, excuses and unfinished progress today are excluded.</p>
    <h3>History · {monthName}</h3>
    <div className="heatmap">
      {weekdays.map(d => <span key={d}>{d}</span>)}
      {month.map((d, i) => {
        const result = at(d);
        const future = d > today;
        const text = future && scheduled(h, d) ? "Upcoming" : describe(h, d, entries.get(d));
        return <button key={d} style={!i ? { gridColumnStart: new Date(d).getUTCDay() || 7 } : undefined}
          data-result={future ? "future" : result} aria-label={`${displayDate(d)}: ${text}`} title={text}
          aria-pressed={day === d} aria-current={d === today ? "date" : undefined}
          disabled={saving || future} onClick={() => pick(d)}>
          {i + 1}<span>{future ? "" : symbols[result]}</span>
        </button>;
      })}
    </div>
    <div className="heat-key">
      {Object.entries(labels).map(([key, label]) => <span key={key}>{symbols[key as keyof typeof symbols]} {label}</span>)}
    </div>
    <h3 id="inspected-day" tabIndex={-1}>{displayDate(day)} · IST</h3>
    {actual && (!h.retired || day < h.retired) && <p>Rule: {schedule(actual)}</p>}
    <p aria-live="polite">{describe(h, day, entries.get(day))}</p>
    {scheduled(h, day) && <button className="secondary" disabled={saving}
      onClick={() => open({ mode: "log", habit: h, day, log: entries.get(day) })}>
      {entries.has(day) ? "Correct log" : "Log progress"}
    </button>}
    {!!data.corrections.length && <>
      <h3>Corrections</h3>
      <ul className="activity">{data.corrections.map(c => <li key={c.version}>
        Previously: {describe(h, day, c)}
        <small>Changed {timestamp.format(new Date(c.corrected))} IST</small>
      </li>)}</ul>
    </>}
  </section>;
}

export function Habits({ state, compact, manage }: {
  state: HabitState; compact: boolean; manage: (id: string | null) => void;
}) {
  const { data, day, today, detail, saving, error, saveError } = state;
  const [draft, setDraft] = useState<HabitDraft>();
  const picked = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (data && picked.current === day && detail) {
      document.getElementById("inspected-day")?.focus();
      picked.current = null;
    }
  }, [data, day, detail]);
  function pick(d: string) {
    if (d === day) document.getElementById("inspected-day")?.focus();
    else {
      picked.current = d;
      state.select(d);
    }
  }
  function edit(next?: HabitDraft) {
    state.dismiss();
    setDraft(next);
  }
  const all = (data?.habits ?? []).slice().sort((a,b) => a.position - b.position || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const selected = all.find(h => h.id === detail);
  const logs = new Map(data?.logs.filter(l => l.day === day).map(l => [l.id, l]));
  const due = all.filter(h => scheduled(h, day));
  const eligible = due.filter(h => logs.get(h.id)?.result !== "excused");
  const done = eligible.filter(h => status(h, day, logs.get(h.id)) === "done").length;
  const count = eligible.length ? `${done} of ${eligible.length} eligible completed` : "No eligible habits";
  const active = compact ? due : all.filter(h => !h.retired || h.retired > day);
  const retired = compact ? [] : all.filter(h => h.retired && h.retired <= day);
  function row(h: Habit) {
    return <HabitRow key={h.id} h={h} log={logs.get(h.id)} state={state} open={edit} compact={compact}
      inspect={() => compact ? manage(h.id) : state.inspect(h.id)} />;
  }
  return <div className={`habits${compact ? " compact" : ""}`} data-loading={!data && !error}>
    {compact ? <div className="habit-heading">
      <h2><Repeat2 />Habits</h2>
      {data && !!due.length && <p>{count}</p>}
      <button onClick={() => manage(null)} disabled={saving}>Manage<ChevronRight /></button>
    </div> : <>
      <div className="page-head">
        <div>
          <h1>{detail ? "Habit details" : "Habits"}</h1>
          <p className="overview">{!detail && data && !!due.length && `${count} · `}India Standard Time</p>
        </div>
        <button className="solid" disabled={!data || saving} aria-label="Add habit"
          onClick={() => edit({ mode: "create" })}><Plus /><span>Add habit</span></button>
      </div>
      {detail && <button disabled={saving} onClick={() => state.inspect(null)}><ChevronLeft />All habits</button>}
      <div className="toolbar habit-date">
        <button aria-label="Previous day" disabled={saving || day === "0001-01-01"} onClick={() => state.select(shift(day, -1))}><ChevronLeft /></button>
        <input type="date" aria-label="Habit date" max={today} value={day} disabled={saving} onChange={e => {
          const value = e.target.value;
          if (date.safeParse(value).success && value <= today) state.select(value);
        }} />
        <button aria-label="Next day" disabled={saving || day >= today} onClick={() => state.select(shift(day, 1))}><ChevronRight /></button>
        <button aria-label="Jump to today" disabled={saving || day === today} onClick={() => state.select(null)}>Today</button>
      </div>
    </>}
    {error && <div role="alert" className="notice">
      <span>{error}{data && state.synced && ` May be out of date · Last habit sync ${timestamp.format(state.synced)} IST`}</span>
      <button onClick={state.refresh}>Retry habits</button>
    </div>}
    {!draft && saveError && <div role="alert" className="notice">
      <span>{saveError}</span>
      {!state.conflict && <button onClick={state.retry}>Retry habit save</button>}
      <button onClick={state.dismiss}>Dismiss</button>
    </div>}
    <div aria-live="polite" aria-atomic="true">
      {!error && (!data || state.busy) && <p>{saving ? "Saving habit…" : data ? "Refreshing habits…" : "Loading habits…"}</p>}
    </div>
    {data && (selected ? <History state={state} data={data} h={selected} open={edit} pick={pick} /> : <>
      {!all.length ? <p>No habits yet. {compact ? "Open Manage to add one." : "Use Add habit to start a routine."}</p>
        : !due.length && <p>No habits scheduled for {day === today ? "today" : displayDate(day)}.</p>}
      {!compact && !!all.length && <>
        <div className="habit-week"><strong>Week of {displayDate(period(day, true)[0])}</strong><WeekHistory state={state} /></div>
        {state.history && [...state.history.values()].includes(null) && <div role="alert" className="notice">
          Some history is unavailable.<button disabled={state.readingWeek} onClick={state.retryWeek}>Retry history</button>
        </div>}
      </>}
      {routines.map(r => {
        const group = active.filter(h => h.routine === r);
        return !!group.length && <section key={r} aria-label={r}><h2>{r}</h2>{group.map(row)}</section>;
      })}
      {!!retired.length && <section><h2>Retired</h2>{retired.map(row)}</section>}
      {!compact && !!all.length && <div className="heat-key">
        {Object.entries(labels).map(([key, label]) => <span key={key}>{symbols[key as keyof typeof symbols]} {label}</span>)}
        <span>· Upcoming</span><span>! Unavailable</span>
      </div>}
    </>)}
    {draft && <HabitEditor draft={draft} state={state} close={() => edit()} />}
  </div>;
}
