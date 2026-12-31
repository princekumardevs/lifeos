import { useCallback, useRef, useState } from "react";
import { RequestFailure } from "../lib/access";
import { habitSnapshot, period, scheduled, type HabitLog, type HabitRequest } from "../lib/habits";
import { localHabits } from "../lib/local-habits";
import { ist } from "../lib/tasks";
import { cloudModule, useModule } from "./use-module";

type History = Map<string, Map<string, HabitLog> | null>;

async function read(local: boolean, today: string, body: HabitRequest, signal: AbortSignal) {
  const raw = local ? await localHabits(body) : await cloudModule("/api/habits", body, signal);
  const result = habitSnapshot.parse(raw);
  if (result.day !== body.day || result.detail !== body.detail || (result.today !== today && result.today !== ist()))
    throw new RequestFailure(503);
  return result;
}

export function useHabits(local: boolean, today: string, visible: boolean, overview: boolean, loseAccess: (code: 401 | 403) => void) {
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, inspect] = useState<string | null>(null);
  const day = selected ?? today;
  const load = useCallback((change: HabitRequest["change"], signal: AbortSignal) =>
    read(local, today, { day, detail, change }, signal), [day, detail, local, today]);
  const { snapshot, ...state } = useModule("Habit", visible, loseAccess, load);
  const data = snapshot?.day === day && snapshot.detail === detail && snapshot.today === today ? snapshot : undefined;
  // Only request elapsed dates with scheduled work. The selected day already has its logs.
  const dates = overview && !detail ? period(day, true).filter(d =>
    d !== day && d <= today && data?.habits.some(h => scheduled(h, d))).join(",") : "";
  const reuse = useRef<{ day: string; today: string; results: History } | undefined>(undefined);
  const loadWeek = useCallback(async (_: unknown, signal: AbortSignal) => {
    // One handoff for day navigation or a partial retry. Ordinary refreshes recheck every date.
    const previous = reuse.current;
    reuse.current = undefined;
    const results = await Promise.all(dates.split(",").map(async d => {
      const existing = previous?.day === day && previous.today === today && previous.results.get(d);
      if (existing) return [d, existing] as const;
      try {
        const result = await read(local, today, { day: d, detail: null }, signal);
        return [d, new Map(result.logs.map(log => [log.id, log]))] as const;
      } catch (e) {
        if (e instanceof RequestFailure && (e.status === 401 || (e.status === 403 && !e.originMismatch))) throw e;
        return [d, null] as const;
      }
    }));
    return { dates, day, today, results: new Map(results) };
  }, [dates, day, local, today]);
  const week = useModule("Habit", !!dates, loseAccess, loadWeek);
  const history = week.snapshot?.dates === dates && week.snapshot.day === day && week.snapshot.today === today
    ? week.snapshot.results : undefined;
  return { ...state, data, day, detail, today, inspect, history, readingWeek: !!week.busy,
    select(value: string | null) {
      const next = value ?? today;
      reuse.current = undefined;
      if (next !== day && history && data && !week.busy && !state.busy && !state.error && period(day, true).includes(next)) {
        const results = new Map(history);
        results.set(day, new Map(data.logs.map(log => [log.id, log])));
        reuse.current = { day: next, today, results };
      }
      setSelected(value);
    },
    retryWeek() {
      if (history) reuse.current = { day, today, results: history };
      void week.refresh();
    },
    refresh() {
      reuse.current = undefined;
      const pending = state.refresh();
      void week.refresh();
      return pending;
    } };
}
export type HabitState = ReturnType<typeof useHabits>;
