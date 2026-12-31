import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { daily, habitItem, kinds, measured, routines, ruleOn, weekdays,
  type Habit, type HabitItem, type HabitLog, type Outcome } from "../lib/habits";
import { shift } from "../lib/tasks";
import type { HabitState } from "./use-habits";
import { EditorConnection } from "./pwa";
import { displayDate } from "./display-date";

export type HabitDraft = { mode: "create" } | { mode: "edit" | "retire"; habit: Habit }
  | { mode: "log"; habit: Habit; day: string; log?: HabitLog };

export function logItem(h: Habit, day: string, log: HabitLog | undefined, result: Outcome["result"], value: number | null = null): HabitItem {
  return { action: "log", id: h.id, day, version: log?.version ?? 0, result, value };
}

export function HabitEditor({ draft, state, close }: {
  draft: HabitDraft; state: HabitState; close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const h = draft.mode === "create" ? undefined : draft.habit;
  const rule = h?.rules.at(-1);
  const [id] = useState(() => h?.id ?? crypto.randomUUID());
  const [kind, setKind] = useState<string>(h?.kind ?? "boolean");
  const [days, setDays] = useState(rule?.days ?? daily);
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const { saving, conflict, today } = state;
  const title = { create: "Add habit", edit: "Edit habit", retire: "Retire habit", log: "Log progress" }[draft.mode];
  const dated = draft.mode === "log" ? ruleOn(draft.habit, draft.day) : undefined;
  const isLog = draft.mode === "log";
  const disabled = saving || conflict || discard;
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector<HTMLInputElement>("input")?.focus();
    return () => element.close();
  }, []);
  useLayoutEffect(() => {
    if (discard) dialog.current?.querySelector<HTMLButtonElement>("footer button")?.focus();
  }, [discard]);

  function cancel() {
    if (saving) return;
    if (discard) setDiscard(false);
    else if (dirty) setDiscard(true);
    else close();
  }
  async function submit(item: unknown) {
    if (disabled) return;
    const parsed = habitItem.safeParse(item);
    if (!parsed.success) {
      setError("Check the name, unit and schedule. Use up to three decimal places.");
      return;
    }
    setError("");
    if (await state.save(parsed.data)) close();
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    if (draft.mode === "retire") return void submit({ action: "retire", id, version: draft.habit.version });
    if (draft.mode === "log") {
      if (measured(kind)) void submit(logItem(draft.habit, draft.day, draft.log, "amount", Number(field("value"))));
      return;
    }
    if (!days.length) return setError("Select at least one weekday.");
    void submit({
      action: "define", id, version: h?.version ?? 0, name: field("name"), kind,
      description: field("description") || null, start: h?.start ?? field("start"),
      routine: field("routine"), position: Number(field("position")),
      rule: { days, target: measured(kind) ? Number(field("target")) : null,
        unit: kind === "duration" ? "min" : kind === "numeric" ? field("unit") : null },
    });
  }
  return <dialog ref={dialog} aria-labelledby="habit-editor-title" onCancel={e => { e.preventDefault(); cancel(); }}>
    <form className="editor habit-editor" onSubmit={save} onChange={() => { setDirty(true); setError(""); }}>
      <h2 id="habit-editor-title">{title}</h2>
      <div className="editor-body">
        <fieldset disabled={saving || discard}>
          {draft.mode === "retire" ? <p>Retire {draft.habit.name} from {displayDate(shift(today, 1))} IST? History stays available. Retirement is permanent.</p>
            : draft.mode === "log" ? <>
              <strong>{draft.habit.name}</strong>
              <p>{displayDate(draft.day)} · IST{dated?.target && ` · Target ${dated.target} ${dated.unit}`}</p>
              {measured(kind) && <label>Achieved ({dated?.unit})
                <input name="value" type="number" inputMode="decimal" required min="0" max="1000000000"
                  step="0.001" defaultValue={draft.log?.value ?? ""} />
              </label>}
              <div className="log-options">
                {(["done", "failed", "excused", "unlogged"] as const).map(result => {
                  if ((result === "done" && measured(kind)) ||
                    (result === "unlogged" && (!draft.log || draft.log.result === "unlogged"))) return null;
                  return <button type="button" className="secondary" key={result} disabled={disabled}
                    onClick={() => void submit(logItem(draft.habit, draft.day, draft.log, result))}>
                    {{ done: kind === "avoidance" ? "Kept" : "Complete", failed: "Unsuccessful",
                      excused: "Excuse skip", unlogged: "Undo log" }[result]}
                  </button>;
                })}
              </div>
            </> : <>
              <label>Habit name<input name="name" required pattern=".*\S.*" maxLength={120} defaultValue={h?.name} /></label>
              <div className="fields">
                <label>Habit type<select name="kind" value={kind} disabled={!!h} onChange={e => setKind(e.target.value)}>
                  {kinds.map(k => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}
                </select></label>
                <label>Start date<input type="date" required name="start" min={h?.start ?? today}
                  defaultValue={h?.start ?? today} disabled={!!h} /></label>
                {measured(kind) && <label>{kind === "duration" ? "Target (minutes)" : "Target"}
                  <input name="target" type="number" inputMode="decimal" min="0.001" max="1000000000"
                    step="0.001" required defaultValue={rule?.target ?? ""} />
                </label>}
                {kind === "numeric" && <label>Unit<input name="unit" required pattern=".*\S.*" maxLength={24}
                  defaultValue={rule?.unit ?? ""} /></label>}
                <label>Routine<select name="routine" defaultValue={h?.routine ?? "Anytime"}>
                  {routines.map(r => <option key={r}>{r}</option>)}
                </select></label>
                <label>Display order<input name="position" type="number" inputMode="numeric" required min="0"
                  max="9999" defaultValue={h?.position ?? 0} /></label>
              </div>
              <fieldset>
                <legend>Schedule · IST</legend>
                <div className="weekday-options">
                  {[0, ...daily].map(n => <button type="button" key={n}
                    aria-pressed={n ? days.includes(n) : days.length === 7}
                    onClick={() => {
                      setDirty(true);
                      setDays(!n ? daily : days.includes(n) ? days.filter(d => d !== n) : [...days, n].sort());
                    }}>{n ? weekdays[n - 1] : "Daily"}</button>)}
                </div>
              </fieldset>
              {h && <p>Target, unit and weekday changes start {displayDate(h.start > today ? h.start : shift(today, 1))}. Earlier days keep their rules.</p>}
              <label>Description (optional)<textarea name="description" rows={2} maxLength={2000} defaultValue={h?.description ?? ""} /></label>
            </>}
        </fieldset>
      </div>
      <footer>
        <EditorConnection />
        {discard ? <>
          <p role="alert">Discard unsaved changes?</p>
          <div className="actions">
            <button type="button" className="secondary" onClick={() => setDiscard(false)}>Keep editing</button>
            <button type="button" className="solid" onClick={close}>Discard</button>
          </div>
        </> : <>
          {(error || state.saveError) && <p role="alert">{error || state.saveError}</p>}
          <div className="actions">
            <button type="button" disabled={saving} onClick={cancel}>Cancel</button>
            {(!isLog || measured(kind)) && <button className="solid" disabled={disabled}>
              {saving ? "Saving…" : draft.mode === "retire" ? "Retire habit" : "Save"}
            </button>}
          </div>
        </>}
      </footer>
    </form>
  </dialog>;
}
