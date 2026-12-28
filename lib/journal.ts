import { z } from "zod";
import { date, ist } from "./tasks.ts";
import { evidence, periods, prompts, range, summary, type Summary } from "./reviews.ts";

export const types = ["Journal", "Reflection", "Decision", "Lesson", "Life event", "Achievement", "Personal milestone"] as const;
export const moods = ["Happy", "Calm", "Neutral", "Sad", "Anxious", "Angry", "Mixed"] as const;
export const isReview = (kind: string): kind is (typeof periods)[number] => periods.some(p => p === kind);
const kind = z.enum([...types, ...periods]);
const text = (max: number) => z.string().max(max).refine(s => !s.includes("\0"));
const flag = z.boolean();
const stamp = z.iso.datetime({ offset: true });
const version = z.int32().positive();
const title = text(160).nullable();
const metadata = { id: z.uuid(), day: date, kind, archived: flag, timeline: flag };
const body = z.array(text(20000)).min(1).max(4)
  .refine(a => a.some(s => s.trim()) && a.join("").length <= 20000);
const fields = {
  ...metadata, title, mood: z.enum(moods).nullable(), body,
};
function validWriting(r: {
  kind: string; day: string; archived: boolean; timeline: boolean; title: string | null; mood: string | null; body: string[];
}) {
  if (isReview(r.kind)) return !r.timeline && !r.archived && r.title === null && r.mood === null &&
    range(r.day, r.kind)[0] === r.day && r.body.length === prompts(r.kind).length;
  return r.body.length === 1 && (r.title === null || !!r.title.trim());
}
export const journalItem = z.strictObject({ ...fields, version: z.int32().nonnegative(), capture: flag })
  .refine(r => validWriting(r) && (!r.capture || (isReview(r.kind) && r.kind !== "Morning")));
export type JournalItem = z.infer<typeof journalItem>;
const cursor = z.strictObject({ day: date, id: z.uuid() });
export const pageSize = 20;
export const journalQuery = z.discriminatedUnion("view", [
  z.strictObject({
    view: z.literal("list"), from: date, to: date, archived: flag, timeline: flag,
    term: text(120), type: z.enum(types).nullable(), before: cursor.nullable(),
  }).refine(q => q.from <= q.to),
  z.strictObject({ view: z.literal("entry"), id: z.uuid(), revision: version.nullable() }),
  z.strictObject({ view: z.literal("review"), period: z.enum(periods), day: date, revision: version.nullable() })
    .refine(q => range(q.day, q.period)[0] === q.day),
  z.strictObject({
    view: z.literal("export"), from: date, to: date, entries: flag, reviews: flag, content: flag,
  }).refine(q => q.from <= q.to && (q.entries || q.reviews)),
]);
export type JournalQuery = z.infer<typeof journalQuery>;
export type ExportQuery = Extract<JournalQuery, { view: "export" }>;
export const journalRequest = z.strictObject({
  query: journalQuery, change: z.strictObject({ request: z.uuid(), item: journalItem }).optional(),
}).refine(r => (!r.change || (r.query.view !== "export" && r.change.item.day <= ist())) &&
  (r.query.view !== "review" || r.query.day <= ist()));
export type JournalRequest = z.infer<typeof journalRequest>;

const times = { created: stamp, edited: stamp, version };
const listRow = z.strictObject({
  id: z.uuid(), day: date, kind: z.enum(types), title, mood: z.enum(moods).nullable(),
  archived: flag, timeline: flag, ...times,
}).refine(r => r.title === null || !!r.title.trim());
const indexRow = z.strictObject({
  ...metadata, title, mood: z.enum(moods).nullable(), ...times,
  captured: stamp.nullable(),
}).refine(r => {
  if (!isReview(r.kind)) return r.captured === null && (r.title === null || !!r.title.trim());
  if (r.timeline || r.archived || r.title !== null || r.mood !== null) return false;
  if (range(r.day, r.kind)[0] !== r.day) return false;
  return r.kind === "Morning" ? r.captured === null : r.captured !== null;
});
function validRow(r: {
  id: string; day: string; kind: string; archived: boolean; timeline: boolean; title: string | null;
  mood: string | null; body: string[]; version: number; evidence: Summary | null;
}) {
  if (!validWriting(r)) return false;
  if (!isReview(r.kind)) return r.evidence === null;
  if (r.kind === "Morning") return r.evidence === null;
  return !!r.evidence && r.evidence.start === r.day && r.evidence.end === range(r.day, r.kind)[1];
}
function rowSchema<Input>(source: z.ZodType<Summary, Input>) {
  return z.strictObject({ ...fields, ...times, evidence: source.nullable() }).refine(validRow);
}
function schemas<Input>(source: z.ZodType<Summary, Input>) {
  const row = rowSchema(source);
  return z.discriminatedUnion("view", [
    z.strictObject({ view: z.literal("list"), rows: z.array(listRow).max(pageSize + 1) }),
    z.strictObject({ view: z.literal("entry"), row: row.nullable(), latest: version.nullable() })
      .refine(r => (r.row === null) === (r.latest === null) &&
        (!r.row || (r.row.version <= r.latest! && !isReview(r.row.kind)))),
    z.strictObject({
      view: z.literal("review"), row: row.nullable(), latest: version.nullable(), live: source.nullable(),
    }).refine(r => (r.row === null) === (r.latest === null) &&
      (!r.row || (r.row.version <= r.latest! && isReview(r.row.kind)))),
    z.strictObject({ view: z.literal("export"), records: z.array(z.union([indexRow, row])) }),
  ]);
}
export const databaseResult = schemas(evidence);
export const journalResult = schemas(summary);
export type JournalResult = z.infer<typeof journalResult>;
export type ListResult = Extract<JournalResult, { view: "list" }>;
export type ExportResult = Extract<JournalResult, { view: "export" }>;
export type ReviewResult = Extract<JournalResult, { view: "review" }>;
export type ReviewRow = NonNullable<ReviewResult["row"]>;
export type EntryRow = NonNullable<Extract<JournalResult, { view: "entry" }>["row"]>;
export type Writing = EntryRow | ReviewRow;
export type Stored = z.input<typeof databaseResult>;

export function matchesQuery(q: JournalQuery, result: JournalResult) {
  if (q.view === "list") {
    if (result.view !== "list") return false;
    let prev: { day: string; id: string } | null = q.before;
    return result.rows.every(r => {
      const ordered = !prev || r.day < prev.day || (r.day === prev.day && r.id < prev.id);
      prev = r;
      return ordered && r.day >= q.from && r.day <= q.to && r.archived === q.archived &&
        (!q.timeline || r.timeline) && (!q.type || r.kind === q.type);
    });
  }
  if (q.view === "export") {
    if (result.view !== "export") return false;
    return result.records.every(r => {
      const full = "body" in r;
      return full === q.content && (isReview(r.kind) ? q.reviews : q.entries) &&
        r.day >= q.from && r.day <= q.to;
    });
  }
  if (q.view === "entry") {
    if (result.view !== "entry") return false;
    if (!result.row) return result.latest === null && q.revision === null;
    return result.row.id === q.id && !isReview(result.row.kind) && result.row.evidence === null &&
      result.row.version === (q.revision ?? result.latest) && result.latest! >= result.row.version;
  }
  if (result.view !== "review") return false;
  const { row, latest, live } = result;
  const end = range(q.day, q.period)[1];
  if (q.period === "Morning" ? live !== null : !live || live.start !== q.day || live.end !== end) return false;
  if (!row) return latest === null && q.revision === null;
  if (row.day !== q.day || row.kind !== q.period || !latest || row.version > latest) return false;
  if (row.version !== (q.revision ?? latest)) return false;
  return q.period === "Morning" ? row.evidence === null
    : !!row.evidence && row.evidence.start === q.day && row.evidence.end === end;
}
