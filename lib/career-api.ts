import type { SupabaseClient } from "@supabase/supabase-js";
import { authorize, errorStatus, privateHeaders } from "./access.ts";
import { careerRequest, careerSnapshot } from "./career.ts";
import { failure } from "./task-api.ts";

export async function careerResponse(req: Request, db: SupabaseClient, email?: string) {
  const status = await authorize(db, email);
  if (status !== 200) return failure(status);
  const parsed = careerRequest.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return failure(400);
  const change = parsed.data.change;
  if (change) {
    const saved = await db.rpc("save_career", { item: change.item, request_id: change.request });
    if (saved.error) return failure(saved.error.code === "23505" ? 409 :
      ["22023","23503","23514"].includes(saved.error.code) ? 400 : errorStatus(saved.error, saved.status));
    if (saved.data !== true) return failure(500);
  }
  const result = await db.rpc("career_snapshot");
  if (result.error) return failure(errorStatus(result.error, result.status));
  const data = careerSnapshot.safeParse(result.data);
  if (!data.success) return failure(500);
  return Response.json(data.data, { headers: privateHeaders });
}
