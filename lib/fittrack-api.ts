import type { SupabaseClient } from "@supabase/supabase-js";
import { authorize, privateHeaders, sameOrigin } from "./access.ts";
import { currentDates, fitTrackOrigin, summary } from "./fittrack.ts";
import { ist } from "./tasks.ts";
import { failure } from "./task-api.ts";

const limit = 16 * 1024;

function unavailable(code: string, status = 502, retry?: number) {
  const headers = new Headers(privateHeaders);
  headers.set("X-LifeOS-Error", code);
  if (retry) headers.set("Retry-After", String(retry));
  return new Response(null, { status, headers });
}

function retrySeconds(value: string | null) {
  if (!value) return 60;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 60;
}

async function readSummary(response: Response): Promise<unknown> {
  if (!response.body || Number(response.headers.get("content-length")) > limit ||
      response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") return null;
  const bytes = new Uint8Array(limit);
  const reader = response.body.getReader();
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > limit) return null;
    bytes.set(value, length);
    length += value.length;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, length)));
  } catch {
    return null;
  }
}

// Only the server route supplies configuration. Never propagate upstream errors or headers verbatim.
export async function fitTrackResponse(req: Request, db: SupabaseClient, origin: string,
  email?: string, url?: string, token?: string) {
  if (!sameOrigin(req, origin)) return unavailable("origin", 403);
  const access = await authorize(db, email);
  if (access !== 200) return failure(access);
  if (req.method !== "POST" || /[?#]/.test(req.url) ||
      (req.headers.get("content-length") ?? "0") !== "0" ||
      (req.body && !(await req.body.getReader().read()).done)) return failure(400);

  const base = fitTrackOrigin(url);
  if (!base || !token || !/^[a-f0-9]{64}$/i.test(token) || base.includes(token.toLowerCase()))
    return unavailable("configuration", 503);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${base}/api/v1/integrations/lifeos/summary`, {
      method: "GET", headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal, credentials: "omit", cache: "no-store", redirect: "manual",
    });
    if (response.status === 401) return unavailable("credential");
    if (response.status === 429) return unavailable("rate", 429, retrySeconds(response.headers.get("retry-after")));
    if (response.status !== 200 || response.redirected) return unavailable("source", 503);
    const data = await readSummary(response);
    if (data && typeof data === "object" && "schemaVersion" in data && data.schemaVersion !== 1)
      return unavailable("version");
    const parsed = summary.safeParse(data);
    if (!parsed.success || parsed.data.workout.plan?.name.toLowerCase().includes(token.toLowerCase()))
      return unavailable("payload");
    if (!currentDates(parsed.data, ist())) return unavailable("date");
    return Response.json({ origin: base, summary: parsed.data }, { headers: privateHeaders });
  } catch {
    return controller.signal.aborted ? unavailable("timeout", 504) : unavailable("network");
  } finally {
    clearTimeout(timer);
    controller.abort(); // Also stop unread error bodies and oversized streams.
  }
}
