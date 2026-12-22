import { client, origin, ready } from "../../../lib/server";
import { errorStatus, privateHeaders } from "../../../lib/access";
import { failure, taskResponse } from "../../../lib/task-api";

async function handle(req: Request) {
  if (!ready) return failure(503);
  if (req.method === "POST" && req.headers.get("origin") !== origin)
    return new Response(null, {
      status: 403,
      headers: { ...privateHeaders, "X-LifeOS-Error": "origin" },
    });
  try {
    return await taskResponse(req, await client(), process.env.OWNER_EMAIL);
  } catch (error) {
    return failure(errorStatus(error));
  }
}
export { handle as GET, handle as POST };
