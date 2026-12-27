import type { SupabaseClient } from "@supabase/supabase-js";
import { authorize, errorStatus, privateHeaders } from "./access.ts";
import { habitRequest, habitSnapshot } from "./habits.ts";
import { failure } from "./task-api.ts";

export async function habitResponse(req: Request, db: SupabaseClient, email?: string) {
  const status = await authorize(db, email);
  if (status !== 200) return failure(status);
  const parsed = habitRequest.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return failure(400);
  const { day, detail, change } = parsed.data;
  if (change) {
    const saved = await db.rpc("save_habit", { item: change.item, request_id: change.request });
    if (saved.error) return failure(saved.error.code === "22023" ? 400 : errorStatus(saved.error, saved.status));
    if (saved.data !== true) return failure(500);
  }
  const result = await db.rpc("habit_day", { selected: day, detail });
  if (result.error) return failure(errorStatus(result.error, result.status));
  const data = habitSnapshot.safeParse(result.data);
  if (!data.success || data.data.day !== day || data.data.detail !== detail) return failure(500);
  return Response.json(data.data, { headers: privateHeaders });
}
