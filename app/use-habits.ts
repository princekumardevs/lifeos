import { useCallback, useState } from "react";
import { RequestFailure } from "../lib/access";
import { habitSnapshot, type HabitRequest } from "../lib/habits";
import { localHabits } from "../lib/local-habits";
import { ist } from "../lib/tasks";
import { cloudModule, useModule } from "./use-module";

export function useHabits(local: boolean, today: string, visible: boolean, loseAccess: (code: 401 | 403) => void) {
  const [selected, select] = useState<string | null>(null);
  const [detail, inspect] = useState<string | null>(null);
  const day = selected ?? today;
  const load = useCallback(async (change: HabitRequest["change"], signal: AbortSignal) => {
    const body = { day, detail, change };
    const raw = local ? await localHabits(body) : await cloudModule("/api/habits", body, signal);
    const result = habitSnapshot.parse(raw);
    if (result.day !== day || result.detail !== detail || (result.today !== today && result.today !== ist()))
      throw new RequestFailure(503);
    return result;
  }, [day, detail, local, today]);
  const { snapshot, ...state } = useModule("Habit", visible, loseAccess, load);
  const data = snapshot?.day === day && snapshot.detail === detail && snapshot.today === today ? snapshot : undefined;
  return { ...state, data, day, detail, today, select, inspect };
}
export type HabitState = ReturnType<typeof useHabits>;
