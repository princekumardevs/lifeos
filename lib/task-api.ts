import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { authorize, errorStatus, privateHeaders, RequestFailure } from "./access.ts";
import {
  activity, change, cursor, dayData, historyPage, historySize, query, storedTask,
  type Cursor, type Query, type Task,
} from "./tasks.ts";

const legacy = "id,title,planned,time,cutoff,deadline,done,version";
const columns = legacy + ",description,category,priority";
const historyRow = cursor.loose();
const requestBody = z.union([
  change.extend({ query: query.optional() }),
  z.strictObject({ query, before: cursor.strict().optional() }),
]);

// A project can cap responses below our requested limit. Use the count for
// the remaining key range, never the requested page size, to detect the end.
function checkPage(result: { error: unknown; status: number; count: number | null; data: unknown[] | null }) {
  if (result.error) throw new RequestFailure(errorStatus(result.error, result.status));
  const { data, count } = result;
  if (!data || count === null || !Number.isSafeInteger(count) ||
      count < data.length || (count > 0 && !data.length))
    throw new RequestFailure(500);
  return count > data.length;
}

async function activeTasks(db: SupabaseClient, fields: string) {
  const items: Task[] = [];
  // An edit cannot move a row across an immutable primary-key cursor.
  let after = "";
  for (;;) {
    let query = db.from("tasks").select(fields, { count: "exact" })
      .eq("done", false).order("id").limit(1000);
    if (after) query = query.gt("id", after);
    const page = await query;
    const more = checkPage(page);
    for (const row of page.data ?? []) {
      const task = storedTask.parse(row);
      if (task.done || task.id <= after) throw new RequestFailure(500);
      items.push(task);
      after = task.id;
    }
    if (!more) return items;
  }
}

async function history(db: SupabaseClient, before?: Cursor, options?: Query) {
  const f = options?.filters;
  if (f && (f.status === "active" || f.schedule === "overdue" || f.schedule === "missed"))
    return { completed: [], next: null };
  const fields = `${options ? columns : legacy},updated_at`;
  const source = f ? db.rpc("search_completed", {
    term: f.term, importance: f.priority, label: f.category, plan: f.plan,
    schedule: f.schedule, today: options.day,
  }, { count: "exact" }).select(fields) : db.from("tasks").select(fields, { count: "exact" });
  let query = source
    .eq("done", true).order("updated_at", { ascending: false })
    .order("id", { ascending: false }).limit(historySize);
  if (before) {
    // Only validated timestamp/UUID values enter the PostgREST expression.
    // Keep the original timestamp to preserve PostgreSQL microseconds.
    const { updated_at: time, id } = before;
    query = query.or(`updated_at.lt.${time},and(updated_at.eq.${time},id.lt.${id})`);
  }
  const page = await query;
  const rows = Array.isArray(page.data) ? page.data : null;
  const more = checkPage({ ...page, data: rows });
  let last: Cursor | null = null;
  const completed = (rows ?? []).map((row) => {
    const { updated_at, ...item } = historyRow.parse(row);
    last = { updated_at, id: item.id };
    return item;
  });
  return historyPage.parse({ completed, next: more ? last : null });
}

async function rpc(db: SupabaseClient, name: string, args?: Record<string, unknown>) {
  const result = await db.rpc(name, args);
  if (result.error) throw new RequestFailure(errorStatus(result.error, result.status));
  return result.data;
}

export async function readTasks(db: SupabaseClient, options?: Query) {
  const start = options ? await rpc(db, "planner_day", { target: options.day }) : null;
  const revision = options ? start?.revision : await rpc(db, "planner_revision");
  if (typeof revision !== "string") throw new RequestFailure(503);
  const [active, recent, events] = await Promise.all([
    activeTasks(db, options ? columns : legacy), history(db, undefined, options),
    options?.activity ? taskHistory(db, options.activity) : undefined,
  ]);
  if (revision !== await rpc(db, "planner_revision")) throw new RequestFailure(503);
  const ids = new Set(active.map((t) => t.id));
  if (recent.completed.some((t) => ids.has(t.id))) throw new RequestFailure(503);
  return { active, ...recent, ...(options && { daily: dayData.parse(start) }),
    ...(events && { history: { id: options?.activity, events } }) };
}

async function taskHistory(db: SupabaseClient, id: string) {
  const rows = [];
  let last = 0;
  for (;;) {
    let q = db.from("task_activity")
      .select("id,kind,occurred_at,old_plan,old_time,new_plan,new_time", { count: "exact" })
      .eq("task_id", id).order("id", { ascending: false }).limit(100);
    if (last) q = q.lt("id", last);
    const result = await q;
    const more = checkPage(result);
    rows.push(...(result.data ?? []));
    if (!more) return activity.parse(rows);
    const next = rows.at(-1)?.id;
    if (!Number.isSafeInteger(next) || next <= 0 || (last && next >= last)) throw new RequestFailure(500);
    last = next;
  }
}

export const failure = (status: number) => new Response(null, { status, headers: privateHeaders });

export async function taskResponse(req: Request, db: SupabaseClient, email?: string) {
  const status = await authorize(db, email);
  if (status !== 200) return failure(status);
  const params = new URL(req.url).searchParams;
  let options: Query | undefined;
  if (req.method === "POST") {
    const parsed = requestBody.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return failure(400);
    options = parsed.data.query;
    if (!("item" in parsed.data)) {
      const { before } = parsed.data;
      return Response.json(before ? await history(db, before, options) : await readTasks(db, options),
        { headers: privateHeaders });
    }
    const { item, request } = parsed.data;
    const result = await db.rpc("task_id" in item ? "save_focus" : "save_task", { item, request_id: request });
    if (result.error?.code === "P0002") return failure(422);
    if (result.error) return failure(errorStatus(result.error, result.status));
    if (result.data !== true) return failure(500);
    // Return the authoritative state on the same authenticated request.
    // Repeating an unconfirmed write uses the same receipt, even if it committed.
  } else if (params.size) {
    const parsed = cursor.strict().safeParse(Object.fromEntries(params));
    if (!parsed.success || params.size !== 2) return failure(400);
    return Response.json(await history(db, parsed.data), { headers: privateHeaders });
  }
  return Response.json(await readTasks(db, options), { headers: privateHeaders });
}
