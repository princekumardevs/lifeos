import { z } from "zod";
import { date, monday, shift } from "./tasks.ts";

export const routines = ["Morning", "Afternoon", "Evening", "Anytime"] as const;
export const kinds = ["boolean", "numeric", "duration", "avoidance"] as const;
export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const daily = [1, 2, 3, 4, 5, 6, 7];
const text = (max: number) => z.string().trim().min(1).max(max).refine(s => !s.includes("\0"));
const quantity = z.number().min(0).max(1_000_000_000).refine(n => Number(n.toFixed(3)) === n);
const version = z.int32().nonnegative();
const base = { id: z.uuid(), version };
const metadata = {
  name: text(120), description: text(2000).nullable(), kind: z.enum(kinds),
  start: date, routine: z.enum(routines), position: z.int().min(0).max(9999),
};
const rule = z.strictObject({
  days: z.array(z.int().min(1).max(7)).min(1).max(7).refine(a => new Set(a).size === a.length),
  target: quantity.refine(n => n > 0).nullable(), unit: text(24).nullable(),
});
const schedule = rule.extend({ effective: date });
export type Rule = z.infer<typeof rule>;
export function measured(kind: string) {
  return kind === "numeric" || kind === "duration";
}
function validRule(kind: string, r: Rule) {
  return measured(kind) ? r.target !== null && !!r.unit && (kind !== "duration" || r.unit === "min")
    : r.target === null && r.unit === null;
}
export const habit = z.strictObject({
  ...base, ...metadata, retired: date.nullable(), rules: z.array(schedule).min(1),
}).refine(h => h.version > 0 && h.rules.every((r, i) => validRule(h.kind, r) &&
  r.effective >= h.start && (!i || r.effective > h.rules[i - 1].effective)));
export type Habit = z.infer<typeof habit>;
const outcome = {
  result: z.enum(["done", "failed", "excused", "unlogged", "amount"]),
  value: quantity.nullable(),
};
export type Outcome = Pick<HabitLog, "result" | "value">;
function validOutcome(o: { result: string; value: number | null }) {
  return (o.result === "amount") === (o.value !== null);
}
export const log = z.strictObject({ ...base, day: date, ...outcome }).refine(validOutcome);
const correction = log.safeExtend({ corrected: z.iso.datetime({ offset: true }) });
export type HabitLog = z.infer<typeof log>;
export const habitItem = z.discriminatedUnion("action", [
  z.strictObject({ ...base, action: z.literal("define"), ...metadata, rule })
    .refine(i => validRule(i.kind, i.rule)),
  z.strictObject({ ...base, action: z.literal("retire") }),
  log.safeExtend({ action: z.literal("log") }),
]);
export type HabitItem = z.infer<typeof habitItem>;
export const habitRequest = z.strictObject({
  day: date, detail: z.uuid().nullable(),
  change: z.strictObject({ request: z.uuid(), item: habitItem }).optional(),
});
export type HabitRequest = z.infer<typeof habitRequest>;
export const habitSnapshot = z.strictObject({
  day: date, today: date, detail: z.uuid().nullable(), habits: z.array(habit),
  logs: z.array(log.refine(l => l.version > 0)), corrections: z.array(correction),
  streaks: z.strictObject({ current: version, longest: version }).nullable(),
}).refine(s => (!!s.detail === !!s.streaks) && (!s.streaks || s.streaks.current <= s.streaks.longest) &&
  (!s.detail || s.habits.some(h => h.id === s.detail)) &&
  s.corrections.every(c => c.id === s.detail && c.day === s.day) &&
  s.habits.every(h => (h.start > s.day || ruleOn(h, s.day)) && (h.start > s.today || ruleOn(h, s.today))) &&
  new Set(s.habits.map(h => h.id)).size === s.habits.length &&
  new Set(s.logs.map(l => l.id + l.day)).size === s.logs.length &&
  s.logs.every(l => {
    const h = s.habits.find(h => h.id === l.id);
    return h && (l.day === s.day || l.id === s.detail) && l.day <= s.today && scheduled(h, l.day) && accepts(h, l);
  }));
export type HabitSnapshot = z.infer<typeof habitSnapshot>;

export function ruleOn(h: Habit, day: string) {
  return h.rules.findLast(r => r.effective <= day);
}
export function scheduled(h: Habit, day: string) {
  return (!h.retired || day < h.retired) && !!ruleOn(h, day)?.days.includes(new Date(day).getUTCDay() || 7);
}
export function accepts(h: Habit, o: Outcome) {
  return o.result === "amount" ? measured(h.kind) : o.result !== "done" || !measured(h.kind);
}
export function status(h: Habit, day: string, entry?: Outcome) {
  if (!scheduled(h, day)) return "rest";
  if (entry?.result !== "amount") return entry?.result ?? "unlogged";
  if (!entry.value) return "failed";
  return entry.value >= ruleOn(h, day)!.target! ? "done" : "partial";
}
export type HabitStatus = ReturnType<typeof status>;
function monthStart(day: string) {
  return day.slice(0, 8) + "01";
}
export function period(day: string, week = false) {
  const start = week ? monday(day) : monthStart(day);
  const last = new Date(start);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const length = week ? 7 : last.getUTCDate();
  return Array.from({ length }, (_, i) => shift(start, i));
}
export function consistency(days: string[], today: string, state: (day: string) => HabitStatus) {
  let done = 0, eligible = 0;
  for (const day of days) {
    const result = state(day);
    if (day > today || result === "rest" || result === "excused" ||
      (day === today && (result === "partial" || result === "unlogged"))) continue;
    eligible++;
    if (result === "done") done++;
  }
  return { done, eligible, percent: eligible ? Math.round(100 * done / eligible) : null };
}

// Preview equivalent of the lifetime aggregate in habit_day. Cloud sends only the two totals.
export function streaks(h: Habit, logs: HabitLog[], today: string) {
  const entries = new Map(logs.filter(l => l.id === h.id).map(l => [l.day, l]));
  let current = 0, longest = 0;
  for (let day = h.start; day <= today && (!h.retired || day < h.retired); day = shift(day, 1)) {
    const result = status(h, day, entries.get(day));
    if (result === "done") longest = Math.max(longest, ++current);
    else if (day < today && result !== "rest" && result !== "excused") current = 0;
  }
  return { current, longest };
}
