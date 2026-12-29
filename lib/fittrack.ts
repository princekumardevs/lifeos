import { z } from "zod";
import { appOrigin } from "./access.ts";
import { date, ist, monday, shift } from "./tasks.ts";

// FitTrack v1 requires every key, even when the observation is missing.
const timestamp = z.iso.datetime({ precision: 3 });
export const summary = z.strictObject({
  schemaVersion: z.literal(1),
  source: z.literal("fittrack"),
  scope: z.literal("server_only"),
  generatedAt: timestamp,
  date,
  block: z.strictObject({
    program: z.literal("hybrid"), start: date, week: z.int().min(1).max(12),
  }).nullable(),
  workout: z.strictObject({
    plan: z.strictObject({
      key: z.string().regex(/^D[1-7]$/),
      kind: z.enum(["training", "rest"]),
      name: z.string().max(120),
      program: z.enum(["hybrid", "template"]).nullable(),
    }).nullable(),
    state: z.enum(["scheduled", "in_progress", "completed", "rest", "unknown"]),
    reason: z.enum(["skipped", "no_recorded_work", "unresolved"]).nullable(),
  }).refine(w => (w.state === "unknown") === (w.reason !== null) &&
    (w.state !== "rest" || w.plan?.kind === "rest") &&
    (w.state !== "scheduled" || w.plan?.kind === "training")),
  week: z.strictObject({
    start: date, end: date, completedSessions: z.int().nonnegative(), trainingDays: z.int().min(0).max(7),
  }),
  latestWeight: z.strictObject({ date, kg: z.number().min(30).max(300) }).nullable(),
  daily: z.strictObject({
    date, updatedAt: timestamp.nullable(), confirmationAt: timestamp.nullable(),
    steps: z.int().min(0).max(100000).nullable(),
    sleepHours: z.number().min(0).max(24).nullable(),
    calories: z.int().min(0).max(20000).nullable(),
    proteinG: z.number().min(0).max(1000).nullable(),
    caloriesComplete: z.boolean().nullable(),
  }).refine(d => (d.calories === null) === (d.caloriesComplete === null)).nullable(),
});
export type Summary = z.infer<typeof summary>;

export function currentDates(s: Summary, today: string) {
  return s.date === today && ist(new Date(s.generatedAt)) === today &&
    (!s.daily || s.daily.date === today) && (!s.latestWeight || s.latestWeight.date <= today) &&
    s.week.start === monday(today) && s.week.end === shift(s.week.start, 6);
}

export function fitTrackOrigin(url?: string) {
  const origin = appOrigin(url);
  return origin.startsWith("https://") ? origin : "";
}

export const healthResponse = z.strictObject({
  origin: z.string().refine(url => !!url && fitTrackOrigin(url) === url),
  summary,
});
