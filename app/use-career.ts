import { useCallback } from "react";
import { careerSnapshot, type CareerRequest } from "../lib/career";
import { ist } from "../lib/tasks";
import { RequestFailure } from "../lib/access";
import { localCareer } from "../lib/local-career";
import { cloudModule, useModule } from "./use-module";

export function useCareer(local: boolean, today: string, visible: boolean, loseAccess: (code: 401 | 403) => void,
  refreshTasks: () => Promise<boolean> | undefined) {
  const load = useCallback(async (change: CareerRequest["change"], signal: AbortSignal) => {
    const data = local ? await localCareer({ change })
      : careerSnapshot.parse(await cloudModule("/api/career", { change }, signal));
    if (!signal.aborted && (change?.item.action === "activity" || change?.item.action === "archive")) await refreshTasks();
    if (!change && today !== ist()) throw new RequestFailure(503);
    return data;
  }, [local, today, refreshTasks]);
  return useModule("Career", visible, loseAccess, load);
}
export type CareerState = ReturnType<typeof useCareer>;
