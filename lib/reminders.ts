import { z } from "zod";
import { date, zone } from "./tasks.ts";
import { validPushEndpoint } from "../supabase/functions/_shared/push-endpoint.ts";
export { validPushEndpoint };

export const reminderTime = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/);
export const reminderCategories = [
  "task_plan", "task_deadline", "habits", "morning_review", "evening_review", "weekly_review",
] as const;
export type ReminderCategory = (typeof reminderCategories)[number];
export const historyCategories = [...reminderCategories, "test"] as const;
export type HistoryCategory = (typeof historyCategories)[number];
export const deliveryStates = [
  "scheduled", "deferred", "claimed", "accepted", "failed", "expired", "cancelled", "skipped", "indeterminate",
] as const;
export type DeliveryState = (typeof deliveryStates)[number];

export const categoryLabels: Record<HistoryCategory, string> = {
  task_plan: "Planned task",
  task_deadline: "Task deadline",
  habits: "Habit",
  morning_review: "Morning reflection",
  evening_review: "Evening review",
  weekly_review: "Weekly review",
  test: "Test notification",
};

export const stateLabels: Record<DeliveryState, string> = {
  scheduled: "Scheduled",
  deferred: "Deferred by quiet hours",
  claimed: "Claimed",
  accepted: "Provider accepted",
  failed: "Failed",
  expired: "Expired",
  cancelled: "Cancelled",
  skipped: "Skipped",
  indeterminate: "Delivery indeterminate",
};

export const reasonLabels: Record<string, string> = {
  source_changed: "Schedule or source changed",
  source_missing: "Source removed",
  completed: "Completed before delivery",
  disabled: "Reminders disabled",
  device_unavailable: "Device unavailable",
  device_removed: "Device removed",
  device_replaced: "Device replaced",
  device_revoked: "Device subscription revoked",
  habit_logged: "Habit already logged",
  habit_not_scheduled: "Habit not scheduled",
  habit_retired: "Habit retired",
  review_recorded: "Review already saved",
  quiet_hours: "Quiet hours",
  lease_expired: "Worker interrupted before confirmation",
  attempts_exhausted: "Retry limit reached",
  expires_before_retry: "No time remains before expiry",
  expired: "Expired before delivery",
  subscription_gone: "Push subscription is no longer registered",
  redirect_blocked: "Push service redirect was not followed",
  payload_too_large: "Notification payload exceeded the limit",
  encryption_failed: "Notification could not be encrypted",
  invalid_subscription: "Device subscription data was rejected",
  timeout: "Push request timed out",
  network_error: "Network outcome was not confirmed",
  provider_error: "Push service error",
  time_budget: "Worker time limit reached; retry scheduled",
};

const check = z.boolean();
const localTime = z.strictObject({ enabled: check, time: reminderTime });
export const reminderSettings = z.strictObject({
  version: z.int32().nonnegative(),
  enabled: check,
  quietEnabled: check,
  quietStart: reminderTime,
  quietEnd: reminderTime,
  taskPlan: localTime,
  taskDeadline: z.strictObject({
    enabled: check,
    leadMinutes: z.int().min(0).max(10080),
  }),
  habits: localTime,
  morningReview: localTime,
  eveningReview: localTime,
  weeklyReview: localTime,
}).refine((s) => !s.quietEnabled || s.quietStart !== s.quietEnd, {
  message: "Quiet hours need different start and end times",
  path: ["quietEnd"],
});
export type ReminderSettings = z.infer<typeof reminderSettings>;

export const defaultReminderSettings: ReminderSettings = {
  version: 0,
  enabled: false,
  quietEnabled: false,
  quietStart: "22:00",
  quietEnd: "07:00",
  taskPlan: { enabled: true, time: "09:00" },
  taskDeadline: { enabled: true, leadMinutes: 30 },
  habits: { enabled: true, time: "09:00" },
  morningReview: { enabled: true, time: "07:00" },
  eveningReview: { enabled: true, time: "21:00" },
  weeklyReview: { enabled: true, time: "19:00" },
};

export const pushDeviceItem = z.strictObject({
  id: z.uuid(),
  name: z.string().trim().min(1).max(60).regex(/^[^\u0000-\u001f\u007f]+$/),
  endpoint: z.string().min(20).max(2048),
  p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
  auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
});
export type PushDeviceItem = z.infer<typeof pushDeviceItem>;

export const reminderDevice = z.strictObject({
  id: z.uuid(),
  name: z.string().min(1).max(60),
  state: z.enum(["active", "revoked"]),
  createdAt: z.iso.datetime({ offset: true }),
  lastUsedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type ReminderDevice = z.infer<typeof reminderDevice>;

export const reminderHistoryItem = z.strictObject({
  category: z.enum(historyCategories),
  localDay: date,
  dueAt: z.iso.datetime({ offset: true }),
  state: z.enum(deliveryStates),
  attemptCount: z.int().min(0).max(10),
  reason: z.string().max(80).regex(/^[a-z0-9_]+$/).nullable(),
  deviceName: z.string().min(1).max(60),
  updatedAt: z.iso.datetime({ offset: true }),
  nextAttemptAt: z.iso.datetime({ offset: true }).nullable(),
});
export type ReminderHistoryItem = z.infer<typeof reminderHistoryItem>;

export const reminderSnapshot = z.strictObject({
  settings: reminderSettings,
  devices: z.array(reminderDevice).max(20),
  history: z.array(reminderHistoryItem).max(50),
  health: z.strictObject({
    lastAttemptAt: z.iso.datetime({ offset: true }).nullable(),
    lastSuccessAt: z.iso.datetime({ offset: true }).nullable(),
    healthy: z.boolean(),
  }),
  vapidPublicKey: z.string().refine(value => !!validVapidPublicKey(value)).nullable(),
});
export type ReminderSnapshot = z.infer<typeof reminderSnapshot>;

export const reminderRequest = z.union([
  z.strictObject({}),
  z.strictObject({ settings: z.strictObject({ request: z.uuid(), item: reminderSettings }) }),
  z.strictObject({ device: z.strictObject({ request: z.uuid(), item: pushDeviceItem }) }),
  z.strictObject({ removeDevice: z.strictObject({ request: z.uuid(), id: z.uuid() }) }),
  z.strictObject({ testDevice: z.strictObject({ request: z.uuid(), id: z.uuid() }) }),
]);
export type ReminderRequest = z.infer<typeof reminderRequest>;

const base64url = /^[A-Za-z0-9_-]+$/;

export function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!base64url.test(value) || value.length % 4 === 1) return null;
  try {
    const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

export function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function validVapidPublicKey(value: string | undefined | null): string | null {
  if (!value || !/^[A-Za-z0-9_-]{87}$/.test(value)) return null;
  const bytes = decodeBase64Url(value);
  return bytes && bytes.length === 65 && bytes[0] === 0x04 ? value : null;
}

export async function validPushKeys(p256dh: string, auth: string): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) return false;
  const publicBytes = decodeBase64Url(p256dh);
  const authBytes = decodeBase64Url(auth);
  if (!publicBytes || publicBytes.length !== 65 || publicBytes[0] !== 0x04 ||
      !authBytes || authBytes.length !== 16) return false;
  try {
    await crypto.subtle.importKey("raw", publicBytes, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return true;
  } catch {
    return false;
  }
}

export async function validPushDevice(item: PushDeviceItem): Promise<PushDeviceItem | null> {
  const endpoint = validPushEndpoint(item.endpoint);
  if (!endpoint || !await validPushKeys(item.p256dh, item.auth)) return null;
  return { ...item, endpoint };
}

export function reminderDeviceName(userAgent: string, platform = ""): string {
  const android = /Android/i.test(userAgent);
  const windows = /Windows/i.test(userAgent) || /Win/i.test(platform);
  const edge = /Edg(e|A)?\//i.test(userAgent);
  const chrome = /Chrome\//i.test(userAgent) && !edge;
  const browser = edge ? "Edge" : chrome ? "Chrome" : /Firefox\//i.test(userAgent) ? "Firefox" : "Browser";
  const system = android ? "Android" : windows ? "Windows" : /iPhone|iPad/i.test(userAgent) ? "iOS" : "Device";
  return `${system} ${browser}`.slice(0, 60);
}

export function formatIstInstant(value: string | null | undefined) {
  if (!value) return "Never";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) return "Unknown";
  return parsed.toLocaleString("en-IN", {
    timeZone: zone, day: "numeric", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", hour12: false,
  }) + " IST";
}
