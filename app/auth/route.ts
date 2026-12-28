import { client, origin, ready, redirectTo } from "../../lib/server";
import { privateHeaders, sameOrigin } from "../../lib/access";

export async function POST(req: Request) {
  if (!ready) return new Response(null, { status: 503, headers: privateHeaders });
  if (!sameOrigin(req, origin))
    return new Response(null, { status: 403, headers: privateHeaders });
  try {
    const db = await client();
    if ((await req.formData()).has("logout")) {
      const { error } = await db.auth.signOut({ scope: "local" });
      if (!error && req.headers.get("Prefer") === "return=minimal")
        return new Response(null, { status: 204, headers: privateHeaders });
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
