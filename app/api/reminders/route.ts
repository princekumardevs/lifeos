import { client, origin, ready } from "../../../lib/server";
import { errorStatus, privateHeaders, sameOrigin } from "../../../lib/access";
import { reminderResponse } from "../../../lib/reminder-api";
import { failure } from "../../../lib/task-api";

export async function POST(req: Request) {
  if (!ready) return failure(503);
  if (!sameOrigin(req, origin))
    return new Response(null, {
      status: 403, headers: { ...privateHeaders, "X-LifeOS-Error": "origin" },
    });
  try {
    return await reminderResponse(req, await client(), process.env.OWNER_EMAIL);
  } catch (error) {
    return failure(errorStatus(error));
  }
}
