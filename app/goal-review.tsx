import { useState } from "react";
import { Archive, ArrowUpRight, Check, Circle, Link2, Pencil, Plus, Unlink } from "lucide-react";
import { completed, progress, type Goal, type Milestone, type Observation } from "../lib/goals";
import { ruleOn, status, type HabitSnapshot } from "../lib/habits";
import { zone, type Task } from "../lib/tasks";
import { describe, schedule } from "./habits";
import { displayDate, displayRange } from "./display-date";
import type { GoalDraft } from "./goal-editor";
import type { GoalState } from "./use-goals";
import type { HabitState } from "./use-habits";

export type Sources = {
  tasks: Task[]; more?: () => void; habits: HabitState; openTask: (task: Task) => void; openHabit: (id: string) => void;
};
type Props = { goal: Goal; state: GoalState; edit: (d: GoalDraft) => void };
const timestamp = new Intl.DateTimeFormat("en-IN", { timeZone: zone, dateStyle: "medium", timeStyle: "medium" });

export function nextStep(g: Goal, tasks: Task[], data?: HabitSnapshot) {
  const { next, reached } = progress(g);
  if (g.archived || reached) return;
  if (next) return next.name + (next.due ? ` · ${displayDate(next.due)}` : "");
  const task = tasks.find(t => !t.done && g.tasks.includes(t.id));
  if (task) return task.title;
  return data?.habits.find(h => g.habits.includes(h.id) && (!h.retired || h.retired > data.today) &&
    h.start <= data.today && ["unlogged","partial"].includes(status(h,data.today,data.logs.find(l => l.id === h.id))))?.name;
}

export function Measurement({ goal }: { goal: Goal }) {
  const { current, points, done, steps, ratio, bar } = progress(goal);
  if (ratio === null || bar === null)
    return <span className="goal-meta">Progress unavailable · {goal.archived ? "No eligible milestones" : "Add a milestone"}</span>;
  const value = goal.kind === "numeric"
    ? `${points.length ? "" : "Baseline "}${current} / ${goal.target} ${goal.unit}`
    : `${done} of ${steps.length} milestone${steps.length === 1 ? "" : "s"}`;
  let percent: string | number = Number((ratio * 100).toFixed(1));
  if (percent === 100 && ratio !== 1) percent = ratio < 1 ? ">99.9" : ">100";
  if (percent === 0 && ratio !== 0) percent = ratio < 0 ? "<0" : "<0.1";
  const label = `${percent}%${ratio > 1 ? " · Beyond target" : ratio < 0 ? " · Below baseline" : ""}`;
  return <span className="goal-measure">
    <span>{value}</span><strong>{label}</strong>
    <progress value={bar} max={1} aria-label={`${goal.name} progress`} aria-valuetext={`${value} · ${label}`} />
  </span>;
}

function Chart({ rows, unit }: { rows: Observation[]; unit: string }) {
  if (rows.length < 2) return null;
  const values = rows.map(o => o.value);
  const low = Math.min(...values), high = Math.max(...values);
  const points = values.map((value, i) =>
    `${4 + i * 392 / (values.length - 1)},${high === low ? 50 : 94 - (value - low) * 88 / (high - low)}`);
  return <figure className="goal-chart">
    <figcaption>By entry · {displayRange(rows[0].day, rows.at(-1)!.day)} · {low}–{high} {unit}</figcaption>
    <svg viewBox="0 0 400 100" aria-hidden="true">
      <polyline points={points.join(" ")} fill="none" stroke="currentColor" strokeWidth="2" />
      {points.map((p,i) => <circle key={i} cx={p.split(",")[0]} cy={p.split(",")[1]} r="3" fill="currentColor" />)}
    </svg>
  </figure>;
}

function History({ goal, state, edit }: Props) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { points } = progress(goal);
  const rows = points.filter(o => (!from || o.day >= from) && (!to || o.day <= to));
  const revisions = new Map<string, Observation[]>();
  for (const row of goal.observations) {
    if (!revisions.has(row.entry)) revisions.set(row.entry, []);
    revisions.get(row.entry)!.push(row);
  }
  return <section>
    <h2>Progress history</h2>
    <p>Baseline {goal.baseline} {goal.unit} · Latest observation by date, then original entry order.</p>
    {!points.length ? <p>No observations yet.</p> : <>
      <div className="fields">
        <label>History from<input type="date" min={goal.start} max={to || state.today} value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label>History through<input type="date" min={from || goal.start} max={state.today} value={to} onChange={e => setTo(e.target.value)} /></label>
      </div>
      <Chart rows={rows} unit={goal.unit!} />
      {!rows.length && <p>No observations in this period.</p>}
      {rows.toReversed().map(point => {
        const prior = revisions.get(point.entry)!.slice(0,-1);
        return <div className="goal-row" key={point.entry}>
          <div><strong>{point.value} {goal.unit}</strong> · {displayDate(point.day)}
            {point.note && <p>{point.note}</p>}
            {prior.length > 0 && <details><summary>Correction history</summary>
              {prior.map(o => <p key={o.seq}>{displayDate(o.day)} · {o.value} {goal.unit}{o.note && ` · ${o.note}`} · Entered {timestamp.format(new Date(o.at))} IST</p>)}
              <p>Corrected {timestamp.format(new Date(point.at))} IST</p>
            </details>}
          </div>
          {!goal.archived && <button disabled={state.saving} onClick={() => edit({ mode:"observe", goal, point })}>Correct</button>}
        </div>;
      })}
    </>}
  </section>;
}

function Milestones({ goal, state, edit }: Props) {
  const { steps, done } = progress(goal);
  const key = { id: goal.id, version: goal.version };
  const archived = goal.milestones.filter(m => m.archived);
  function row(m: Milestone) {
    const checked = completed(m);
    return <div className="goal-row" key={m.step}>
      {!goal.archived && !m.archived && <button disabled={state.saving}
        aria-label={`${checked ? "Reopen" : "Complete"} ${m.name}`}
        onClick={() => void state.save({ ...key, action:"complete", step:m.step, done:!checked })}>
        {checked ? <Check /> : <Circle />}</button>}
      <div><strong>{m.name}</strong>
        <p>{checked ? "Completed" : "Open"}{m.due && <> · Due <time dateTime={m.due}>{displayDate(m.due)}</time></>} · Order {m.position}</p>
        {!!m.events.length && <details><summary>Changes</summary>
          {m.events.map((e,i) => <p key={i}>{e.done ? "Completed" : "Reopened"} · {timestamp.format(new Date(e.at))} IST</p>)}
        </details>}
      </div>
      {!goal.archived && <span className="step-actions">
        {!m.archived && <button aria-label={`Edit ${m.name}`} title={`Edit ${m.name}`} disabled={state.saving}
          onClick={() => edit({ mode:"milestone", goal, milestone:m })}><Pencil /><span>Edit</span></button>}
        <button disabled={state.saving} aria-label={`${m.archived ? "Restore" : "Archive"} ${m.name}`}
          title={`${m.archived ? "Restore" : "Archive"} ${m.name}`}
          onClick={() => void state.save({ ...key, action:"shelve", step:m.step, archived:!m.archived })}>
          {m.archived ? "Restore" : <><Archive /><span>Archive</span></>}</button>
      </span>}
    </div>;
  }
  return <section>
    <h2>Milestones <span>{done} / {steps.length}</span></h2>
    {steps.map(row)}
    {!goal.archived && <button className="secondary" disabled={state.saving} onClick={() => edit({ mode:"milestone", goal })}>
      <Plus />Add milestone</button>}
    {!!archived.length && <details><summary>Archived milestones ({archived.length})</summary>{archived.map(row)}</details>}
  </section>;
}

function Links({ goal, state, sources }: Omit<Props,"edit"> & { sources: Sources }) {
  const { habits, tasks, openTask, openHabit, more } = sources;
  const data = habits.data;
  const [selection, setSelection] = useState("");
  const options = [
    ...tasks.filter(t => !goal.tasks.includes(t.id)).map(t => ({ key:`task:${t.id}`, name:`Task · ${t.title}${t.done ? " · Completed" : ""}` })),
    ...data?.habits.filter(h => !goal.habits.includes(h.id)).map(h =>
      ({ key:`habit:${h.id}`, name:`Habit · ${h.name}${h.retired ? " · Retiring or retired" : ""}` })) ?? [],
  ];
  function link(source: "task" | "habit", ref: string, linked: boolean) {
    return state.save({ id:goal.id, version:goal.version, action:"link", source, ref, linked });
  }
  function unlink(source: "task" | "habit", id: string, name: string) {
    return !goal.archived && <button aria-label={`Unlink ${name}`} disabled={state.saving} onClick={() => void link(source,id,false)}>
      <Unlink /></button>;
  }
  return <section>
    <h2><Link2 />Linked actions</h2>
    <p>Current task and habit status. Completing either leaves goal measurements unchanged.</p>
    {habits.error && <div role="alert" className="notice">Habit status {data ? "may be stale" : "unavailable"}.
      <button onClick={habits.refresh}>Retry habits</button></div>}
    {!data && !habits.error && <p>Loading habits…</p>}
    {tasks.filter(t => goal.tasks.includes(t.id)).map(t => <div className="goal-row" key={t.id}>
      <button className="goal-source" disabled={state.saving} onClick={() => openTask(t)}>
        <span>{t.title}<small>Task · {t.done ? "Completed" : "Open"}{t.planned && ` · Planned ${displayDate(t.planned)}`}</small></span><ArrowUpRight />
      </button>{unlink("task",t.id,t.title)}
    </div>)}
    {data && goal.habits.map(id => {
      const h = data.habits.find(h => h.id === id);
      if (!h) return <p key={id}>Linked habit unavailable. Refresh to check again.</p>;
      return <div className="goal-row" key={id}>
        <button className="goal-source" disabled={state.saving} onClick={() => openHabit(id)}>
          <span>{h.name}<small>Habit · {h.retired && h.retired <= state.today ? `Retired ${displayDate(h.retired)}` :
            describe(h,state.today,data.logs.find(l => l.id === id))}
            {h.retired && h.retired > state.today && ` · Retires ${displayDate(h.retired)}`} · {schedule(ruleOn(h,state.today) ?? h.rules[0])}</small></span>
          <ArrowUpRight />
        </button>{unlink("habit",id,h.name)}
      </div>;
    })}
    {!goal.archived && <>
      <div className="goal-row">
        <label>Existing task or habit<select disabled={state.saving} value={selection} onChange={e => setSelection(e.target.value)}>
          <option value="">Select an action</option>
          {options.map(o => <option key={o.key} value={o.key}>{o.name}</option>)}
        </select></label>
        <button className="secondary" disabled={state.saving || !options.some(o => o.key === selection)}
          onClick={async () => {
            const [type, id] = selection.split(":");
            if (await link(type === "task" ? "task" : "habit",id,true))
              setSelection(current => current === selection ? "" : current);
          }}>Link</button>
      </div>
      {more && <button onClick={more}>Load older completed tasks</button>}
    </>}
  </section>;
}

export function GoalReview({ goal, state, edit, sources, back }: Props & { sources: Sources; back: () => void }) {
  const { reached } = progress(goal);
  const next = nextStep(goal,sources.tasks,sources.habits.data);
  return <>
    <button className="goal-back" disabled={state.saving} onClick={back}>← Back to goals</button>
    <h1>{goal.name}</h1>
    <p className="overview">{goal.category} · {goal.due ? displayRange(goal.start, goal.due) : `${displayDate(goal.start)} – Open-ended`} · {goal.archived && "Archived · "}
      {reached ? "Target reached" : goal.archived ? "Target not reached" : "Active"}</p>
    {goal.why && <p className="goal-why">{goal.why}</p>}
    {goal.description && <p>{goal.description}</p>}
    <Measurement goal={goal} />
    {next && <p>Next: {next}</p>}
    <div className="goal-actions">
      {!goal.archived && <>
        {goal.kind === "numeric" && <button className="solid" disabled={state.saving || goal.start > state.today}
          onClick={() => edit({ mode:"observe", goal })}>Record progress</button>}
        <button className="secondary" disabled={state.saving} onClick={() => edit({ mode:"define", goal })}>Edit goal</button>
      </>}
      <button disabled={state.saving} onClick={() => void state.save({ id:goal.id, version:goal.version, action:"archive", archived:!goal.archived })}>
        {goal.archived ? "Restore goal" : "Archive goal"}</button>
    </div>
    {goal.kind === "numeric" && goal.start > state.today && !goal.archived && <p>Recording opens on {displayDate(goal.start)} IST.</p>}
    {goal.kind === "numeric" && <History goal={goal} state={state} edit={edit} />}
    <Milestones goal={goal} state={state} edit={edit} />
    <Links goal={goal} state={state} sources={sources} />
  </>;
}
