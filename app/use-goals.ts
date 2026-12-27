import { useCallback } from "react";
import { RequestFailure } from "../lib/access";
import { goalSnapshot, type GoalRequest } from "../lib/goals";
import { localGoals } from "../lib/local-goals";
import { ist } from "../lib/tasks";
import { cloudModule, useModule } from "./use-module";

export function useGoals(local: boolean, today: string, visible: boolean, loseAccess: (code: 401 | 403) => void) {
  const load = useCallback(async (change: GoalRequest["change"], signal: AbortSignal) => {
    const raw = local ? await localGoals({ change }) : await cloudModule("/api/goals", { change }, signal);
    const result = goalSnapshot.parse(raw);
    if (result.today !== today && result.today !== ist()) throw new RequestFailure(503);
    return result;
  }, [local, today]);
  const { snapshot, ...state } = useModule("Goal", visible, loseAccess, load);
  return { ...state, today, data: snapshot?.today === today ? snapshot : undefined };
}
export type GoalState = ReturnType<typeof useGoals>;
