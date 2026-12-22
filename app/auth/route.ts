import { client, origin, ready } from "../../lib/server";
export async function POST(req: Request) {
  if (!ready || req.headers.get("origin") !== origin)
    return new Response(null, { status: 403 });
  const db = await client();
  if ((await req.formData()).has("logout")) {
    await db.auth.signOut({ scope: "local" });
    return Response.redirect(origin, 303);
  }
  const { data } = await db.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: origin + "/auth/callback" },
  });
  return Response.redirect(data.url || origin + "/?error=login", 303);
}
