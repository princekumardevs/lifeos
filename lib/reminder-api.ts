import type { SupabaseClient } from "@supabase/supabase-js";
import { authorize, errorStatus, privateHeaders } from "./access.ts";
import {
  encodeBase64Url, reminderRequest, reminderSnapshot, validPushDevice, validVapidPublicKey,
} from "./reminders.ts";
import { failure } from "./task-api.ts";

const invalid = ["22023", "23503", "23505", "23514"];

export async function pushEndpointHash(endpoint: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(endpoint));
  return encodeBase64Url(new Uint8Array(digest));
}

function rpcFailure(error: { code?: string } | null, status?: number) {
  return failure(invalid.includes(error?.code ?? "") ? 400 : errorStatus(error, status));
}

async function readRequest(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, text = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return JSON.parse(text + decoder.decode()) as unknown;
      size += value.byteLength;
      if (size > 8192) return null;
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function reminderResponse(req: Request, db: SupabaseClient, email?: string) {
  const status = await authorize(db, email);
  if (status !== 200) return failure(status);
  const parsed = reminderRequest.safeParse(await readRequest(req));
  if (!parsed.success) return failure(400);
  const request = parsed.data;
  if ("settings" in request) {
    const saved = await db.rpc("save_reminder_settings", {
      item: request.settings.item, request_id: request.settings.request,
    });
    if (saved.error) return rpcFailure(saved.error, saved.status);
    if (saved.data !== true) return failure(500);
  } else if ("device" in request) {
    const item = await validPushDevice(request.device.item);
    if (!item) return failure(400);
    const saved = await db.rpc("register_push_device", {
      item, device_hash: await pushEndpointHash(item.endpoint), request_id: request.device.request,
    });
    if (saved.error) return rpcFailure(saved.error, saved.status);
    if (saved.data !== true) return failure(500);
  } else if ("removeDevice" in request) {
    const saved = await db.rpc("remove_push_device", {
      target_device: request.removeDevice.id, request_id: request.removeDevice.request,
    });
    if (saved.error) return rpcFailure(saved.error, saved.status);
    if (saved.data !== true) return failure(500);
  } else if ("testDevice" in request) {
    const saved = await db.rpc("queue_test_reminder", {
      target_device: request.testDevice.id, request_id: request.testDevice.request,
    });
    if (saved.error) return rpcFailure(saved.error, saved.status);
    if (saved.data !== true) return failure(500);
  }
  const result = await db.rpc("reminder_snapshot");
  if (result.error) return rpcFailure(result.error, result.status);
  if (!result.data || typeof result.data !== "object" || Array.isArray(result.data))
    return failure(500);
  const data = reminderSnapshot.safeParse({
    ...result.data,
    vapidPublicKey: validVapidPublicKey(process.env.VAPID_PUBLIC_KEY),
  });
  if (!data.success) return failure(500);
  return Response.json(data.data, { headers: privateHeaders });
}
