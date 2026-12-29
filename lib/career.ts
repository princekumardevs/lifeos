import { z } from "zod";
import { date, storedTask, type Task } from "./tasks.ts";

export const stages = ["Discovered", "Interested", "Ignored", "Applied", "Assessment", "Interview",
  "Selected", "Rejected", "Withdrawn", "Offer received", "Offer accepted", "Background verification",
  "Onboarding", "Joined"] as const;
export const kinds = ["Registration deadline", "Aptitude test", "Coding assessment", "Communication assessment",
  "Group discussion", "Technical interview", "HR interview", "Document submission", "Background verification",
  "Training", "Onboarding", "Joining", "Follow-up", "Acceptance deadline", "Custom activity"] as const;
export const statuses = ["Planned", "Tentative", "Confirmed", "Rescheduled", "Completed", "Cancelled"] as const;
export const requirements = ["Resume", "Academic records", "Identity verification", "LOI", "Offer letter",
  "Background verification", "Training approval", "Joining formalities"];
export const checkStates = ["Pending", "In progress", "Submitted", "Complete", "Not required"] as const;
export const offerStates = ["Unknown", "Pending", "Received", "Accepted", "Declined", "Expired", "Rescinded"] as const;
export const letterStates = ["Unknown", "Pending", "Received", "Signed", "Not applicable"] as const;
export const amounts = { ctc: "CTC", fixed: "Fixed", variable: "Variable", bonus: "Joining bonus",
  training: "Training / probation" };
export const fields = {
  organization: "Organization", role: "Role", opportunity: "Opportunity type", channel: "Channel",
  employment: "Employment / training type", location: "Location", arrangement: "Work arrangement",
  applied: "Application date", source: "Source URL", eligibility: "Eligibility & requirements",
  registration: "Application & registration details", compensation: "Advertised compensation", notes: "Personal notes",
};
export const suggestions = {
  opportunity: ["Campus placement", "Job", "Internship", "Industrial training", "Graduate program"],
  channel: ["Campus", "Off-campus"], arrangement: ["On-site", "Hybrid", "Remote"],
};

// References and process notes only. Reject common identity/credential formats before receipt storage.
const text = (limit: number) => z.string().trim().min(1).max(limit)
  .refine(s => !/\0|\b(?:[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}|[a-z]{5}\d{4}[a-z])\b|(?:password|passwd|bank pin)\s*[:=]|data:.*;base64,/i.test(s));
const short = text(160).optional();
const notes = text(2000).optional();
const source = text(500).nullable();
const profile = z.strictObject({
  organization: short, role: short, opportunity: short, channel: short, employment: short,
  location: short, arrangement: short, applied: date.optional(), eligibility: notes, registration: notes,
  compensation: notes, notes, source: text(500).refine(s => {
    if (!/^https?:\/\/[^\s\\]+$/i.test(s) || !URL.canParse(s)) return false;
    const url = new URL(s);
    return !url.username && !url.password;
  }).optional(),
});
// Exact decimal strings preserve zero, fractional rupees and unknowns across JSONB and JS.
const money = z.string().regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/).optional();
const offer = z.strictObject({
  status: z.enum(offerStates), written: z.enum(letterStates), loi: z.enum(letterStates),
  currency: z.string().regex(/^[A-Z]{3}$/), ctc: money, fixed: money, variable: money, bonus: money,
  training: money, location: short, conditions: notes, notes,
});
const schedule = z.strictObject({
  kind: z.enum(kinds), label: text(160).nullable(), status: z.enum(statuses), day: date.nullable(),
  time: z.iso.time({ precision: -1 }).nullable(), source,
}).refine(a => !!a.day || (!a.time && a.status !== "Confirmed"));
const check = z.strictObject({ id: z.uuid(), name: text(160), status: z.enum(checkStates), due: date.nullable(), source });
const key = { id: z.uuid(), version: z.int32().nonnegative() };
const stage = z.enum(stages);
const at = z.iso.datetime({ offset: true });
const activity = schedule.safeExtend({ id: z.uuid(), task_id: z.uuid().nullable(),
  history: z.array(schedule.safeExtend({ at })) });
const application = z.strictObject({
  ...key, version: z.int32().positive(), stage, profile, archived: z.boolean(),
  transitions: z.array(z.strictObject({ stage, at })).min(1), offer: offer.nullable(),
  activities: z.array(activity), checks: z.array(check),
}).refine(a => a.transitions.at(-1)?.stage === a.stage);
export const careerItem = z.discriminatedUnion("action", [
  z.strictObject({ ...key, action: z.literal("application"), profile, stage }),
  z.strictObject({ ...key, action: z.literal("archive"), archived: z.boolean() }),
  z.strictObject({ ...key, action: z.literal("offer"), offer }),
  z.strictObject({ ...key, action: z.literal("check"), check, edit: z.boolean() }),
  z.strictObject({ ...key, action: z.literal("activity"), activity: schedule.safeExtend({ id: z.uuid() }),
    edit: z.boolean(), link: z.union([
      z.strictObject({ id: z.uuid(), version: z.int32().positive() }),
      z.strictObject({ id: z.uuid(), version: z.literal(0), title: text(120) }),
    ]).nullable() }),
]);
export const careerRequest = z.strictObject({
  change: z.strictObject({ request: z.uuid(), item: careerItem }).optional(),
});
export const careerSnapshot = z.strictObject({
  applications: z.array(application), tasks: z.array(storedTask),
}).refine(data => {
  const ids = new Set<string>(), links = new Set<string>();
  const tasks = new Map(data.tasks.map(t => [t.id, t]));
  for (const a of data.applications) {
    if (ids.has(a.id)) return false;
    ids.add(a.id);
    if (new Set(a.activities.map(x => x.id)).size !== a.activities.length ||
        new Set(a.checks.map(x => x.id)).size !== a.checks.length) return false;
    for (const x of a.activities) if (x.task_id) {
      const t = tasks.get(x.task_id);
      const expected = projectedDeadline(a.archived, x);
      if (!t || links.has(t.id) || t.cutoff !== expected.cutoff || t.deadline !== expected.deadline) return false;
      links.add(t.id);
    }
  }
  return links.size === data.tasks.length;
});
export type Application = z.infer<typeof application>;
export type Recruitment = z.infer<typeof activity>;
export type Requirement = z.infer<typeof check>;
export type Offer = z.infer<typeof offer>;
export type CareerRequest = z.infer<typeof careerRequest>;
export type CareerItem = z.infer<typeof careerItem>;
export type CareerData = z.infer<typeof careerSnapshot>;

export function applicationName(a: Application) {
  return [a.profile.organization, a.profile.role].filter(Boolean).join(" · ") || `Application ${a.id.slice(0, 8)}`;
}
export function projectedDeadline(archived: boolean, x: z.infer<typeof schedule>) {
  return !archived && x.status === "Confirmed" ? { cutoff: x.day, deadline: x.time }
    : { cutoff: null, deadline: null };
}
export function actualOffer(o: Offer | null) {
  return !!o && (["Received", "Accepted", "Declined", "Expired", "Rescinded"].includes(o.status)
    || ["Received", "Signed"].includes(o.written));
}
export function outstanding(c: Requirement) {
  return c.status !== "Complete" && c.status !== "Not required";
}
export type CareerAction = {
  key: string; application: Application; title: string; day: string; time: string | null; task: string | null;
};
export function confirmedActions(applications: Application[]) {
  const rows: CareerAction[] = [];
  for (const a of applications) {
    if (a.archived) continue;
    for (const x of a.activities) if (x.status === "Confirmed" && x.day) {
      rows.push({ key: `${a.id}:activity:${x.id}`, application: a, title: [x.kind, x.label].filter(Boolean).join(" · "),
        day: x.day, time: x.time, task: x.task_id });
    }
    for (const c of a.checks) if (outstanding(c) && c.due)
      rows.push({ key: `${a.id}:check:${c.id}`, application: a, title: c.name, day: c.due, time: null, task: null });
  }
  return rows.sort((a,b) => a.day.localeCompare(b.day) || (a.time ?? "z").localeCompare(b.time ?? "z")
    || a.key.localeCompare(b.key));
}
export function agendaActions(actions: CareerAction[], active: Task[]) {
  const tasks = new Map(active.map(t => [t.id, t]));
  // The task snapshot can already contain a newer amendment than the Career read.
  return actions.filter(x => !x.task || !tasks.has(x.task));
}
