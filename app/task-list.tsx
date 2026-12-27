import { memo } from "react";
import { CalendarDays, Check, CircleCheck, Clock3, Flag, Inbox, ListChecks, type LucideIcon } from "lucide-react";
import { ist, late, missed, type Task, type View } from "../lib/tasks";

const shortDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
function dateLabel(date: string, today: string, time: string | null) {
  const year = date.slice(0, 4);
  const day = date === today ? "today" : shortDate.format(new Date(date)) +
    (year === today.slice(0, 4) ? "" : " " + year);
  return time ? `${day}, ${time}` : day;
}

type RowActions = {
  saving: boolean;
  edit: (item: Task) => void;
  toggle: (item: Task) => void;
};

// Most rows do not change on the planner's 15-second clock tick.
const TaskRow = memo(function TaskRow({ item, today, overdue, view, saving, edit, toggle }: RowActions & {
  item: Task;
  today: string;
  overdue: boolean;
  view: View;
}) {
  const missedPlan = missed(item, today);
  const PlanIcon = item.time ? Clock3 : item.planned ? CalendarDays : Inbox;
  return (
    <article>
      <button className="toggle-task" aria-label={"Toggle " + item.title} aria-pressed={item.done}
        title={item.done ? "Reopen task" : "Complete task"}
        disabled={saving} onClick={() => toggle(item)}>
        <span>{item.done && <Check />}</span>
      </button>
      <button className="entry" disabled={saving} onClick={() => edit(item)}>
        <span className="task-title">{item.done ? <s>{item.title}</s> : item.title}</span>
        {(item.planned || view !== "Inbox") && <span className="plan">
          <PlanIcon />
          <span>
            {missedPlan && <strong>Missed plan · </strong>}
            {item.planned && !missedPlan && "Planned "}
            {item.planned ? dateLabel(item.planned, today, item.time) : "Inbox"}
          </span>
        </span>}
        {item.cutoff && <span className={overdue ? "deadline overdue" : "deadline"}>
          <Flag /><span>{overdue ? "Overdue · " : "Due "}{dateLabel(item.cutoff, today, item.deadline)}</span>
        </span>}
      </button>
    </article>
  );
});

export function TaskList({ view, clock, rows, completed, ...actions }: RowActions & {
  view: View;
  clock: Date;
  rows: Task[];
  completed: Task[];
}) {
  const today = ist(clock);
  // Due items already form a prefix in activeFor's deadline-first order.
  const due = view === "Today" ? rows.filter((t) => t.cutoff && t.cutoff <= today) : [];
  function group(label: string, Icon: LucideIcon, items: Task[]) {
    if (!items.length) return null;
    return (
      <section aria-label={label}>
        <h2><Icon />{label}<span>{items.length}</span></h2>
        {items.map((item) => <TaskRow key={item.id} item={item} view={view}
          today={today} overdue={late(item, clock)} {...actions} />)}
      </section>
    );
  }
  return (
    <>
      {group("Due by today", Flag, due)}
      {view === "Today" ? group("Planned", CalendarDays, rows.slice(due.length))
        : view === "Inbox" ? group("Unplanned", Inbox, rows) : group("Active", ListChecks, rows)}
      {group(view === "All" ? "Completed" : "Recently completed", CircleCheck, completed)}
    </>
  );
}
