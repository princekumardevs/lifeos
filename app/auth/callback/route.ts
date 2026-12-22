import { accessStatus, client, origin, ready, redirectTo } from "../../../lib/server";
import { errorStatus, privateHeaders } from "../../../lib/access";

export async function GET(req: Request) {
  if (!ready) return new Response(null, { status: 503, headers: privateHeaders });
  const code = new URL(req.url).searchParams.get("code");
  if (!code) return redirectTo(origin + "/?error=login");
  try {
    const db = await client();
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (error)
      return redirectTo(origin + (errorStatus(error) === 503 ? "/?error=service" : "/?error=login"));
    const status = await accessStatus(db);
    if (status === 200) return redirectTo(origin);
    if (status === 401 || status === 403) {
      await db.auth.signOut({ scope: "local" });
      return redirectTo(origin + "/?error=owner");
    }
  } catch {
    // No provider details in the redirect. The API always revalidates access.
  }
  return redirectTo(origin + "/?error=service");
}
