import { Activity, ArrowUpRight, ChevronRight, CircleAlert, CircleCheck, LoaderCircle, RefreshCw } from "lucide-react";
import { zone } from "../lib/tasks";
import type { Summary } from "../lib/fittrack";
import type { useHealth } from "./use-health";

type HealthState = ReturnType<typeof useHealth>;
const states = {
  scheduled: "Scheduled", in_progress: "In progress", completed: "Completed", rest: "Rest", unknown: "Unknown",
};
const reasons = {
  skipped: "A skip was recorded.",
  no_recorded_work: "A session finished without qualifying work.",
  unresolved: "FitTrack couldn’t establish the workout state.",
};

function scheduled(plan: Summary["workout"]["plan"]) {
  if (!plan) return "No resolved plan";
  const kind = plan.kind === "training" ? "Training" : "Rest";
  return plan.name && plan.name !== kind ? `${kind} · ${plan.name}` : kind;
}

function metric(value: number | null | undefined, unit = "") {
  return value == null ? "Not recorded" : `${value.toLocaleString("en-IN")}${unit}`;
}

export function TodayHealth({ state, open, disabled }: { state: HealthState; open: () => void; disabled: boolean }) {
  const s = state.data?.summary;
  const daily = s?.daily;
  const metrics = [
    daily?.steps != null && metric(daily.steps, " steps"),
    daily?.sleepHours != null && metric(daily.sleepHours, " h sleep"),
  ].filter(Boolean).join(" · ");
  return <section className="today-health" aria-label="Health summary">
    <h2><Activity />Health</h2>
    <button disabled={disabled} onClick={open} aria-label="Open Health">
      <span>{s ? <>
        Scheduled: {scheduled(s.workout.plan)}
        <small>Workout: {states[s.workout.state]}{metrics && ` · ${metrics}`}</small>
      </> : `FitTrack · ${state.status}`}</span>
      <ChevronRight />
    </button>
  </section>;
}

export function Health({ state, today }: { state: HealthState; today: string }) {
  const s = state.data?.summary;
  const daily = s?.daily;
  const Icon = state.loading ? LoaderCircle : s ? CircleCheck : CircleAlert;
  return <div className="health">
    <div className="page-head">
      <div>
        <h1>Health</h1>
        <p className="overview">{today} · IST</p>
      </div>
      {state.data && <a className="secondary" href={state.data.origin} target="_blank" rel="noopener noreferrer">
        Open FitTrack <ArrowUpRight />
      </a>}
    </div>
    <div className="health-status">
      <div role="status">
        <strong><Icon className={state.loading ? "spin" : ""} />FitTrack · {state.status}</strong>
        {state.refreshed !== undefined && <small>Last successful refresh: {new Date(state.refreshed).toLocaleString("en-IN", {
          timeZone: zone, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
        })} IST</small>}
        {state.detail && <p>{state.detail}</p>}
      </div>
      {(state.canRetry || s) && <button className="secondary" disabled={state.loading} onClick={state.refresh}>
        <RefreshCw />{s ? "Refresh Health" : "Retry Health"}
      </button>}
    </div>
    {s && <>
      <section>
        <h2>Today’s workout</h2>
        <dl>
          <div><dt>Scheduled</dt><dd>{scheduled(s.workout.plan)}</dd></div>
          <div><dt>Recorded state</dt><dd>{states[s.workout.state]}</dd></div>
        </dl>
        <p>{s.workout.reason ? reasons[s.workout.reason] : "Recorded activity can differ from the schedule."}</p>
        {s.block ? <p>Hybrid block · Week {s.block.week} · Started {s.block.start}</p> : <p>No active Hybrid block</p>}
      </section>
      <section>
        <h2>This week</h2>
        <p>{s.week.start} – {s.week.end} · Through today</p>
        <dl>
          <div><dt>Completed sessions</dt><dd>{s.week.completedSessions}</dd></div>
          <div><dt>Unique training days</dt><dd>{s.week.trainingDays}</dd></div>
        </dl>
      </section>
      <section>
        <h2>Daily metrics</h2>
        <dl className="daily-metrics">
          <div><dt>Steps</dt><dd>{metric(daily?.steps)}</dd></div>
          <div><dt>Sleep</dt><dd>{metric(daily?.sleepHours, " h")}</dd></div>
          <div><dt>Logged calories</dt><dd>{metric(daily?.calories, " kcal")}</dd></div>
          <div><dt>Logged protein</dt><dd>{metric(daily?.proteinG, " g")}</dd></div>
        </dl>
        <p>Calorie log: {daily?.caloriesComplete == null ? "Not recorded" :
          daily.caloriesComplete ? "Confirmed complete" : "Unconfirmed · May be incomplete"}</p>
      </section>
      <section>
        <h2>Latest weight</h2>
        <p>{s.latestWeight ? <><strong>{metric(s.latestWeight.kg, " kg")}</strong> · Measured {s.latestWeight.date}</> : "Not recorded"}</p>
      </section>
      <p className="health-note">Only records synced to the FitTrack server appear here. After editing in FitTrack, sync there and refresh Health.</p>
    </>}
  </div>;
}
