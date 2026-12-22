import { authorized, client, origin, ready } from "../../../lib/server";
export async function GET(req: Request) {
  const code = new URL(req.url).searchParams.get("code");
  if (ready && code) {
    const db = await client();
    if (
      !(await db.auth.exchangeCodeForSession(code)).error &&
      (await authorized(db))
    )
      return Response.redirect(origin);
    await db.auth.signOut({ scope: "local" });
  }
  return Response.redirect(origin + "/?error=owner");
}
