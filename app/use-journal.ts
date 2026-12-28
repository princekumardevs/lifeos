import { useCallback } from "react";
import { RequestFailure } from "../lib/access";
import {
  journalResult, matchesQuery, type JournalItem, type JournalQuery, type JournalRequest, type JournalResult,
} from "../lib/journal";
import { localJournal } from "../lib/local-journal";
import { zone } from "../lib/tasks";
import { cloudModule, useModule } from "./use-module";

export function formatStamp(value: string) {
  return new Date(value).toLocaleString("en-IN", {
    timeZone: zone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

export function useJournal(
  local: boolean, query: JournalQuery | null, visible: boolean,
  loseAccess: (code: 401 | 403) => void,
) {
  const load = useCallback(async (change: { request: string; item: JournalItem } | undefined, signal: AbortSignal) => {
    if (!query) throw new RequestFailure(400);
    const request: JournalRequest = change ? { query, change } : { query };
    const raw = local ? await localJournal(request) : await cloudModule("/api/journal", request, signal);
    const parsed = journalResult.safeParse(raw);
    if (!parsed.success || !matchesQuery(query, parsed.data)) throw new RequestFailure(500);
    return parsed.data;
  }, [local, query]);
  const { snapshot, ...state } = useModule<JournalItem, JournalResult>(
    "Journal", visible && query !== null, loseAccess, load,
  );
  // Never show the previous view's rows while the history for a new query is loading.
  const data = snapshot && query && matchesQuery(query, snapshot) ? snapshot : undefined;
  return { ...state, data };
}
export type JournalState = ReturnType<typeof useJournal>;
