// Prerender once per build so even a UI-only release changes the worker bytes.
export const dynamic = "force-static";

const offline = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>LifeOS · Offline</title>
<style>
body{margin:0;background:#090909;color:white;font:1rem/1.5 system-ui,sans-serif;
display:grid;place-items:center;min-height:100svh}
main{padding:24px;max-width:22rem}
h1{font-size:1.75rem;letter-spacing:-.035em;font-weight:600}
p{color:#b0b0b0}
a{display:block;background:white;color:#090909;padding:12px;border-radius:8px;
text-align:center;text-decoration:none;font-weight:600}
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
