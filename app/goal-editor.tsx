import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { calendarRange, goalItem, locked, type Goal, type GoalSnapshot, type Milestone, type Observation } from "../lib/goals";
import { categories, date } from "../lib/tasks";
import type { GoalState } from "./use-goals";
import { EditorConnection } from "./pwa";

export type GoalDraft =
  | { mode: "define"; goal?: Goal }
  | { mode: "observe"; goal: Goal; point?: Observation }
  | { mode: "milestone"; goal: Goal; milestone?: Milestone }
  | { mode: "vision"; year: number; vision?: GoalSnapshot["visions"][number] };

const numberProps = { type: "number", inputMode: "decimal", min: -1e9, max: 1e9, step: "0.001", required: true } as const;
function Order({ value }: { value: number }) {
  return <label>Display order<input name="position" type="number" inputMode="numeric" min="0"
    max="9999" required defaultValue={value} /></label>;
}

function Definition({ goal, state }: { goal?: Goal; state: GoalState }) {
  const fixed = !!goal && locked(goal);
  const [kind, setKind] = useState<string>(goal?.kind ?? "numeric");
  const [start, setStart] = useState(goal?.start ?? state.today);
  const [due, setDue] = useState(goal?.due ?? "");
  const areas = new Set([...categories, "Fitness", "Relationships", ...state.data?.goals.map(g => g.category) ?? []]);
  return <>
    <label>Goal name<input name="name" required pattern=".*\S.*" maxLength={120} defaultValue={goal?.name} /></label>
    <div className="fields">
      <label>Category<input name="category" list="life-areas" required pattern=".*\S.*" maxLength={40}
        defaultValue={goal?.category ?? "Personal"} /></label>
      <datalist id="life-areas">{[...areas].map(a => <option key={a} value={a} />)}</datalist>
      <label>Measure by<select name="kind" disabled={fixed} value={kind} onChange={e => setKind(e.target.value)}>
        <option value="numeric">Numeric target</option><option value="milestone">Milestones</option>
      </select></label>
      {kind === "numeric" && <>
        <label>Baseline<input {...numberProps} name="baseline" readOnly={fixed} defaultValue={goal?.baseline ?? 0} /></label>
        <label>Target value<input {...numberProps} name="target" readOnly={fixed} defaultValue={goal?.target ?? ""} /></label>
        <label>Unit<input name="unit" required pattern=".*\S.*" readOnly={fixed} maxLength={24} defaultValue={goal?.unit ?? ""} /></label>
      </>}
      <Order value={goal?.position ?? 0} />
    </div>
    {fixed ? <p>Progress recorded. Start date and measurement are locked. To change them, archive this goal and create a replacement.</p>
      : <p>Start and measurement lock after the first observation or milestone completion. {kind === "numeric" && "Use up to three decimals."}</p>}
    <div className="fields">
      <label>Start date<input name="start" type="date" required readOnly={fixed} value={start}
        onChange={e => setStart(e.target.value)} /></label>
      <label>Target date<input name="due" type="date" min={start} value={due} onChange={e => setDue(e.target.value)} /></label>
    </div>
    {!fixed && <fieldset>
      <legend>Set dates around start · IST</legend>
      <div className="goal-actions">{["Week","Month","Quarter","Year"].map(p =>
        <button key={p} className="secondary" type="button" disabled={!date.safeParse(start).success}
          onClick={() => {
            const [first, last] = calendarRange(start,p);
            setStart(first);
            setDue(last);
          }}>{p}</button>)}</div>
    </fieldset>}
    <label>Why this matters<textarea name="why" maxLength={1000} defaultValue={goal?.why ?? ""} /></label>
    <label>Description<textarea name="description" maxLength={2000} defaultValue={goal?.description ?? ""} /></label>
  </>;
}

export function GoalEditor({ draft, state, close }: {
  draft: GoalDraft; state: GoalState; close: (created?: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [newId] = useState(() => crypto.randomUUID());
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const goal = draft.mode === "vision" ? undefined : draft.goal;
  const title = draft.mode === "define" ? goal ? "Edit goal" : "Add goal"
    : draft.mode === "observe" ? draft.point ? "Correct measurement" : "Record progress"
    : draft.mode === "milestone" ? draft.milestone ? "Edit milestone" : "Add milestone"
    : `Vision for ${draft.year}`;
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useLayoutEffect(() => {
    if (discard) ref.current?.querySelector<HTMLButtonElement>("footer button")?.focus();
    else ref.current?.querySelector<HTMLElement>("input,textarea")?.focus();
  }, [discard]);
  function cancel() {
    if (state.saving) return;
    if (discard) setDiscard(false);
    else if (dirty) setDiscard(true);
    else close();
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (discard || state.saving || state.conflict) return;
    const form = new FormData(e.currentTarget);
    const field = (k: string) => String(form.get(k) ?? "").trim();
    const key = { id: goal?.id ?? newId, version: goal?.version ?? 0 };
    const common = { ...key, name: field("name"), due: field("due") || null, position: Number(field("position")) };
    let item;
    if (draft.mode === "vision") {
      item = { action: draft.mode, year: draft.year, version: draft.vision?.version ?? 0, statement: field("statement") || null };
    } else if (draft.mode === "observe") {
      item = { action: draft.mode, ...key, correction: !!draft.point, entry: draft.point?.entry ?? newId,
        day: field("day"), value: Number(field("value")), note: field("note") || null };
    } else if (draft.mode === "milestone") {
      item = { action: draft.mode, ...common, step: draft.milestone?.step ?? newId, edit: !!draft.milestone };
    } else {
      const kind = field("kind") || goal?.kind;
      const numeric = kind === "numeric";
      if (numeric && Number(field("baseline")) === Number(field("target")))
        return setError("Target value must differ from the baseline.");
      item = { action: draft.mode, ...common, kind, category: field("category"), start: field("start"),
        description: field("description") || null, why: field("why") || null,
        baseline: numeric ? Number(field("baseline")) : null, target: numeric ? Number(field("target")) : null,
        unit: numeric ? field("unit") : null };
    }
    const result = goalItem.safeParse(item);
    if (!result.success) return setError("Check dates, required fields and values. Use up to three decimal places.");
    setError("");
    if (await state.save(result.data)) close(draft.mode === "define" && !goal ? newId : undefined);
  }
  return <dialog ref={ref} aria-labelledby="goal-dialog" onCancel={e => { e.preventDefault(); cancel(); }}>
    <form className="editor goal-editor" onSubmit={submit} onChange={() => { setDirty(true); setError(""); }}
      onClick={e => { if ((e.target as HTMLElement).closest(".goal-actions")) setDirty(true); }}>
      <h2 id="goal-dialog">{title}</h2>
      <div className="editor-body">
        <fieldset disabled={state.saving || discard}>
          {draft.mode === "define" && <Definition goal={goal} state={state} />}
          {draft.mode === "vision" && <label>Vision statement<textarea name="statement" rows={5} maxLength={1000}
            defaultValue={draft.vision?.statement ?? ""} /></label>}
          {draft.mode === "observe" && <>
            <label>Measurement ({draft.goal.unit})<input {...numberProps} name="value" defaultValue={draft.point?.value} /></label>
            <label>Observation date · IST<input name="day" type="date" required min={draft.goal.start}
              max={state.today} defaultValue={draft.point?.day ?? state.today} /></label>
            <label>Note<textarea name="note" maxLength={1000} defaultValue={draft.point?.note ?? ""} /></label>
            <p>Record the absolute value. {draft.point ? "Earlier versions remain in history." : "The last entry on each date takes precedence."}</p>
          </>}
          {draft.mode === "milestone" && <>
            <label>Milestone name<input name="name" required pattern=".*\S.*" maxLength={120} defaultValue={draft.milestone?.name} /></label>
            <div className="fields">
              <label>Target date<input type="date" name="due" defaultValue={draft.milestone?.due ?? ""} /></label>
              <Order value={draft.milestone?.position ?? Math.min(9999, Math.max(0,...draft.goal.milestones.map(m => m.position)) + 10)} />
            </div>
            <p>Lower numbers come first. Edit display order to move a milestone.</p>
          </>}
        </fieldset>
      </div>
      <footer>
        <EditorConnection />
        {discard ? <>
          <p>Discard unsaved changes?</p>
          <div className="actions"><button type="button" onClick={cancel}>Keep editing</button>
            <button type="button" onClick={() => close()}>Discard</button></div>
        </> : <>
          {(error || state.saveError) && <p role="alert">{error || state.saveError}</p>}
          <div className="actions"><button type="button" disabled={state.saving} onClick={cancel}>Cancel</button>
            <button className="solid" disabled={state.saving || state.conflict}>
              {state.saving ? "Saving…" : state.saveError && !state.conflict ? "Retry save" : "Save"}
            </button></div>
        </>}
      </footer>
    </form>
  </dialog>;
}
