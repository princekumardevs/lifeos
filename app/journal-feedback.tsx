import type { JournalState } from "./use-journal";
import { formatStamp } from "./use-journal";

export function JournalFeedback({ state, label = "journal" }: { state: JournalState; label?: string }) {
  if (state.error) return <div role="alert" className="notice">
    <span>{state.error}{state.data && state.synced &&
      ` May be out of date · Last ${label} sync ${formatStamp(new Date(state.synced).toISOString())} IST`}</span>
    <button onClick={state.refresh}>Retry {label}</button>
  </div>;
  if (!state.data) return <p aria-live="polite">Loading {label}…</p>;
  return null;
}
