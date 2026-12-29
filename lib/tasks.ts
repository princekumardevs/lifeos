import { z } from "zod";
export const zone = "Asia/Kolkata";
const istOffset = 330 * 60_000;
export function ist(now = new Date()) {
  return new Date(now.valueOf() + istOffset).toISOString().slice(0, 10);
}
export const date = z.iso.date().refine((s) => !s.startsWith("0000-"));
export const priorities = ["none", "low", "medium", "high", "urgent"] as const;
export const categories = ["Personal", "Career", "Learning", "Health", "Projects", "Finance", "Other"];
const category = z.string().trim().min(1).max(40).regex(/^[^\r\n\0]+$/);
const time = z.iso.time({ precision: -1 }).nullable();
export const task = z
  .object({
    id: z.uuid(),
    title: z.string().trim().min(1).max(120),
    planned: date.nullable(),
    time,
    cutoff: date.nullable(),
    deadline: time,
    description: z.string().trim().min(1).max(2000).refine(s => !s.includes("\0")).nullable().optional(),
    priority: z.enum(priorities).optional(),
    category: category.nullable().optional(),
    done: z.boolean(),
    version: z.int32().nonnegative(),
  })
  .strict()
  .refine((t) => (!t.time || t.planned) && (!t.deadline || t.cutoff));
export type Task = z.infer<typeof task>;
export const focusChange = z.strictObject({
  task_id: z.uuid(), day: date, selected: z.boolean(), version: z.int32().nonnegative(),
});
export const change = z.strictObject({ request: z.uuid(), item: z.union([task, focusChange]) });
export type Change = z.infer<typeof change>;
export const historySize = 30;
export const cursor = z.object({
  updated_at: z.iso.datetime({ offset: true }),
  id: z.uuid(),
});
export type Cursor = z.infer<typeof cursor>;
export const storedTask = task.refine((t) => t.version > 0);
export const historyPage = z.object({
  completed: z.array(storedTask.refine((t) => t.done)).max(historySize),
  next: cursor.nullable(),
});
export const dayData = z.object({
  day: date,
  focus: z.object({ ids: z.array(z.uuid()).max(3), version: z.int32().nonnegative() }),
  finished: z.array(z.object({ item: storedTask, at: z.iso.datetime({ offset: true }) })),
});
export const activity = z.array(z.object({
  kind: z.enum(["completed", "reopened", "rescheduled"]), occurred_at: z.iso.datetime({ offset: true }),
  old_plan: date.nullable(), old_time: time, new_plan: date.nullable(), new_time: time,
}));
export type Activity = z.infer<typeof activity>;
export const snapshot = historyPage.extend({
  active: z.array(storedTask.refine((t) => !t.done)),
  daily: dayData.optional(),
  history: z.object({ id: z.uuid(), events: activity }).optional(),
});
export type Snapshot = z.infer<typeof snapshot>;

export function late(t: Pick<Task, "cutoff" | "deadline" | "done">, now = new Date()) {
  return (
    !!t.cutoff &&
    !t.done &&
    (t.deadline
      ? Date.parse(t.cutoff + "T" + t.deadline + ":00+05:30") < now.valueOf()
      : t.cutoff < ist(now))
  );
}

export const views = ["Today", "Inbox", "Upcoming", "All"] as const;
export type View = (typeof views)[number];

export function missed(t: Task, today: string) {
  return !t.done && !!t.planned && t.planned < today;
}

export function inView(t: Task, view: View, today: string) {
  if (view === "All") return true;
  if (view === "Inbox") return !t.planned;
  if (view === "Upcoming") return !!((t.planned && t.planned > today) || (t.cutoff && t.cutoff > today));
  return t.planned === today || missed(t, today) ||
    (!t.done && !!t.cutoff && t.cutoff <= today);
}

export function activeFor(items: Task[], view: View, today: string) {
  return items.filter((t) => !t.done && inView(t, view, today)).sort((a, b) =>
    (a.cutoff ?? "z").localeCompare(b.cutoff ?? "z") ||
    (a.deadline ?? "z").localeCompare(b.deadline ?? "z") ||
    priorities.indexOf(b.priority ?? "none") - priorities.indexOf(a.priority ?? "none") ||
    (a.planned ?? "z").localeCompare(b.planned ?? "z") ||
    (a.time ?? "z").localeCompare(b.time ?? "z") ||
    a.id.localeCompare(b.id)
  );
}

export const filters = z.strictObject({
  term: z.string().trim().max(120).refine(s => !s.includes("\0")),
  status: z.enum(["", "active", "completed"]),
  priority: z.union([z.literal(""), z.enum(priorities)]),
  category: z.union([z.literal(""), category]),
  plan: z.enum(["", "planned", "unplanned"]),
  schedule: z.enum(["", "overdue", "missed", "upcoming"]),
});
export type Filters = z.infer<typeof filters>;
export const clearFilters: Filters = { term: "", status: "", priority: "", category: "", plan: "", schedule: "" };
export const query = z.strictObject({ day: date, filters: filters.optional(), activity: z.uuid().optional() });
export type Query = z.infer<typeof query>;

export function matches(t: Task, f: Filters, now: Date) {
  const today = ist(now);
  if (f.status && t.done !== (f.status === "completed")) return false;
  if (f.plan && !!t.planned !== (f.plan === "planned")) return false;
  if (f.priority && (t.priority ?? "none") !== f.priority) return false;
  if (f.category && t.category?.toLowerCase() !== f.category.toLowerCase()) return false;
  if (f.term && ![t.title, t.description].some(s => s?.toLowerCase().includes(f.term.toLowerCase()))) return false;
  switch (f.schedule) {
    case "overdue": return late(t, now);
    case "missed": return missed(t, today);
    case "upcoming": return inView(t, "Upcoming", today);
    default: return true;
  }
}

export function shift(day: string, days: number) {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function monday(day: string) {
  return shift(day, -((new Date(day).getUTCDay() + 6) % 7));
}
export function nextMonday(day: string) {
  return shift(monday(day), 7);
}
export function reschedule(item: Task, planned: string | null): Task {
  return { ...item, planned, time: planned ? item.time : null };
}

export function agenda(items: Task[], start: string) {
  return Array.from({ length: 7 }, (_, i) => {
    const day = shift(start, i);
    return { day, tasks: items.filter(t => t.planned === day || t.cutoff === day)
      .sort((a, b) => ((a.planned === day ? a.time : a.deadline) ?? "z")
        .localeCompare((b.planned === day ? b.time : b.deadline) ?? "z") || a.id.localeCompare(b.id)) };
  });
}

export function dailyPlan(active: Task[], daily: z.infer<typeof dayData>) {
  const { day, focus, finished } = daily;
  const due: Task[] = [], selected: Task[] = [], scheduled: Task[] = [], missedPlans: Task[] = [];
  for (const t of activeFor(active, "All", day)) {
    if (t.cutoff && t.cutoff <= day) due.push(t);
    else if (focus.ids.includes(t.id)) selected.push(t);
    else if (t.planned === day) scheduled.push(t);
    else if (missed(t, day)) missedPlans.push(t);
  }
  scheduled.sort((a, b) => (a.time ?? "z").localeCompare(b.time ?? "z"));
  const open = due.length + selected.length + scheduled.length + missedPlans.length;
  // Reopened work remains actionable. Its earlier completion stays in review.
  const done = finished.filter(e => e.item.done).length;
  return { due, selected, scheduled, missedPlans, open, done, total: open + done };
}
