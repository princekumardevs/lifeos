// Prerender once per build so even a UI-only release changes the worker bytes.
export const dynamic = "force-static";

const offline = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>LifeOS · Offline</title>
<style>
body{margin:0;background:#11131d;color:#f5f3ff;font:1rem/1.5 system-ui,sans-serif;
display:grid;place-items:center;min-height:100svh}
main{padding:24px;max-width:22rem}
h1{font-size:1.75rem;letter-spacing:-.035em;font-weight:600}
p{color:#aab0c4}
a{display:block;background:#b7a4ff;color:#1b1530;padding:12px;border-radius:8px;
text-align:center;text-decoration:none;font-weight:600}
a:focus-visible{outline:2px solid #b7a4ff;outline-offset:4px}
</style></head>
<body><main><strong>LifeOS</strong><h1>Can’t reach LifeOS</h1>
<p>Check your connection. Your workspace needs a connection to verify access and load current data.</p>
<a href="/">Try again</a></main></body></html>`;

export function GET() {
  return new Response(`// LifeOS build ${Date.now()}
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("message", event => {
  if (event.data === "lifeos:activate") event.waitUntil(self.skipWaiting());
});
const reminders = {
  task_plan: ["LifeOS reminder", "A planned task is ready. Open LifeOS for details."],
  task_deadline: ["LifeOS reminder", "A task deadline is approaching. Open LifeOS for details."],
  habits: ["LifeOS reminder", "A scheduled habit is ready. Open LifeOS for details."],
  morning_review: ["LifeOS reminder", "Morning reflection is ready. Open LifeOS for details."],
  evening_review: ["LifeOS reminder", "Evening review is ready. Open LifeOS for details."],
  weekly_review: ["LifeOS reminder", "Weekly review is ready. Open LifeOS for details."],
  test: ["LifeOS test notification", "Device reminders are connected."]
};
const reminderTag = /^lifeos-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function readReminder(data) {
  if (!data || typeof data.text !== "function") return null;
  let text;
  try { text = data.text(); } catch { return null; }
  if (typeof text !== "string" || text.length > 512) return null;
  let message;
  try { message = JSON.parse(text); } catch { return null; }
  if (!message || typeof message !== "object" || Array.isArray(message)) return null;
  const keys = Object.keys(message);
  if (keys.length !== 3 || !("v" in message) || !("category" in message) || !("tag" in message)) return null;
  if (message.v !== 1 || typeof message.category !== "string" || typeof message.tag !== "string") return null;
  const copy = Object.prototype.hasOwnProperty.call(reminders, message.category) ? reminders[message.category] : null;
  if (!copy || !reminderTag.test(message.tag)) return null;
  return { title: copy[0], body: copy[1], tag: message.tag };
}
self.addEventListener("push", event => {
  const reminder = readReminder(event.data);
  if (!reminder) return;
  event.waitUntil(self.registration.showNotification(reminder.title, {
    body: reminder.body,
    tag: reminder.tag,
    icon: "/lifeos-192.png",
    badge: "/lifeos-192.png",
    renotify: false,
    requireInteraction: false
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const origin = self.location.origin;
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      let url;
      try { url = new URL(client.url); } catch { continue; }
      if (url.origin !== origin) continue;
      try { await client.focus(); return; } catch {}
    }
    await self.clients.openWindow(origin + "/");
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate" ||
      request.url !== self.location.origin + "/") return;
  event.respondWith(fetch(request, { cache: "no-store" }).catch(() =>
    new Response(${JSON.stringify(offline)}, {
      status: 503,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'"
      }
    })
  ));
});`, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, no-store, must-revalidate",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
