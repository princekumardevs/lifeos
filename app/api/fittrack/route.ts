import "server-only";
import { client, origin, ready } from "../../../lib/server";
import { errorStatus } from "../../../lib/access";
import { fitTrackResponse } from "../../../lib/fittrack-api";
import { failure } from "../../../lib/task-api";

export async function POST(req: Request) {
  if (!ready) return failure(503);
  try {
    return await fitTrackResponse(req, await client(), origin, process.env.OWNER_EMAIL,
      process.env.FITTRACK_API_URL, process.env.FITTRACK_INTEGRATION_TOKEN);
  } catch (error) {
    return failure(errorStatus(error));
  }
}
