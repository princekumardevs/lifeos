import { authorized, client, origin, ready } from "../../../lib/server";
import { change } from "../../../lib/tasks";
async function handle(req: Request) {
  if (!ready) return new Response(null, { status: 503 });
  if (req.method === "POST" && req.headers.get("origin") !== origin)
    return new Response(null, { status: 403 });
  const db = await client();
  if (!(await authorized(db))) return new Response(null, { status: 401 });
  if (req.method === "POST") {
    const parsed = change.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return new Response(null, { status: 400 });
    const { error } = await db.rpc("save_task", {
      item: parsed.data.item,
      request_id: parsed.data.request,
    });
    if (error)
      return new Response(null, { status: error.code === "40001" ? 409 : 500 });
    return Response.json(true);
  }
  const { data, error } = await db
    .from("tasks")
    .select("id,title,planned,time,cutoff,deadline,done,version")
    .order("updated_at", { ascending: false })
    .limit(1000);
  return error
    ? new Response(null, { status: 500 })
    : Response.json(data, { headers: { "Cache-Control": "private,no-store" } });
}
export { handle as GET, handle as POST };
