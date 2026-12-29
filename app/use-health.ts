import { useEffect, useEffectEvent, useRef, useState } from "react";
import { currentDates, healthResponse, type Summary } from "../lib/fittrack";
import { ist } from "../lib/tasks";

const errors = {
  configuration: "Check the FitTrack server settings.",
  credential: "FitTrack rejected the integration credential. Check the server settings.",
  rate: "FitTrack limited requests. You can retry now.",
  timeout: "FitTrack took too long to respond.",
  network: "Couldn’t reach FitTrack. Check the connection and retry.",
  version: "This FitTrack version isn’t supported.",
  payload: "FitTrack returned an invalid summary.",
  date: "FitTrack dates don’t match today in IST. Check the clock and retry.",
  origin: "Check the configured LifeOS address.",
  source: "FitTrack couldn’t provide a summary. Try again later.",
};
type Result = {
  data?: { summary: Summary; origin: string };
  error?: keyof typeof errors;
  refreshed?: number;
  loading?: boolean;
};

export function useHealth(local: boolean, view: "Health" | "Today" | null, today: string,
  offline: boolean, loseAccess: (code: 401 | 403) => void) {
  const enabled = !local && !!view && !offline;
  const [result, setResult] = useState<Result>({});
  const [retryAt, setRetryAt] = useState(0);
  const active = useRef<AbortController | null>(null);
  const lastRequest = useRef(0);

  // Discard observations immediately on disconnect, leaving the module or a new IST day.
  const day = enabled ? today : null;
  const [previousDay, setPreviousDay] = useState(day);
  if (day !== previousDay) {
    setPreviousDay(day);
    // Keep the retry action available after the cooldown, without retaining observations.
    setResult(retryAt ? { error: "rate" } : {});
  }
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, [day]);

  useEffect(() => {
    if (!retryAt) return;
    const timer = setTimeout(() => setRetryAt(0), Math.max(0, retryAt - Date.now()));
    return () => clearTimeout(timer);
  }, [retryAt]);

  async function refresh() {
    if (!day || active.current || Date.now() < retryAt || ist() !== day) return;
    const request = new AbortController();
    active.current = request;
    lastRequest.current = Date.now();
    setResult(old => ({ data: old.data, refreshed: old.refreshed, loading: true }));
    function failed(error: keyof typeof errors) {
      if (!request.signal.aborted) setResult(old => ({ refreshed: old.refreshed, error }));
    }
    const timeout = AbortSignal.timeout(15000);
    try {
      const response = await fetch("/api/fittrack", {
        method: "POST", cache: "no-store", redirect: "error",
        signal: AbortSignal.any([request.signal, timeout]),
      });
      if (request.signal.aborted) return;
      const code = response.headers.get("X-LifeOS-Error");
      if (response.status === 401 || (response.status === 403 && code !== "origin")) {
        loseAccess(response.status);
        return;
      }
      if (response.status === 429) {
        const seconds = Number(response.headers.get("Retry-After"));
        setRetryAt(Date.now() + (seconds > 0 && seconds <= 86400 ? seconds : 60) * 1000);
        return failed("rate");
      }
      if (response.status !== 200)
        return failed(code && Object.hasOwn(errors, code) ? code as keyof typeof errors : "source");
      const parsed = healthResponse.safeParse(await response.json().catch(() => null));
      if (request.signal.aborted) return;
      if (timeout.aborted) return failed("timeout");
      if (!parsed.success) return failed("payload");
      if (day !== ist() || !currentDates(parsed.data.summary, day)) return failed("date");
      setResult({ data: parsed.data, refreshed: Date.now() });
    } catch {
      failed(timeout.aborted ? "timeout" : "network");
    } finally {
      if (active.current === request) active.current = null;
    }
  }

  const read = useEffectEvent(refresh);
  useEffect(() => {
    if (!view || !day) return;
    const resume = () => {
      if (!document.hidden && Date.now() - lastRequest.current >= 3000) void read();
    };
    const timer = setTimeout(() => void read(), 0);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [view, day]);

  const error = retryAt ? "rate" : result.error;
  const status = local || error === "configuration" ? "Not configured" :
    !enabled || error ? "Temporarily unavailable" : result.loading || !result.data ? "Loading…" : "Connected";
  const detail = local ? "FitTrack is disconnected in local preview." :
    offline ? "Reconnect to refresh Health." : retryAt ? "FitTrack is limiting requests. Wait before retrying." :
    error ? errors[error] : "";
  return { ...result, status, detail, refresh, canRetry: enabled && !retryAt && !!error };
}
