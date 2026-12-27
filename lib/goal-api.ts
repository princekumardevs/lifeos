import type { SupabaseClient } from "@supabase/supabase-js";
import { authorize, errorStatus, privateHeaders } from "./access.ts";
import { goalRequest, goalSnapshot } from "./goals.ts";
import { failure } from "./task-api.ts";
import { ist } from "./tasks.ts";

export async function goalResponse(req: Request, db: SupabaseClient, email?: string) {
  const status = await authorize(db, email);
  if (status !== 200) return failure(status);
  const parsed = goalRequest.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return failure(400);
  const { change } = parsed.data;
  if (change) {
    const { item, request } = change;
    if (item.action === "observe" && item.day > ist()) return failure(400);
    const saved = await db.rpc("save_goal", { item, request_id: request });
    if (saved.error) return failure(["22023","23503","23505","23514"].includes(saved.error.code)
      ? 400 : errorStatus(saved.error, saved.status));
    if (saved.data !== true) return failure(500);
  }
  const result = await db.rpc("goal_snapshot");
  if (result.error) return failure(errorStatus(result.error, result.status));
  const data = goalSnapshot.safeParse(result.data);
  if (!data.success) return failure(500);
  return Response.json(data.data, { headers: privateHeaders });
}
