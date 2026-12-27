import { z } from "zod";
import { date, monday, shift, storedTask } from "./tasks.ts";

const text = (max: number) => z.string().trim().min(1).max(max).refine(s => !s.includes("\0"));
const amount = z.number().min(-1e9).max(1e9).refine(n => Number(n.toFixed(3)) === n);
const version = z.int32().nonnegative();
const stamp = z.iso.datetime({ offset: true });
const key = { id: z.uuid(), version };
const fields = {
  name: text(120), description: text(2000).nullable(), why: text(1000).nullable(), category: text(40),
  start: date, due: date.nullable(), position: z.int().min(0).max(9999),
  kind: z.enum(["numeric", "milestone"]), baseline: amount.nullable(), target: amount.nullable(), unit: text(24).nullable(),
};
const definition = z.strictObject(fields).refine(g => (!g.due || g.start <= g.due) &&
  (g.kind === "numeric" ? g.baseline !== null && g.target !== null && g.baseline !== g.target && !!g.unit
    : g.baseline === null && g.target === null && g.unit === null));
const point = { entry: z.uuid(), day: date, value: amount, note: text(1000).nullable() };
const step = { step: z.uuid(), name: text(120), due: date.nullable(), position: fields.position };
const vision = { year: z.int().min(1).max(9999), statement: text(1000).nullable(), version };
export const goalItem = z.discriminatedUnion("action", [
  definition.safeExtend({ ...key, action: z.literal("define") }),
  z.strictObject({ ...key, action: z.literal("archive"), archived: z.boolean() }),
  z.strictObject({ ...key, action: z.literal("observe"), ...point, correction: z.boolean() }),
  z.strictObject({ ...key, action: z.literal("milestone"), ...step, edit: z.boolean() }),
  z.strictObject({ ...key, action: z.literal("complete"), step: z.uuid(), done: z.boolean() }),
  z.strictObject({ ...key, action: z.literal("shelve"), step: z.uuid(), archived: z.boolean() }),
  z.strictObject({ ...key, action: z.literal("link"), source: z.enum(["task", "habit"]), ref: z.uuid(), linked: z.boolean() }),
  z.strictObject({ action: z.literal("vision"), ...vision }),
]);
export type GoalItem = z.infer<typeof goalItem>;
export const goalRequest = z.strictObject({
  change: z.strictObject({ request: z.uuid(), item: goalItem }).optional(),
});
export type GoalRequest = z.infer<typeof goalRequest>;

const milestone = z.strictObject({
  ...step, archived: z.boolean(), events: z.array(z.strictObject({ done: z.boolean(), at: stamp })),
}).refine(m => m.events.every((e, i) => e.done === (i % 2 === 0)));
const observation = z.strictObject({ ...point, seq: z.int32().positive(), at: stamp });
export type Observation = z.infer<typeof observation>;
export type Milestone = z.infer<typeof milestone>;
const distinct = (ids: (string | number)[]) => new Set(ids).size === ids.length;
const goal = definition.safeExtend({
  id: z.uuid(), version: z.int32().positive(), archived: z.boolean(),
  milestones: z.array(milestone), observations: z.array(observation),
  tasks: z.array(z.uuid()), habits: z.array(z.uuid()),
}).refine(g => distinct(g.tasks) && distinct(g.habits) && distinct(g.milestones.map(m => m.step)) &&
  g.observations.every((o, i) => g.kind === "numeric" && o.day >= g.start && o.seq <= g.version &&
    o.seq > (g.observations[i - 1]?.seq ?? 1)));
export type Goal = z.infer<typeof goal>;
export const goalSnapshot = z.strictObject({
  today: date, goals: z.array(goal), tasks: z.array(storedTask),
  visions: z.array(z.strictObject({ ...vision, version: z.int32().positive() })),
}).refine(s => {
  const ids = new Set(s.goals.flatMap(g => g.tasks));
  return distinct(s.goals.map(g => g.id)) && distinct(s.visions.map(v => v.year)) &&
    ids.size === s.tasks.length && distinct(s.tasks.map(t => t.id)) && s.tasks.every(t => ids.has(t.id)) &&
    s.goals.every(g => g.observations.every(o => o.day <= s.today));
});
export type GoalSnapshot = z.infer<typeof goalSnapshot>;

export function locked(g: Goal) {
  return g.observations.length > 0 || g.milestones.some(m => m.events.length > 0);
}
export function completed(m: Milestone) {
  return m.events.at(-1)?.done ?? false;
}
// Input is in goal version order. Updating a Map value keeps its original insertion position.
export function readings(rows: Observation[]) {
  const latest = new Map<string, Observation>();
  for (const row of rows) latest.set(row.entry, row);
  return [...latest.values()].sort((a, b) => a.day.localeCompare(b.day));
}
export function progress(g: Goal) {
  const steps = g.milestones.filter(m => !m.archived)
    .sort((a,b) => a.position - b.position || a.step.localeCompare(b.step));
  const done = steps.filter(completed).length;
  const points = readings(g.observations);
  const current = points.at(-1)?.value ?? g.baseline;
  // Subtract in integer thousandths to keep decimal endpoints exact.
  const scaled = (n: number) => Math.round(n * 1000);
  const ratio = g.kind === "numeric"
    ? (scaled(current!) - scaled(g.baseline!)) / (scaled(g.target!) - scaled(g.baseline!))
    : steps.length ? done / steps.length : null;
  return { steps, done, next: steps.find(m => !completed(m)), points, current, ratio,
    reached: ratio !== null && ratio >= 1, bar: ratio === null ? null : Math.max(0, Math.min(1, ratio)) };
}

export function overlaps(g: Pick<Goal, "start" | "due">, from: string, to: string) {
  return (!to || g.start <= to) && (!from || !g.due || g.due >= from);
}
export function calendarRange(day: string, period: string) {
  if (period === "Week") {
    const start = monday(day);
    return [start, shift(start, 6)];
  }
  const months = period === "Year" ? 12 : period === "Quarter" ? 3 : 1;
  const d = new Date(day);
  d.setUTCMonth(Math.floor(d.getUTCMonth() / months) * months, 1);
  const start = d.toISOString().slice(0, 10);
  d.setUTCMonth(d.getUTCMonth() + months, 0);
  return [start, d.toISOString().slice(0, 10)];
}
