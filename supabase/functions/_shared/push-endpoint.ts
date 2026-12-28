// Compare with the original string too: URL normalizes explicit ports, userinfo,
// escaped hostnames and path traversal. Never forward to a normalized alternative.
export function validPushEndpoint(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length > 2048 ||
      !/^https:\/\/(fcm\.googleapis\.com|wns[0-9]+-[a-z0-9-]+\.notify\.windows\.com)\/[^?]/.test(raw) ||
      /[^!-~]|[\\#]/.test(raw)) return null;
  try {
    const url = new URL(raw);
    return url.href === raw && url.pathname.length > 1 ? raw : null;
  } catch {
    return null;
  }
}
