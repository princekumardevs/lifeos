import { useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, BriefcaseBusiness, CalendarDays, ChevronRight, Plus } from "lucide-react";
import { actualOffer, amounts, applicationName, confirmedActions, fields, outstanding, stages,
  type Application, type CareerAction, type Recruitment } from "../lib/career";
import { ist, late, type Task } from "../lib/tasks";
import { CareerEditor, type CareerDraft } from "./career-editor";
import { eventTime } from "./task-editor";
import { displayDate } from "./display-date";
import type { CareerState } from "./use-career";

type Open = (id: string) => void;
const tabs = ["Overview", "Applications", "Pipeline", "Offers", "Onboarding", "Archived"] as const;
function count(n: number, singular: string, plural = singular + "s") {
  return `${n} ${n === 1 ? singular : plural}`;
}

export function CareerFeedback({ state }: { state: CareerState }) {
  if (state.error) return <div role="alert" className="notice">
    <span>{state.error}{state.synced && ` May be out of date · Last career sync ${eventTime(new Date(state.synced).toISOString())}`}</span>
    <button onClick={state.refresh}>Retry career</button>
  </div>;
  if (!state.snapshot) return <p aria-live="polite">Loading career…</p>;
  if (state.busy === "reading") return <p aria-live="polite">Refreshing career…</p>;
  return null;
}

function when(x: Pick<Recruitment, "day" | "time">) {
  return x.day ? displayDate(x.day) + (x.time ? ` · ${x.time} IST` : "") : "Date unknown";
}
export function ActionRow({ action, open, clock, disabled }: {
  action: CareerAction; open: Open; clock: Date; disabled?: boolean;
}) {
  const past = late({ cutoff: action.day, deadline: action.time, done: false }, clock);
  return <button className="evidence career-action" disabled={disabled} onClick={() => open(action.application.id)}>
    <span>{action.title}<small>{applicationName(action.application)}</small></span>
    <span>{past && <strong>Past due · </strong>}{when(action)}</span>
  </button>;
}

export function TodayCareer({ state, clock, open, disabled, actions }: {
  state: CareerState; clock: Date; open: Open; disabled: boolean; actions: CareerAction[];
}) {
  const rows = actions.filter(x => x.day >= ist(clock)).slice(0, 3);
  return <section aria-label="Career actions">
    <h2><BriefcaseBusiness />Career actions</h2>
    <CareerFeedback state={state} />
    {rows.map(x => <ActionRow key={x.key} action={x} open={open} clock={clock} disabled={disabled} />)}
    {state.snapshot && !state.busy && !state.error && !rows.length && <p className="career-message">No upcoming confirmed actions.</p>}
  </section>;
}

function ApplicationRow({ app, open, note, clock }: { app: Application; open: Open; note?: string; clock?: Date }) {
  const next = confirmedActions([app])[0];
  const past = next && clock && late({ cutoff: next.day, deadline: next.time, done: false }, clock);
  return <button className="evidence career-row" onClick={() => open(app.id)}>
    <span>{applicationName(app)}<small><strong>{app.stage}</strong>
      {app.profile.channel && ` · ${app.profile.channel}`}{app.profile.applied && ` · ${displayDate(app.profile.applied)}`}</small></span>
    <small>{note ?? (next && <>{next.title}<time className={past ? "overdue" : undefined}>
      {past ? "Past due" : "Next"} · {when(next)}</time></>)}</small><ChevronRight />
  </button>;
}

function pay(currency: string, amount?: string) {
  if (!amount) return "Unknown";
  const [whole, fraction] = amount.split(".");
  return `${currency} ${Number(whole).toLocaleString("en-IN")}${fraction ? "." + fraction : ""}`;
}
function offerRows(a: Application) {
  const o = a.offer!;
  const dates = (kind: Recruitment["kind"]) => a.activities.filter(x => x.kind === kind && x.status !== "Cancelled")
    .map(x => `${when(x)} · ${x.status}`).join("\n") || "Unknown";
  return [
    ["Offer status", o.status], ["Written offer", o.written], ["LOI", o.loi],
    ...Object.entries(amounts).map(([k, label]) => [label, pay(o.currency, o[k as keyof typeof amounts])]),
    ["Location", o.location ?? "Unknown"], ["Acceptance deadline", dates("Acceptance deadline")],
    ["Joining", dates("Joining")], ["Conditions", o.conditions ?? "Unknown"], ["Notes", o.notes ?? "Unknown"],
  ];
}
function Comparison({ apps, open }: { apps: Application[]; open: Open }) {
  const offers = apps.filter(a => a.offer);
  if (!offers.length) return <p className="empty">Open an application to record offer or LOI details.</p>;
  const rows = offers.map(offerRows);
  return <>
    <p>Only recorded terms are shown. Check pay periods and conditions before comparing.</p>
    <div className="offer-scroll" tabIndex={0} role="region" aria-label="Compare offers">
      <table>
        <caption>Offer comparison · annual CTC, fixed and variable pay</caption>
        <thead><tr><th scope="col">Terms</th>{offers.map(a => <th scope="col" key={a.id}>
          <button onClick={() => open(a.id)}>{applicationName(a)}<ChevronRight /></button>
        </th>)}</tr></thead>
        <tbody>{rows[0].map(([label],i) => <tr key={label}><th scope="row">{label}</th>
          {offers.map((a,j) => <td key={a.id}>{rows[j][i][1]}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </>;
}
function Onboarding({ apps, open }: { apps: Application[]; open: Open }) {
  const rows = apps.filter(a => a.checks.length || ["Offer accepted","Background verification","Onboarding","Joined"].includes(a.stage)
    || a.offer?.status === "Accepted" || a.activities.some(x =>
      ["Background verification","Training","Joining","Onboarding","Document submission"].includes(x.kind)));
  if (!rows.length) return <p className="empty">Add requirements or onboarding activities to an application.</p>;
  return rows.map(a => <section key={a.id}>
    <ApplicationRow app={a} open={open} note={count(a.checks.filter(outstanding).length, "open requirement")} />
    {a.checks.map(c => <p className="career-message" key={c.id}>{c.name} · {c.status}{c.due && ` · ${displayDate(c.due)}`}</p>)}
    {a.activities.filter(x => ["Background verification","Training","Joining","Onboarding","Document submission"].includes(x.kind))
      .map(x => <p className="career-message" key={x.id}>{x.kind} · {x.status} · {when(x)}</p>)}
  </section>);
}

function Details({ app, state, edit, tasks, openTask }: {
  app: Application; state: CareerState; edit: (draft: CareerDraft) => void; tasks: Task[]; openTask: (t: Task) => void;
}) {
  const { id, version, archived, profile } = app;
  const linked = state.snapshot?.tasks ?? [];
  function activity(x?: Recruitment, kind?: Recruitment["kind"]) {
    const options = tasks.filter(t => t.id === x?.task_id || (!t.done && !linked.some(other => other.id === t.id)));
    edit({ mode: "activity", app, activity: x, kind, tasks: options });
  }
  return <>
    <div className="page-head">
      <div><h1 tabIndex={-1}>{applicationName(app)}</h1>
        <p className="overview">{archived && "Archived · "}{app.stage} · {count(app.activities.length,"activity","activities")} · {count(app.checks.filter(outstanding).length,"open requirement")}</p>
      </div>
      {!archived && <button className="secondary" onClick={() => edit({ mode: "application", app })}>Edit application</button>}
    </div>
    <details className="career-info"><summary>Application details & stage history</summary>
      <dl>{Object.entries(fields).map(([k,label]) => {
        const value = profile[k as keyof typeof profile];
        return value && <div key={k}><dt>{label}</dt><dd>{k === "applied" ? displayDate(value) : value}</dd></div>;
      })}</dl>
      <h3>Stage history</h3>
      <ol>{app.transitions.map((e,i) => <li key={i}>{e.stage} · {eventTime(e.at)}</li>)}</ol>
    </details>
    <section>
      <h2>Activities{!archived && <button onClick={() => activity()}><Plus />Add activity</button>}</h2>
      {!app.activities.length && <p className="career-message">No recruitment activities recorded.</p>}
      {app.activities.map(x => {
        const task = tasks.find(t => t.id === x.task_id);
        return <div className="career-item" key={x.id}>
          <div><strong>{[x.kind,x.label].filter(Boolean).join(" · ")}</strong>
            <p>{x.status} · {when(x)}</p>
            {x.source && <p>Source: {x.source}</p>}
            {task && <button className="career-link" onClick={() => openTask(task)}>Task: {task.title}{task.done && " · Done"}<ChevronRight /></button>}
            {!!x.history.length && <details><summary>Previous details ({x.history.length})</summary>
              {x.history.map((e,i) => <p key={i}>{e.kind}{e.label && ` · ${e.label}`} · {e.status} · {when(e)}
                {e.source && ` · ${e.source}`} · Updated {eventTime(e.at)}</p>)}
            </details>}
          </div>
          {!archived && <button aria-label={`Edit activity: ${x.label ?? x.kind}`} onClick={() => activity(x)}>Edit</button>}
        </div>;
      })}
    </section>
    <section>
      <h2>Offer & LOI{!archived && <button onClick={() => edit({ mode: "offer", app })}>
        {app.offer ? "Edit offer" : "Record details"}</button>}</h2>
      {app.offer ? <dl>{offerRows(app).map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        : <p className="career-message">No offer details recorded.</p>}
      {!archived && app.offer && <div className="goal-actions">
        {(["Acceptance deadline","Joining"] as const).map(kind => {
          const x = app.activities.find(x => x.kind === kind && x.status !== "Cancelled");
          return <button className="secondary" key={kind} onClick={() => activity(x, kind)}>
            {x ? "Edit" : "Set"} {kind === "Joining" ? "joining date" : "acceptance deadline"}
          </button>;
        })}
      </div>}
    </section>
    <section>
      <h2>Checklist{!archived && <button onClick={() => edit({ mode: "check", app })}><Plus />Add requirement</button>}</h2>
      {!app.checks.length && <p className="career-message">No document or onboarding requirements recorded.</p>}
      {app.checks.map(c => <div className="career-item" key={c.id}>
        <div><strong>{c.name}</strong><p>{c.status}{c.due && ` · Due ${displayDate(c.due)}`}</p>{c.source && <p>Source: {c.source}</p>}</div>
        {!archived && <button aria-label={`Edit requirement: ${c.name}`} onClick={() => edit({ mode: "check", app, check: c })}>Edit</button>}
      </div>)}
    </section>
    <div className="goal-actions">
      <button disabled={state.saving} className="secondary"
        onClick={() => void state.save({ action: "archive", id, version, archived: !archived })}>
        {archived ? "Restore application" : "Archive application"}
      </button>
      {app.activities.some(x => x.task_id) && <p>Archiving clears linked deadlines. Restoring reinstates confirmed dates.</p>}
    </div>
  </>;
}

export function Career({ state, clock, selected, select, tasks, openTask }: {
  state: CareerState; clock: Date; selected: string | null; select: (id: string | null) => void;
  tasks: Task[]; openTask: (t: Task) => void;
}) {
  const [tab, setTab] = useState<typeof tabs[number]>("Overview");
  const [term, search] = useState("");
  const [draft, setDraft] = useState<CareerDraft>();
  const root = useRef<HTMLDivElement>(null);
  const { snapshot, saving } = state;
  const all = snapshot?.applications ?? [];
  const current = all.find(a => a.id === selected);
  const active = all.filter(a => !a.archived).sort((a,b) => applicationName(a).localeCompare(applicationName(b)));
  const matches = (tab === "Archived" ? all.filter(a => a.archived) : active).filter(a =>
    [a.stage,...Object.values(a.profile)].some(s => s.toLowerCase().includes(term.toLowerCase().trim())));
  const actions = confirmedActions(active);
  useLayoutEffect(() => {
    root.current?.querySelector("h1")?.focus({ preventScroll: true });
    window.scrollTo(0,0);
  }, [current?.id]);
  function edit(d?: CareerDraft) {
    state.dismiss();
    setDraft(d);
  }
  return <div className="career" ref={root}>
    <CareerFeedback state={state} />
    {!draft && state.saveError && <div className="notice" role="alert">
      <span>{state.saveError}</span>
      {!state.conflict && <button disabled={saving} onClick={state.retry}>Retry save</button>}
      <button disabled={saving} onClick={state.dismiss}>Dismiss</button>
    </div>}
    {current ? <>
      <button className="goal-back" disabled={saving} onClick={() => select(null)}><ArrowLeft />Back to {tab}</button>
      <fieldset disabled={saving}>
        <Details app={current} state={state} edit={edit} tasks={tasks} openTask={openTask} />
      </fieldset>
    </> : <>
      <div className="page-head">
        <div><h1 tabIndex={-1}>Career</h1>{snapshot && <p className="overview">{count(active.length,"application")} · {count(active.filter(a => actualOffer(a.offer)).length,"offer")} · {all.length-active.length} archived</p>}</div>
        {snapshot && <button className="solid" onClick={() => edit({ mode: "application" })}><Plus />Add application</button>}
      </div>
      {snapshot && <>
        <div role="group" aria-label="Career views" className="goal-actions goal-tabs">
          {tabs.map(t => <button key={t} aria-pressed={t === tab} onClick={() => { setTab(t); search(""); }}>{t}</button>)}
        </div>
        {tab === "Overview" ? !active.length ?
          <p className="empty">{all.length ? "All applications are archived." : "Add your first application to track dates, interviews and offers."}</p>
          : <>
            <section><h2><CalendarDays />Confirmed actions <span>{actions.length}</span></h2>
              {!actions.length && <p className="career-message">No confirmed actions. Planned and tentative dates stay in each application.</p>}
              {actions.map(x => <ActionRow key={x.key} action={x} open={select} clock={clock} />)}
            </section>
            <section><h2>Applications <span>{active.length}</span></h2>
              {active.map(a => <ApplicationRow app={a} key={a.id} open={select} clock={clock} />)}
            </section>
          </> : tab === "Offers" ? <Comparison apps={active} open={select} />
          : tab === "Onboarding" ? <Onboarding apps={active} open={select} />
          : tab === "Pipeline" ? <>
            {!active.length && <p className="empty">No applications in the pipeline.</p>}
            {stages.map(stage => {
              const group = active.filter(a => a.stage === stage);
              return !!group.length && <section key={stage}><h2>{stage}<span>{group.length}</span></h2>
                {group.map(a => <ApplicationRow key={a.id} app={a} open={select} clock={clock} />)}
              </section>;
            })}
          </> : <>
            <label>Search {tab === "Archived" ? "archived " : ""}applications<input type="search" autoComplete="off"
              value={term} onChange={e => search(e.target.value)} /></label>
            {!matches.length && <p className="empty">{term ? "No matches. Try another search." :
              tab === "Archived" ? "No archived applications." : "No current applications."}</p>}
            {matches.map(a => <ApplicationRow key={a.id} app={a} open={select} clock={clock} />)}
          </>}
      </>}
    </>}
    {draft && <CareerEditor draft={draft} state={state} close={created => {
      edit();
      if (created) select(created);
    }} />}
  </div>;
}
