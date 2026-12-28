import { z } from "zod";
import { calendarRange } from "./goals.ts";
import { accepts, consistency, habit, log, scheduled, status } from "./habits.ts";
import { date, ist, shift } from "./tasks.ts";

export const periods = ["Morning", "Day", "Week", "Month", "Quarter", "Year"] as const;
export type Period = (typeof periods)[number];
export const labels = {
  Morning: "Morning reflection", Day: "Evening review", Week: "Weekly review",
  Month: "Monthly review", Quarter: "Quarterly review", Year: "Annual review",
};
export function range(day: string, period: Period): [string, string] {
  return period === "Day" || period === "Morning" ? [day, day] : calendarRange(day, period) as [string, string];
}
export function prompts(period: Period) {
  if (period === "Morning") return ["What matters today?", "What could prevent progress?", "What is the intended outcome?"];
  if (period === "Day") return ["What went well?", "What did not go as planned?", "What did I learn?", "What should change tomorrow?"];
  return ["Reflection and next steps"];
}

const count = z.int().nonnegative();
const name = z.string().min(1).max(120);
const unique = (rows: { id: string }[]) => new Set(rows.map(r => r.id)).size === rows.length;
const span = (s: { start: string; end: string }) =>
  Date.parse(s.end) - Date.parse(s.start) <= 365 * 86400000;
const totals = z.strictObject({
  done: count, eligible: count, missing: count, failed: count, partial: count,
}).refine(r => r.eligible === r.done + r.missing + r.failed + r.partial);
const metrics = {
  captured: z.iso.datetime({ offset: true }), start: date, end: date, today: date,
  tasks: z.strictObject({ distinct: count, completions: count, reopened: count, rescheduled: count })
    .refine(t => t.distinct <= t.completions && !!t.distinct === !!t.completions),
  goals: z.array(z.strictObject({
    id: z.uuid(), name, next: name.nullable(), unit: z.string().min(1).max(24).nullable(),
    points: z.array(z.strictObject({ day: date, value: z.number().min(-1e9).max(1e9) })),
    milestones: z.array(z.strictObject({ day: date, name })),
  })).refine(unique),
};
const summaryShape = z.strictObject({
  ...metrics, habits: z.array(totals.safeExtend({ id: z.uuid(), name })),
});
function validSummary(s: z.infer<typeof summaryShape>) {
  return s.today === ist(new Date(s.captured)) && s.start <= s.today && s.start <= s.end && span(s) &&
    unique(s.habits) && s.goals.every(g => (!g.points.length || !!g.unit) && [...g.points, ...g.milestones]
      .every(e => e.day >= s.start && e.day <= s.end && e.day <= s.today));
}
export const summary = summaryShape.refine(validSummary);
export type Summary = z.infer<typeof summary>;

// Freeze bounded source rows with the capture. Both live and saved v1 ratios use
// the Habits module's effective rules and current-day exclusions at capture time.
export const evidence = z.strictObject({
  ...metrics, habits: z.array(habit), logs: z.array(log.refine(l => l.version > 0)),
}).transform((s, ctx) => {
  const { habits, logs, ...rest } = s;
  const definitions = new Map(habits.map(h => [h.id, h]));
  const entries = new Map(logs.map(l => [l.id + "/" + l.day, l]));
  if (entries.size !== logs.length || definitions.size !== habits.length || logs.some(l => {
    const h = definitions.get(l.id);
    return !h || l.day < s.start || l.day > s.end || l.day > s.today || !scheduled(h, l.day) || !accepts(h, l);
  }) || !span(s) || s.today !== ist(new Date(s.captured)) || s.start > s.today || s.start > s.end) {
    ctx.addIssue({ code: "custom", message: "Invalid review sources" });
    return z.NEVER;
  }
  const days: string[] = [];
  for (let d = s.start; d <= s.end && d <= s.today; d = shift(d, 1)) days.push(d);
  return { ...rest, habits: habits.map(h => {
    let missing = 0, failed = 0, partial = 0;
    const { done, eligible } = consistency(days, s.today, day => {
      const result = status(h, day, entries.get(h.id + "/" + day));
      if (day < s.today && result === "unlogged") missing++;
      if (day < s.today && result === "partial") partial++;
      if (result === "failed") failed++;
      return result;
    });
    return { id: h.id, name: h.name, done, eligible, missing, failed, partial };
  }) };
}).pipe(summary);
export type Evidence = z.input<typeof evidence>;

export function ratio({ done, eligible }: { done: number; eligible: number }) {
  return `${done} / ${eligible} · ${eligible ? `${Math.round(100 * done / eligible)}%` : "unavailable"}`;
}
export function combined(habits: Summary["habits"]) {
  return habits.reduce((sum, h) => ({ done: sum.done + h.done, eligible: sum.eligible + h.eligible }),
    { done: 0, eligible: 0 });
}
