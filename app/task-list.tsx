import { memo, useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, CalendarX2, Check, CircleCheck, Clock3, Ellipsis, Flag, Inbox, ListChecks, Plus, Star, X, type LucideIcon } from "lucide-react";
import { agenda, dailyPlan, date, ist, late, missed, nextMonday, reschedule, shift, type Change, type Snapshot, type Task, type View } from "../lib/tasks";
import { eventTime } from "./task-editor";
import { displayDate } from "./display-date";
import { ActionRow } from "./career";
import type { CareerAction } from "../lib/career";

function dateLabel(date: string, today: string, time: string | null) {
  const day = date === today ? "today" : displayDate(date, today);
  return time ? `${day}, ${time}` : day;
}

type RowActions = {
  saving: boolean;
  edit: (item: Task) => void;
  save: (item: Change["item"]) => void;
  actions: (item: Task) => void;
};

// Most rows do not change on the planner's 15-second clock tick.
const TaskRow = memo(function TaskRow({ item, today, overdue, view, saving, edit, save, actions, focused, planDay }: RowActions & {
  item: Task;
  today: string;
  overdue: boolean;
  focused: boolean;
  planDay?: string;
  view: View;
}) {
  const missedPlan = missed(item, today);
  const impliedPlan = !!planDay && item.planned === planDay && !missedPlan;
  const showPlan = impliedPlan ? !!item.time : !!item.planned || view !== "Inbox";
  const PlanIcon = item.time ? Clock3 : item.planned ? CalendarDays : Inbox;
  return (
    <article>
      <button className="toggle-task" aria-label={"Toggle " + item.title} aria-pressed={item.done}
        title={item.done ? "Reopen task" : "Complete task"}
        disabled={saving} onClick={() => save({ ...item, done: !item.done })}>
        <span>{item.done && <Check />}</span>
      </button>
      <button className="entry" disabled={saving} onClick={() => edit(item)}>
        <span className="task-title">{item.done ? <s>{item.title}</s> : item.title}</span>
        {(focused || item.category || (item.priority && item.priority !== "none")) && <span className="attributes">
          {focused && <strong><Star />Focus</strong>}
          {item.priority && item.priority !== "none" && <span data-priority={item.priority}>{item.priority} priority</span>}
          {item.category && <span>{item.category}</span>}
        </span>}
        {showPlan && <span className="plan">
          <PlanIcon />
          <span>
            {missedPlan && <strong>Missed plan · </strong>}
            {impliedPlan ? item.time : item.planned ? <>
              {!missedPlan && "Planned "}{dateLabel(item.planned, today, item.time)}
            </> : "Inbox"}
          </span>
        </span>}
        {item.cutoff && <span className={overdue ? "deadline overdue" : "deadline"}>
          <Flag /><span>{overdue ? "Overdue · " : "Due "}{dateLabel(item.cutoff, today, item.deadline)}</span>
        </span>}
      </button>
      <button className="options" aria-label={`Actions for ${item.title}`} aria-haspopup="dialog"
        disabled={saving} onClick={() => actions(item)}><Ellipsis /></button>
    </article>
  );
});

type Daily = NonNullable<Snapshot["daily"]>;

export function TaskList({ view, clock, rows, completed, daily, plan, week, review, add, career, openCareer, ...actions }: Omit<RowActions, "actions"> & {
  career: CareerAction[];
  openCareer: (id: string) => void;
  view: View;
  clock: Date;
  rows: Task[];
  completed: Task[];
  daily?: Daily;
  plan?: ReturnType<typeof dailyPlan>;
  review: boolean;
  week: string;
  add: (day: string) => void;
}) {
  const today = ist(clock);
  const [menu, setMenu] = useState<Task | null>(null);
  function group(label: string, Icon: LucideIcon, items: Task[], day?: string) {
    if (!items.length && !day) return null;
    const events = day ? career.filter(x => x.day === day) : [];
    const entries: (Task | CareerAction)[] = [...items, ...events];
    if (events.length) {
      const time = (x: Task | CareerAction) => ("key" in x || x.planned === day ? x.time : x.deadline) ?? "z";
      entries.sort((a,b) => time(a).localeCompare(time(b)));
    }
    return (
      <section aria-label={label} key={day ?? label} className={day ? "agenda" : undefined}
        id={day && `agenda-${day}`} tabIndex={day ? -1 : undefined}>
        <h2><Icon />{label}<span>{items.length + events.length}</span>
          {day && <button aria-label={`Add task for ${displayDate(day)}`} disabled={actions.saving} onClick={() => add(day)}><Plus /></button>}
        </h2>
        {entries.map((item) => "key" in item ?
          <ActionRow key={item.key} action={item} open={openCareer} clock={clock} disabled={actions.saving} />
          : day && item.cutoff === day && item.planned && item.planned !== day &&
          item.planned >= week && item.planned < shift(week, 7) ?
          <button key={item.id} className="deadline-link deadline" disabled={actions.saving} onClick={() => actions.edit(item)}>
            <Flag />{late(item, clock) ? "Overdue" : "Deadline"} {item.deadline} · {item.title}
          </button> : <TaskRow key={item.id} item={item} view={view}
          planDay={items === plan?.scheduled ? daily?.day : day}
          today={today} overdue={late(item, clock)} focused={items !== plan?.selected && !!daily?.focus.ids.includes(item.id)}
          actions={setMenu} {...actions} />)}
      </section>
    );
  }
  return (
    <>
      {view === "Upcoming" ? agenda(rows, week).map(({ day, tasks }) => {
        const weekday = day === today ? "Today" : day === shift(today, 1) ? "Tomorrow"
          : new Date(day).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
        return group(`${weekday} · ${displayDate(day, today)}`, CalendarDays, tasks, day);
      }) : view === "Today" ? plan && daily && <>
        {review && <section aria-label="Recorded completions">
          <h2><CircleCheck />Completed on this day<span>{daily.finished.length}</span></h2>
          {!daily.finished.length && <p>No completions recorded for this date.</p>}
          {daily.finished.map(({ item, at }) => <button className="evidence" key={item.id}
            onClick={() => actions.edit(item)} disabled={actions.saving}>
            <span>{item.title}{daily.focus.ids.includes(item.id) && " · Focus"}</span>
            <small>{eventTime(at)}{!item.done && " · Reopened"}</small>
          </button>)}
        </section>}
        {group(review ? "Still open · due by this day" : "Overdue & due today", Flag, plan.due)}
        {group(review ? "Still open · focus" : "Today's focus", Star, plan.selected)}
        {group(review ? "Still open · scheduled" : "Scheduled today", CalendarDays, plan.scheduled)}
        {group("Missed plans", CalendarX2, plan.missedPlans)}
        {!review && plan.done > 0 && <details className="completed" key={today}>
          <summary><CircleCheck />Completed today <span>{plan.done}</span></summary>
          {daily.finished.filter(e => e.item.done).map(({ item }) =>
            <TaskRow key={item.id} item={item} view={view} today={today} overdue={false}
              focused={daily.focus.ids.includes(item.id)} actions={setMenu} {...actions} />)}
        </details>}
      </> : <>
        {view === "Inbox" ? group("Unplanned", Inbox, rows) : group("Active", ListChecks, rows)}
        {group("Completed", CircleCheck, completed)}
      </>}
      {menu && <TaskActions item={menu} today={today} daily={daily} close={() => setMenu(null)} {...actions} />}
    </>
  );
}

function TaskActions({ item, today, daily, close, edit, save, saving }: Omit<RowActions, "actions"> & {
  item: Task; today: string; daily?: Daily; close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const focused = daily?.focus.ids.includes(item.id);
  function move(day: string | null) {
    close();
    if (item.planned !== day) save(reschedule(item, day));
  }
  return <dialog ref={ref} aria-labelledby="actions-title" onCancel={close} className="quick-actions">
    <div className="editor-head"><h2 id="actions-title">{item.title}</h2>
      <button aria-label="Close actions" onClick={close}><X /></button>
    </div>
    <fieldset disabled={saving}>
      <button onClick={() => { close(); edit(item); }}>Edit task</button>
      {daily?.day === today && (focused || !item.done) &&
        <button disabled={!focused && daily.focus.ids.length === 3} onClick={() => {
          close();
          save({ task_id: item.id, selected: !focused, day: today, version: daily.focus.version });
        }}><Star />{focused ? "Remove from focus" : daily.focus.ids.length === 3 ? "Focus full · remove one first" : "Add to today's focus"}</button>}
      <p>Reschedule plan · IST</p>
      <button onClick={() => move(today)}>Today</button>
      <button onClick={() => move(shift(today, 1))}>Tomorrow</button>
      <button onClick={() => move(nextMonday(today))}>Next Monday · {displayDate(nextMonday(today), today)}</button>
      <form onSubmit={e => {
        e.preventDefault();
        const value = date.safeParse(new FormData(e.currentTarget).get("day"));
        if (value.success) move(value.data);
      }}>
        <label htmlFor="move-day">Another date</label>
        <div className="actions"><input type="date" id="move-day" name="day" max="9999-12-31" required />
          <button className="secondary">Move</button></div>
      </form>
      {item.planned && <button onClick={() => move(null)}><Inbox />Remove plan · return to Inbox</button>}
    </fieldset>
  </dialog>;
}
