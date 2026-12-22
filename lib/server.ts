import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
export const origin = process.env.APP_ORIGIN || "http://localhost:3000";
export const ready = !!(
  process.env.APP_ORIGIN &&
  process.env.OWNER_EMAIL &&
  process.env.SUPABASE_URL &&
  process.env.SUPABASE_PUBLISHABLE_KEY
);
export async function client() {
  const jar = await cookies();
  return createServerClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: (list) => {
          for (const { name, value, options } of list)
            jar.set(name, value, options);
        },
      },
    },
  );
}
export async function authorized(db: Awaited<ReturnType<typeof client>>) {
  const {
    data: { user },
  } = await db.auth.getUser();
  return (
    !!user?.email_confirmed_at &&
    user.app_metadata.provider === "google" &&
    user.email?.toLowerCase() === process.env.OWNER_EMAIL?.toLowerCase() &&
    (await db.rpc("life_owner")).data === true
  );
}
