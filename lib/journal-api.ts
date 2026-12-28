import type { SupabaseClient } from "@supabase/supabase-js";
import { authorize, errorStatus, privateHeaders } from "./access.ts";
import { databaseResult, journalRequest, journalResult, matchesQuery } from "./journal.ts";
import { failure } from "./task-api.ts";

const invalid = ["22023", "23503", "23505", "23514"];

export async function journalResponse(req: Request, db: SupabaseClient, email?: string) {
  const status = await authorize(db, email);
  if (status !== 200) return failure(status);
  const parsed = journalRequest.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return failure(400);
  const { query, change } = parsed.data;
  if (change) {
    const saved = await db.rpc("save_journal", { item: change.item, request_id: change.request });
    if (saved.error) return failure(invalid.includes(saved.error.code) ? 400 : errorStatus(saved.error, saved.status));
    if (saved.data !== true) return failure(500);
  }
  const result = await db.rpc("read_journal", { q: query });
  if (result.error) return failure(invalid.includes(result.error.code) ? 400 : errorStatus(result.error, result.status));
  const stored = databaseResult.safeParse(result.data);
  if (!stored.success) return failure(500);
  const data = journalResult.safeParse(stored.data);
  if (!data.success || !matchesQuery(query, data.data)) return failure(500);
  return Response.json(data.data, { headers: privateHeaders });
}
