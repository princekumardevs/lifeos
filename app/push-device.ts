import { decodeBase64Url, encodeBase64Url, reminderDeviceName } from "../lib/reminders";

const marker = "lifeos-push-device";

export function currentDevice() {
  try { return localStorage.getItem(marker); } catch { return null; }
}

export function permission() {
  return window.isSecureContext && "Notification" in window && "serviceWorker" in navigator &&
    "PushManager" in window ? Notification.permission : "unsupported";
}

export async function disconnectDevice() {
  const registration = await navigator.serviceWorker?.getRegistration("/");
  const subscription = await registration?.pushManager?.getSubscription();
  if (subscription && !await subscription.unsubscribe() && await registration?.pushManager.getSubscription())
    throw new Error("Unsubscribe failed");
  localStorage.removeItem(marker);
}

// Only called by the registration button, while the user gesture is active.
export async function subscribeDevice(publicKey: string) {
  const applicationServerKey = decodeBase64Url(publicKey);
  if (!applicationServerKey || permission() === "unsupported" || permission() === "denied") return null;
  if (Notification.permission !== "granted" && await Notification.requestPermission() !== "granted") return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration?.active) throw new Error("Worker unavailable");
  const id = currentDevice() ?? crypto.randomUUID();
  localStorage.setItem(marker, id);
  let subscription = await registration.pushManager.getSubscription();
  const key = subscription?.options.applicationServerKey;
  if (subscription && key && encodeBase64Url(new Uint8Array(key)) !== publicKey) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({ applicationServerKey, userVisibleOnly: true });
  const { endpoint, keys } = subscription.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) throw new Error("Invalid device");
  return { id, name: reminderDeviceName(navigator.userAgent, navigator.platform),
    endpoint, p256dh: keys.p256dh, auth: keys.auth };
}
