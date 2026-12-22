import { ready } from "../lib/server";
import Planner from "./planner";
export const dynamic = "force-dynamic";
export default function Home() {
  if (!ready && process.env.NODE_ENV !== "development")
    return (
      <main>
        <h1>LifeOS</h1>
        <p>
          Private setup incomplete. Configure the owner and database before
          signing in.
        </p>
      </main>
    );
  return <Planner local={!ready} />;
}
