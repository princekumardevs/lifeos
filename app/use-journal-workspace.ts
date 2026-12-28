import { useMemo, useState } from "react";
import { types, type ExportQuery, type JournalQuery } from "../lib/journal";
import { range, type Period } from "../lib/reviews";
import { shift } from "../lib/tasks";
import { useJournal } from "./use-journal";

export type JournalTab = "entries" | "timeline" | "review" | "export";
export type JournalCursor = { day: string; id: string };
export type EntryFilter = {
  from: string; to: string; archived: boolean; term: string; type: (typeof types)[number] | null;
};
export type ExportOptions = {
  from: string; to: string; entries: boolean; reviews: boolean; content: boolean;
};
export const anyDayFrom = "0001-01-01";
export const anyDayTo = "9999-12-31";

function stepPeriod(day: string, period: Period, direction: 1 | -1) {
  if (period === "Morning" || period === "Day") return shift(day, direction);
  const [start, end] = range(day, period);
  return range(shift(direction > 0 ? end : start, direction), period)[0];
}

export function useJournalWorkspace(
  local: boolean, today: string, visible: boolean,
  loseAccess: (code: 401 | 403) => void,
) {
  const [tab, setTab] = useState<JournalTab>("entries");
  const [entryId, setEntryId] = useState<string | null>(null);
  const [entryRevision, setEntryRevision] = useState<number | null>(null);
  const [filters, setFilters] = useState<EntryFilter>({
    from: anyDayFrom, to: anyDayTo, archived: false, term: "", type: null,
  });
  const [entryBefore, setEntryBefore] = useState<JournalCursor | null>(null);
  const [timelineBefore, setTimelineBefore] = useState<JournalCursor | null>(null);
  const [period, setPeriod] = useState<Period>("Morning");
  const [reviewDay, setReviewDay] = useState(today);
  const [reviewRevision, setReviewRevision] = useState<number | null>(null);
  const [exportOptions, setExportOptions] = useState<ExportOptions>({
    from: anyDayFrom, to: anyDayTo, entries: true, reviews: true, content: false,
  });
  const [exportQuery, setExportQuery] = useState<ExportQuery | null>(null);

  const query = useMemo<JournalQuery | null>(() => {
    if (entryId) return { view: "entry", id: entryId, revision: entryRevision };
    if (tab === "entries")
      return { view: "list", ...filters, timeline: false, before: entryBefore };
    if (tab === "timeline")
      return {
        view: "list", from: anyDayFrom, to: anyDayTo, archived: false, timeline: true,
        term: "", type: null, before: timelineBefore,
      };
    if (tab === "review")
      return { view: "review", period, day: reviewDay, revision: reviewRevision };
    return exportQuery;
  }, [entryId, entryRevision, tab, filters, entryBefore, timelineBefore, period, reviewDay, reviewRevision, exportQuery]);

  const state = useJournal(local, query, visible, loseAccess);

  function clearEntry() {
    setEntryId(null);
    setEntryRevision(null);
  }
  function openTab(next: JournalTab) {
    clearEntry();
    setTab(next);
    if (next === "entries") setEntryBefore(null);
    else if (next === "timeline") setTimelineBefore(null);
    else if (next === "review") setReviewRevision(null);
    else setExportQuery(null);
  }
  function openEntry(id: string) {
    setEntryRevision(null);
    setEntryId(id);
  }
  function openReview(nextPeriod: Period, day = today) {
    clearEntry();
    setTab("review");
    setPeriod(nextPeriod);
    setReviewDay(range(day, nextPeriod)[0]);
    setReviewRevision(null);
  }
  function applyFilters(next: EntryFilter) {
    setFilters(next);
    setEntryBefore(null);
  }
  function resetFilters() {
    applyFilters({ from: anyDayFrom, to: anyDayTo, archived: false, term: "", type: null });
  }
  function choosePeriod(next: Period) {
    setPeriod(next);
    setReviewDay(day => range(day, next)[0]);
    setReviewRevision(null);
  }
  function chooseReviewDay(day: string) {
    setReviewDay(range(day, period)[0]);
    setReviewRevision(null);
  }
  function moveReview(direction: 1 | -1) {
    const next = stepPeriod(reviewDay, period, direction);
    if (next <= today) chooseReviewDay(next);
  }
  function chooseRevision(version: number, latest: number) {
    setReviewRevision(version === latest ? null : version);
  }
  function applyExport(next: ExportOptions) {
    setExportOptions(next);
    setExportQuery({ view: "export", ...next });
  }

  return {
    state, query, hasQuery: query !== null, tab, entryId, entryRevision, filters, entryBefore, timelineBefore,
    period, reviewDay, reviewRevision, exportOptions, today,
    openTab, openEntry, clearEntry, openReview, applyFilters, resetFilters,
    choosePeriod, chooseReviewDay, moveReview, chooseRevision,
    setEntryRevision, setEntryBefore, setTimelineBefore, applyExport,
  };
}
export type JournalWorkspace = ReturnType<typeof useJournalWorkspace>;
