import { buildPushPayload, type VapidKeys } from "@block65/webcrypto-web-push";
import { runReminderWorker, type ReminderRpc, type ReminderSend } from "../_shared/reminder-engine.ts";
import { validPushEndpoint } from "../_shared/push-endpoint.ts";

type Env = (key: string) => string | undefined;
type Transport = (url: string, init: RequestInit) => Promise<Response>;

async function authorized(req: Request, secret: string) {
  const header = req.headers.get("authorization");
  if (!/^[!-~]{32,512}$/.test(secret) || !header || header.length > 519) return false;
  const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode(value)));
  const [a, b] = await Promise.all([digest(header), digest(`Bearer ${secret}`)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function boundedJson(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty RPC body");
  const decoder = new TextDecoder();
  let size = 0, text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1_000_000) throw new Error("RPC body too large");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

function makeRpc(env: Env, transport: Transport): ReminderRpc {
  const url = new URL(env("SUPABASE_URL") ?? "");
  const key = env("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (url.protocol !== "https:" || url.username || url.password || url.href !== url.origin + "/" ||
      !/^[!-~]{20,4096}$/.test(key)) throw new Error("Invalid service configuration");
  return async (name, args = {}) => {
    const response = await transport(`${url.origin}/rest/v1/rpc/${name}`, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(4000),
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error("RPC failed");
    }
    return boundedJson(response);
  };
}

function retryAfter(value: string | null) {
  if (!value) return;
  if (/^\d+$/.test(value)) return Math.min(Number(value), 86400);
  const at = Date.parse(value);
  if (Number.isFinite(at)) return Math.ceil((at - Date.now()) / 1000);
}

async function vapidKeys(env: Env): Promise<VapidKeys> {
  const publicKey = env("VAPID_PUBLIC_KEY") ?? "";
  const privateKey = env("VAPID_PRIVATE_KEY") ?? "";
  const subject = env("VAPID_SUBJECT") ?? "";
  if (!/^B[A-Za-z0-9_-]{86}$/.test(publicKey) || !/^[A-Za-z0-9_-]{43}$/.test(privateKey) ||
      subject.length > 256 || !/^(mailto:[^\s<>@]+@[^\s<>@]+|https:\/\/[^\s<>]+)$/.test(subject))
    throw new Error("Invalid VAPID configuration");
  // Fail before claiming any deliveries if the configured pair cannot be used.
  const raw = atob(publicKey.replace(/-/g, "+").replace(/_/g, "/"));
  const coordinate = (start: number) => btoa(raw.slice(start, start + 32))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (raw.charCodeAt(0) !== 4) throw new Error("Invalid VAPID point");
  await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", x: coordinate(1), y: coordinate(33), d: privateKey,
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return { publicKey, privateKey, subject };
}

export function makeSender(keys: VapidKeys, transport: Transport): ReminderSend {
  return async (target, data, options) => {
    const endpoint = validPushEndpoint(target.endpoint);
    if (!endpoint || !/^B[A-Za-z0-9_-]{86}$/.test(target.p256dh) ||
        !/^[A-Za-z0-9_-]{22}$/.test(target.auth))
      return { type: "failed", reason: "invalid_subscription" };
    if (new TextEncoder().encode(data).length > 3993)
      return { type: "failed", reason: "payload_too_large" };
    let init;
    try {
      init = await buildPushPayload({ data, options: { ttl: options.ttlSeconds, urgency: "normal" } },
        { endpoint, expirationTime: null, keys: { p256dh: target.p256dh, auth: target.auth } }, keys);
    } catch {
      return { type: "failed", reason: "encryption_failed" };
    }
    const signal = AbortSignal.timeout(5000);
    try {
      const response = await transport(endpoint, { ...init, signal, redirect: "manual" });
      await response.body?.cancel().catch(() => undefined);
      return { type: "response", status: response.status,
        retryAfterSeconds: retryAfter(response.headers.get("retry-after")) };
    } catch {
      return { type: "indeterminate", reason: signal.aborted ? "timeout" : "network_error" };
    }
  };
}

export async function handle(req: Request, env: Env, transport: Transport) {
  const reply = (status: number) => Response.json({ ok: status === 200 }, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
  if (req.method !== "POST") return reply(405);
  if (!await authorized(req, env("LIFEOS_REMINDER_SECRET") ?? "")) return reply(401);
  let rpc: ReminderRpc | undefined;
  try {
    rpc = makeRpc(env, transport);
    const sender = makeSender(await vapidKeys(env), transport);
    const result = await runReminderWorker(rpc, sender);
    if (result.finished !== result.claimed || await rpc("reminder_heartbeat", { success: true }) !== true)
      throw new Error("Incomplete worker run");
    return reply(200);
  } catch {
    await rpc?.("reminder_heartbeat", { success: false }).catch(() => undefined);
    console.error("Reminder worker failed");
    return reply(500);
  }
}
