import { client, origin, ready } from "../../../lib/server";
import { errorStatus, privateHeaders, sameOrigin } from "../../../lib/access";
import { goalResponse } from "../../../lib/goal-api";
import { failure } from "../../../lib/task-api";

export async function POST(req: Request) {
  if (!ready) return failure(503);
  if (!sameOrigin(req, origin))
    return new Response(null, {
      status: 403, headers: { ...privateHeaders, "X-LifeOS-Error": "origin" },
    });
  try {
    return await goalResponse(req, await client(), process.env.OWNER_EMAIL);
  } catch (error) {
    return failure(errorStatus(error));
  }
}
