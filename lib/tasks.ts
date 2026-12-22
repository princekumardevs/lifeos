import { z } from "zod";
export const zone = "Asia/Kolkata";
const istOffset = 330 * 60_000;
export function ist(now = new Date()) {
  return new Date(now.valueOf() + istOffset).toISOString().slice(0, 10);
}
const date = z.iso.date().refine((s) => !s.startsWith("0000-"));
export const task = z
  .object({
    id: z.uuid(),
    title: z.string().trim().min(1).max(120),
    planned: date.nullable(),
    time: z.iso.time({ precision: -1 }).nullable(),
    cutoff: date.nullable(),
    deadline: z.iso.time({ precision: -1 }).nullable(),
    done: z.boolean(),
    version: z.int32().nonnegative(),
  })
  .strict()
  .refine((t) => (!t.time || t.planned) && (!t.deadline || t.cutoff));
export type Task = z.infer<typeof task>;
export const change = z.object({ request: z.uuid(), item: task });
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
export const snapshot = historyPage.extend({
  active: z.array(storedTask.refine((t) => !t.done)),
});
export type Snapshot = z.infer<typeof snapshot>;

export function late(t: Task, now = new Date()) {
  return (
    !!t.cutoff &&
    !t.done &&
    (t.deadline
      ? Date.parse(t.cutoff + "T" + t.deadline + ":00+05:30") < now.valueOf()
      : t.cutoff < ist(now))
  );
}

export const views = ["Today", "Inbox", "All"] as const;
export type View = (typeof views)[number];

export function missed(t: Task, today: string) {
  return !t.done && !!t.planned && t.planned < today;
}

export function inView(t: Task, view: View, today: string) {
  if (view === "All") return true;
  if (view === "Inbox") return !t.planned;
  return t.planned === today || missed(t, today) ||
    (!t.done && !!t.cutoff && t.cutoff <= today);
}

export function activeFor(items: Task[], view: View, today: string) {
  return items.filter((t) => !t.done && inView(t, view, today)).sort((a, b) =>
    (a.cutoff ?? "z").localeCompare(b.cutoff ?? "z") ||
    (a.deadline ?? "z").localeCompare(b.deadline ?? "z") ||
    (a.planned ?? "z").localeCompare(b.planned ?? "z") ||
    (a.time ?? "z").localeCompare(b.time ?? "z") ||
    a.id.localeCompare(b.id)
  );
}
