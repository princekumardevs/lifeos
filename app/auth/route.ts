import { client, origin, ready, redirectTo } from "../../lib/server";
import { authorize, privateHeaders, sameOrigin } from "../../lib/access";
import { z } from "zod";

export async function POST(req: Request) {
  if (!ready) return new Response(null, { status: 503, headers: privateHeaders });
  if (!sameOrigin(req, origin))
    return new Response(null, { status: 403, headers: privateHeaders });
  try {
    const db = await client();
    const form = await req.formData();
    if (form.has("logout")) {
      // The owner RPC needs the session. A cleanup failure must never trap
      // someone in a signed-in workspace.
      const device = z.uuid().safeParse(form.get("device"));
      let removed = !form.has("device");
      if (device.success && await authorize(db, process.env.OWNER_EMAIL) === 200) {
        try {
          const result = await db.rpc("remove_push_device", {
            target_device: device.data, request_id: crypto.randomUUID(),
          });
          removed = !result.error && result.data === true;
        } catch { removed = false; }
      }
      const { error } = await db.auth.signOut({ scope: "local" });
      if (!error && req.headers.get("Prefer") === "return=minimal")
        return new Response(null, { status: 204, headers: removed ? privateHeaders :
          { ...privateHeaders, "X-LifeOS-Device": "unconfirmed" } });
      return redirectTo(error ? origin + "/?error=logout" : origin);
    }
    const { data, error } = await db.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: origin + "/auth/callback" },
    });
    return redirectTo(error || !data.url ? origin + "/?error=login" : data.url);
  } catch {
    return redirectTo(origin + "/?error=service");
  }
}
