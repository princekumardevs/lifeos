import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { authorize, privateHeaders } from "./access";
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
      // Only Route Handlers use the Supabase client, including PKCE and refresh.
      cookieOptions: { httpOnly: true, secure: origin.startsWith("https://"), sameSite: "lax" },
      cookies: {
        getAll: () => jar.getAll(),
        // All responses use privateHeaders, including redirects and errors.
        setAll: (list) => {
          for (const { name, value, options } of list)
            jar.set(name, value, options);
        },
      },
    },
  );
}
export function accessStatus(db: Awaited<ReturnType<typeof client>>) {
  return authorize(db, process.env.OWNER_EMAIL);
}
export function redirectTo(location: string) {
  return new Response(null, { status: 303, headers: { ...privateHeaders, Location: location } });
}
