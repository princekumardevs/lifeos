import type { SupabaseClient } from "@supabase/supabase-js";
import { authorize, errorStatus, privateHeaders, RequestFailure } from "./access.ts";
import {
  change, cursor, historyPage, historySize, storedTask,
  type Cursor, type Task,
} from "./tasks.ts";

const columns = "id,title,planned,time,cutoff,deadline,done,version";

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

async function activeTasks(db: SupabaseClient) {
  const items: Task[] = [];
  // An edit cannot move a row across an immutable primary-key cursor.
  let after = "";
  for (;;) {
    let query = db.from("tasks").select(columns, { count: "exact" })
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

async function history(db: SupabaseClient, before?: Cursor) {
  let query = db.from("tasks").select(`${columns},updated_at`, { count: "exact" })
    .eq("done", true).order("updated_at", { ascending: false })
    .order("id", { ascending: false }).limit(historySize);
  if (before) {
    // Only validated timestamp/UUID values enter the PostgREST expression.
    // Keep the original timestamp to preserve PostgreSQL microseconds.
    const { updated_at: time, id } = before;
    query = query.or(`updated_at.lt.${time},and(updated_at.eq.${time},id.lt.${id})`);
  }
  const page = await query;
  const more = checkPage(page);
  const completed = (page.data ?? []).map((row) => {
    const { updated_at, ...item } = row;
    cursor.parse({ updated_at, id: item.id });
    return item;
  });
  return historyPage.parse({ completed, next: more ? page.data?.at(-1) : null });
}

export async function readTasks(db: SupabaseClient) {
  const [active, recent] = await Promise.all([activeTasks(db), history(db)]);
  // Ask the client to retry if a completion changed between the two reads.
  const ids = new Set(active.map((t) => t.id));
  if (recent.completed.some((t) => ids.has(t.id))) throw new RequestFailure(503);
  return { active, ...recent };
}

export const failure = (status: number) => new Response(null, { status, headers: privateHeaders });

export async function taskResponse(req: Request, db: SupabaseClient, email?: string) {
  const status = await authorize(db, email);
  if (status !== 200) return failure(status);
  const params = new URL(req.url).searchParams;
  if (req.method === "POST") {
    const parsed = change.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return failure(400);
    const { item, request } = parsed.data;
    const result = await db.rpc("save_task", { item, request_id: request });
    if (result.error) return failure(errorStatus(result.error, result.status));
    if (result.data !== true) return failure(500);
    // Return the authoritative state on the same authenticated request.
    // Repeating an unconfirmed write uses the same receipt, even if it committed.
  } else if (params.size) {
    const parsed = cursor.safeParse(Object.fromEntries(params));
    if (!parsed.success) return failure(400);
    return Response.json(await history(db, parsed.data), { headers: privateHeaders });
  }
  return Response.json(await readTasks(db), { headers: privateHeaders });
}
