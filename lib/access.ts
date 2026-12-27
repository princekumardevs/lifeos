import type { SupabaseClient } from "@supabase/supabase-js";

export function appOrigin(value?: string) {
  // Reject path normalization, empty query/fragment delimiters and userinfo
  // before URL can discard them. Only the root slash is optional.
  if (!value || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(value) || /:\/?$/.test(value)) return "";
  try {
    return new URL(value).origin;
  } catch {
    return "";
  }
}

export function sameOrigin(req: Request, origin: string) {
  return !!origin && req.headers.get("origin") === origin;
}

export const privateHeaders = {
  "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
  Expires: "0",
  Pragma: "no-cache",
};

export class RequestFailure extends Error {
  status: number;
  originMismatch: boolean;
  constructor(status: number, originMismatch = false) {
    super(`Request failed (${status})`);
    this.status = status;
    this.originMismatch = originMismatch;
  }
}

// Never forward provider error text or implicitly allow a failed lookup.
export function errorStatus(error: unknown, status?: number): number {
  if (error instanceof RequestFailure) return error.status;
  const e = error as { name?: string; status?: number; code?: string };
  const http = status ?? e?.status;
  if (e?.code === "40001") return 409;
  if (e?.code === "user_banned" || e?.code === "42501") return 403;
  if (e?.name === "AuthSessionMissingError" ||
      ["bad_jwt", "no_authorization", "user_not_found", "session_not_found", "session_expired", "refresh_token_not_found",
       "refresh_token_already_used", "invalid_credentials", "PGRST301", "PGRST303"].includes(e?.code ?? "") ||
      http === 401 || (e?.name === "AuthApiError" && http === 400)) return 401;
  if (http === 403) return 403;
  if (http === 0 || http === 408 || http === 429 || (http && http >= 500) ||
      e?.name === "AuthRetryableFetchError" || e?.name === "TimeoutError" ||
      (error instanceof TypeError && error.message === "fetch failed")) return 503;
  return 500;
}

export async function authorize(db: SupabaseClient, email: string | undefined) {
  try {
    const { data: { user }, error } = await db.auth.getUser();
    if (error) return errorStatus(error);
    if (!user) return 401;
    if (!email || !user.email_confirmed_at || user.app_metadata?.provider !== "google" ||
        user.email?.toLowerCase() !== email.toLowerCase()) return 403;
    const result = await db.rpc("life_owner");
    if (result.error) return errorStatus(result.error, result.status);
    if (result.data === false) return 403;
    return result.data === true ? 200 : 500;
  } catch (error) {
    return errorStatus(error);
  }
}
