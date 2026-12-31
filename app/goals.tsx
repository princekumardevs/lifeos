import { useLayoutEffect, useState } from "react";
import { ArrowUpRight, ChevronLeft, ChevronRight, Flag, LayoutGrid, List, Plus, SlidersHorizontal, Target } from "lucide-react";
import { displayDate, displayRange } from "./display-date";
import { overlaps, progress, type Goal } from "../lib/goals";
import { zone } from "../lib/tasks";
import { GoalEditor, type GoalDraft } from "./goal-editor";
import { GoalReview, Measurement, nextStep, type Sources } from "./goal-review";
import type { GoalState } from "./use-goals";

function Feedback({ state }: { state: GoalState }) {
  const { data, error, synced } = state;
  if (error) return <div role="alert" className="notice">
    <span>{error}{data && synced && ` May be out of date · Last goal sync ${new Date(synced).toLocaleString("en-IN", { timeZone: zone, dateStyle: "medium", timeStyle: "medium" })} IST`}</span>
    <button onClick={state.refresh}>Retry goals</button>
  </div>;
  if (!data) return <p aria-live="polite">Loading goals…</p>;
  return null;
}

function ordered(goals: Goal[]) {
  return goals.slice().sort((a,b) => a.position - b.position || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}
export function TodayGoals({ state, open, disabled }: { state: GoalState; open: (id: string) => void; disabled: boolean }) {
  const actions = ordered(state.data?.goals ?? []).flatMap(g => {
    if (g.archived || g.start > state.today) return [];
    const { next, reached } = progress(g);
    return next && !reached ? [{ g, next }] : [];
  }).slice(0,3);
  return <>
    <Feedback state={state} />
    {!!actions.length && <section>
      <h2><Flag />Next milestones</h2>
      {actions.map(({ g, next }) => <button key={g.id} className="evidence" disabled={disabled} onClick={() => open(g.id)}>
        <span>{next.name}<small>{g.name}{next.due && ` · Due ${displayDate(next.due)}`}</small></span><ChevronRight />
      </button>)}
    </section>}
  </>;
}

function Board({ state, goals, year, setYear, edit, open }: {
  state: GoalState; goals: Goal[]; year: number; setYear: (year: number) => void;
  edit: (d: GoalDraft) => void; open: (id: string) => void;
}) {
  const vision = state.data?.visions.find(v => v.year === year);
  const y = String(year).padStart(4,"0");
  const list = goals.filter(g => overlaps(g,`${y}-01-01`,`${y}-12-31`));
  const groups = Map.groupBy(list, g => g.category);
  return <div className="vision">
    <div className="goal-actions">
      <button disabled={year === 1} aria-label="Previous year" onClick={() => setYear(year-1)}><ChevronLeft /></button>
      <input aria-label="Vision year" type="number" min={1} max={9999} key={year} defaultValue={year}
        onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); }}
        onBlur={e => {
          const value = e.target.valueAsNumber;
          if (value && e.target.validity.valid) setYear(value);
          else e.target.value = String(year);
        }} />
      <button disabled={year === 9999} aria-label="Next year" onClick={() => setYear(year+1)}><ChevronRight /></button>
      <button onClick={() => setYear(Number(state.today.slice(0,4)))}>Current year</button>
    </div>
    <div className="vision-head">
      <h2>{y}</h2>
      <div>{vision?.statement && <p>{vision.statement}</p>}
        <button onClick={() => edit({ mode:"vision", year, vision })}>
          {vision?.statement ? "Edit vision" : "Add vision statement"}<ArrowUpRight /></button></div>
    </div>
    {!list.length && <p className="empty">No goals overlap {y}. Choose another year or add a goal.</p>}
    <div className="vision-grid">{[...groups].map(([area, items]) => <section key={area}>
      <h2>{area}</h2>
        {items.map(g => <button key={g.id} className="vision-card" onClick={() => open(g.id)}>
          <span className="goal-meta">{g.archived ? "Archived" : progress(g).reached ? "Target reached" : "Active"}
            <ArrowUpRight /></span>
          <strong>{g.name}</strong>
          {g.why && <span className="vision-why">{g.why}</span>}
          <span className="goal-meta vision-range">{g.due ? displayRange(g.start, g.due) : `${displayDate(g.start)} – Open-ended`}
            {(g.due ? g.start.slice(0,4) !== g.due.slice(0,4) : g.start.slice(0,4) < y) && " · Multi-year"}</span>
          <Measurement goal={g} />
        </button>)}
    </section>)}</div>
  </div>;
}

export function Goals({ state, sources, selected, select }: {
  state: GoalState; sources: Sources; selected: string | null; select: (id: string | null) => void;
}) {
  const [draft, setDraft] = useState<GoalDraft>();
  const [board, setBoard] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [year, setYear] = useState(Number(state.today.slice(0,4)));
  const [query, search] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data, saving } = state;
  const all = ordered(data?.goals ?? []);
  const goal = all.find(g => g.id === selected);
  const visible = all.filter(g =>
    (status ? status === "Archived" ? g.archived : !g.archived && progress(g).reached === (status === "Reached") : !g.archived) &&
    (!category || g.category === category) && overlaps(g,from,to) &&
    [g.name,g.description,g.why,g.category].some(s => s?.toLowerCase().includes(query.trim().toLowerCase())));
  function edit(next?: GoalDraft) {
    state.dismiss();
    setDraft(next);
  }
  const loaded = !!data;
  useLayoutEffect(() => {
    if (loaded) {
      document.querySelector<HTMLElement>("#tasks")?.focus({ preventScroll:true });
      window.scrollTo(0,0);
    }
  }, [selected, loaded]);
  useLayoutEffect(() => {
    if (!draft && state.saveError) document.querySelector<HTMLButtonElement>(".goal-failure button")?.focus();
  }, [draft, state.saveError]);
  return <div className="goals">
    {!goal && <div className="page-head">
      <h1>{board ? "Vision board" : "Goals"}</h1>
      <button className="solid" disabled={!data || saving} onClick={() => edit({ mode:"define" })}><Plus />Add goal</button>
    </div>}
    <Feedback state={state} />
    {!draft && state.saveError && <div role="alert" className="notice goal-failure">
      <span>{state.saveError}</span>
      {!state.conflict && <button disabled={saving} onClick={state.retry}>Retry goal save</button>}
      <button disabled={saving} onClick={state.dismiss}>Dismiss</button>
    </div>}
    {data && (goal ? <GoalReview key={goal.id} goal={goal} state={state} sources={sources} edit={edit} back={() => select(null)} /> : <>
      <div className="toolbar goal-tabs">
        <button aria-pressed={!board} onClick={() => setBoard(false)}><List />Goal list</button>
        <button aria-pressed={board} onClick={() => setBoard(true)}><LayoutGrid />Vision board</button>
      </div>
      {board ? <Board state={state} goals={all} year={year} setYear={setYear} open={select} edit={edit} /> :
        !all.length ? <div className="empty"><Target /><p>No goals yet. Add a numeric target or a set of milestones.</p></div> : <>
          <button className="goal-filter-toggle" aria-expanded={expanded} aria-controls="goal-search"
            onClick={() => setExpanded(!expanded)}>
            <SlidersHorizontal />Search and filters{(query.trim() || status || category || from || to) && " · Applied"}
          </button>
          <div id="goal-search">
            <div className="goal-filters">
              <label>Search goals<input type="search" value={query} onChange={e => search(e.target.value)} /></label>
              <label>Status<select value={status} onChange={e => setStatus(e.target.value)}>
                <option value="">Unarchived</option>{["Active","Reached","Archived"].map(s => <option key={s}>{s}</option>)}
              </select></label>
              <label>Category<select value={category} onChange={e => setCategory(e.target.value)}>
                <option value="">All areas</option>{[...new Set(all.map(g => g.category))].map(a => <option key={a}>{a}</option>)}
              </select></label>
            </div>
            <details>
              <summary>Planned dates · {from && to ? displayRange(from, to) : from ? `From ${displayDate(from)}`
                : to ? `Through ${displayDate(to)}` : "All periods"}</summary>
              <div className="fields">
                <label>From<input type="date" max={to} value={from} onChange={e => setFrom(e.target.value)} /></label>
                <label>Through<input type="date" min={from} value={to} onChange={e => setTo(e.target.value)} /></label>
              </div>
            </details>
          </div>
          {from && to && from > to ? <p role="alert">Choose an end date on or after the start.</p> :
            !visible.length ? <p>No goals match. Try another status or period.</p> :
              visible.map(g => {
                const next = nextStep(g,sources.tasks,sources.habits.data);
                return <button key={g.id} className="goal-card" onClick={() => select(g.id)}>
                  <span className="goal-meta">{g.category} · {g.due ? `Due ${displayDate(g.due)}` : "No target date"}
                    <span>{g.archived ? "Archived" : progress(g).reached ? "Target reached" : "Active"}</span></span>
                  <strong>{g.name}<ArrowUpRight /></strong>
                  <Measurement goal={g} />
                  {next && <span className="goal-meta">Next: {next}</span>}
                </button>;
              })}
        </>}
    </>)}
    {draft && <GoalEditor draft={draft} state={state} close={id => { edit(); if (id) select(id); }} />}
  </div>;
}
