import { ready } from "../lib/server";
import Planner from "./planner";
export const dynamic = "force-dynamic";
export default async function Home({ searchParams }: {
  searchParams: Promise<{ error?: string }>;
}) {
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
  const { error } = await searchParams;
  const notice = error === "owner" ? "Use the authorized Google account."
    : error === "service" ? "Authentication service unavailable. Please retry."
    : error === "login" ? "Google sign-in was not completed. Please retry." : "";
  return (
    <>
      {error === "logout" && (
        <p role="alert">Sign-out could not be confirmed. Please check your session.</p>
      )}
      <Planner local={!ready} notice={notice} />
    </>
  );
}
