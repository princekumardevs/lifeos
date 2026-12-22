import { z } from "zod";
export function ist(now = new Date()) {
  return new Date(now.valueOf() + 19800000).toISOString().slice(0, 10);
}
export const task = z
  .object({
    id: z.uuid(),
    title: z.string().trim().min(1).max(120),
    planned: z.iso.date().nullable(),
    time: z.iso.time({ precision: -1 }).nullable(),
    cutoff: z.iso.date().nullable(),
    deadline: z.iso.time({ precision: -1 }).nullable(),
    done: z.boolean(),
    version: z.number().int().min(0),
  })
  .strict()
  .refine((t) => (!t.time || t.planned) && (!t.deadline || t.cutoff));
export type Task = z.infer<typeof task>;
export const change = z.object({ request: z.uuid(), item: task });
export function late(t: Task, now = new Date()) {
  return (
    !!t.cutoff &&
    !t.done &&
    (t.deadline
      ? Date.parse(t.cutoff + "T" + t.deadline + ":00+05:30") < now.valueOf()
      : t.cutoff < ist(now))
  );
}
