import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { amounts, careerItem, checkStates, fields, kinds, letterStates, offerStates, requirements,
  stages, statuses, suggestions, type Application, type Recruitment, type Requirement } from "../lib/career";
import type { Task } from "../lib/tasks";
import { EditorConnection } from "./pwa";
import { displayDate } from "./display-date";
import type { CareerState } from "./use-career";

export type CareerDraft =
  | { mode: "application"; app?: Application }
  | { mode: "offer"; app: Application }
  | { mode: "check"; app: Application; check?: Requirement }
  | { mode: "activity"; app: Application; activity?: Recruitment; kind?: Recruitment["kind"]; tasks: Task[] };

function Choice({ label, name, values, value }: {
  label: string; name: string; values: readonly string[]; value?: string;
}) {
  return <label>{label}<select name={name} defaultValue={value}>
    {values.map(v => <option key={v}>{v}</option>)}
  </select></label>;
}

function ApplicationFields({ app }: { app?: Application }) {
  const profile = app?.profile;
  return <>
    <label>Organization<input name="organization" maxLength={160} defaultValue={profile?.organization} /></label>
    <label>Role<input name="role" maxLength={160} defaultValue={profile?.role} /></label>
    <Choice name="stage" label="Stage" values={stages} value={app?.stage} />
    <div className="fields">
      {(["opportunity","channel","employment","arrangement","location","applied"] as const).map(k => {
        const list = k === "opportunity" || k === "channel" || k === "arrangement" ? suggestions[k] : null;
        return <label key={k}>{fields[k]}<input name={k} type={k === "applied" ? "date" : "text"}
          maxLength={160} defaultValue={profile?.[k]} list={list ? `career-${k}` : undefined} />
          {list && <datalist id={`career-${k}`}>{list.map(v => <option key={v} value={v} />)}</datalist>}
        </label>;
      })}
    </div>
    <label>Source URL<input type="url" name="source" maxLength={500} defaultValue={profile?.source} /></label>
    {(["eligibility","registration","compensation","notes"] as const).map(k =>
      <label key={k}>{fields[k]}<textarea name={k} maxLength={2000} defaultValue={profile?.[k]} /></label>)}
  </>;
}

function OfferFields({ app }: { app: Application }) {
  const o = app.offer;
  return <>
    <Choice label="Offer status" name="status" values={offerStates} value={o?.status} />
    <div className="fields">
      <Choice label="Written offer" name="written" values={letterStates} value={o?.written} />
      <Choice label="LOI status" name="loi" values={letterStates} value={o?.loi} />
    </div>
    <p>Leave unknown amounts blank. Use annual figures for CTC, fixed and variable pay. Note the training pay period below.</p>
    <div className="fields">
      <label>Currency<input name="currency" maxLength={3} pattern="[A-Za-z]{3}" required defaultValue={o?.currency ?? "INR"} /></label>
      {Object.entries(amounts).map(([k,label]) => <label key={k}>{label}
        <input name={k} inputMode="decimal" maxLength={15} defaultValue={o?.[k as keyof typeof amounts]} />
      </label>)}
    </div>
    <label>Offer location<input name="location" maxLength={160} defaultValue={o?.location} /></label>
    <label>Conditions<textarea name="conditions" maxLength={2000} defaultValue={o?.conditions} /></label>
    <label>Offer notes<textarea name="notes" maxLength={2000} defaultValue={o?.notes} /></label>
    <p>Set acceptance and joining dates under Activities to keep one schedule.</p>
  </>;
}

function ActivityFields({ draft }: { draft: Extract<CareerDraft, { mode: "activity" }> }) {
  const x = draft.activity;
  const [task, setTask] = useState(x?.task_id ?? "");
  return <>
    <Choice name="kind" label="Activity type" values={kinds} value={x?.kind ?? draft.kind} />
    <label>Round or custom name<input name="label" maxLength={160} defaultValue={x?.label ?? ""} /></label>
    <Choice name="status" label="Activity status" values={statuses} value={x?.status} />
    <div className="fields">
      <label>Date · IST<input name="day" type="date" defaultValue={x?.day ?? ""} /></label>
      <label>Exact time · IST<input name="time" type="time" defaultValue={x?.time ?? ""} /></label>
    </div>
    <p>Only Confirmed dates appear in the agenda. For a confirmed reschedule, update the date and keep Confirmed. Previous dates and references stay in history.</p>
    <label>Source reference<input name="source" maxLength={500} defaultValue={x?.source ?? ""} /></label>
    <label>Linked task<select name="task" value={task} onChange={e => setTask(e.target.value)}>
      <option value="">No link</option>
      <option value="new">Create a task</option>
      {draft.tasks.map(t => <option key={t.id} value={t.id}>{t.title}{t.done ? " · Done" : ""}
        {t.cutoff ? ` · ${displayDate(t.cutoff)} ${t.deadline ?? ""}` : ""}</option>)}
    </select></label>
    {task === "new" && <label>Task title<input name="title" required maxLength={120} /></label>}
    {(task || x?.task_id) && <p>Career manages the linked deadline. Use an open task with no deadline or the same confirmed deadline. Changing status, archiving or unlinking clears that deadline. Plans and completion stay independent. Existing task reminder settings apply.</p>}
  </>;
}

export function CareerEditor({ draft, state, close }: {
  draft: CareerDraft; state: CareerState; close: (created?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [id] = useState(() => crypto.randomUUID());
  const [taskId] = useState(() => crypto.randomUUID());
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const { app, mode } = draft;
  const title = mode === "application" ? app ? "Edit application" : "Add application"
    : mode === "offer" ? app.offer ? "Edit offer" : "Record offer details"
    : mode === "activity" ? draft.activity ? "Edit activity" : "Add activity"
    : draft.check ? "Edit requirement" : "Add requirement";
  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    dialog.current?.querySelector<HTMLElement>(discard ? "footer button" : "input,select")?.focus();
  }, [discard]);
  function cancel() {
    if (state.saving) return;
    if (discard || dirty) setDiscard(!discard);
    else close();
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (discard || state.saving || state.conflict) return;
    const form = new FormData(e.currentTarget);
    const get = (name: string) => String(form.get(name) ?? "").trim() || null;
    const values = Object.fromEntries([...form.keys()].filter(k => k !== "stage" && get(k)).map(k => [k,get(k)]));
    const key = { action: mode, id: app?.id ?? id, version: app?.version ?? 0 };
    let item;
    if (mode === "application") {
      if (!app && !Object.keys(values).length) return setError("Enter at least one application detail.");
      item = { ...key, stage: get("stage"), profile: values };
    } else if (mode === "offer") {
      item = { ...key, offer: { ...values, currency: get("currency")?.toUpperCase() } };
    } else if (mode === "check") {
      item = { ...key, edit: !!draft.check, check: { id: draft.check?.id ?? id, name: get("name"),
        status: get("status"), due: get("due"), source: get("source") } };
    } else {
      const x = draft.activity;
      const task = draft.tasks.find(t => t.id === get("task"));
      if (!get("day") && (get("time") || get("status") === "Confirmed"))
        return setError("Enter a date for a confirmed activity or an exact time.");
      if (task && task.id !== x?.task_id && task.cutoff &&
          (get("status") !== "Confirmed" || task.cutoff !== get("day") || task.deadline !== get("time")))
        return setError("That task has a different deadline. Choose another task or remove the link.");
      item = { ...key, edit: !!x, activity: { id: x?.id ?? id, kind: get("kind"), label: get("label"),
        status: get("status"), day: get("day"), time: get("time"), source: get("source") },
        link: task ? { id: task.id, version: task.version }
          : get("task") === "new" ? { id: taskId, version: 0, title: get("title") } : null };
    }
    const parsed = careerItem.safeParse(item);
    if (!parsed.success) {
      const field = parsed.error.issues[0].path.at(-1);
      return setError(field === "source" && mode === "application" ? "Use an HTTP or HTTPS URL without credentials."
        : typeof field === "string" && Object.hasOwn(amounts, field)
          ? "Use positive amounts or zero, up to 12 digits and two decimals, without commas."
          : "Check dates and text. Remove identity numbers, credentials and file data.");
    }
    setError("");
    if (await state.save(parsed.data)) close(!app ? id : undefined);
  }
  return <dialog ref={dialog} aria-labelledby="career-editor" onCancel={e => { e.preventDefault(); cancel(); }}>
    <form className="editor career-editor" autoComplete="off" onSubmit={submit}
      onChange={() => { setDirty(true); setError(""); }}>
      <h2 id="career-editor">{title}</h2>
      <div className="editor-body">
        <fieldset disabled={discard || state.saving}>
          {mode === "application" ? <ApplicationFields app={app} />
            : mode === "offer" ? <OfferFields app={app} />
            : mode === "activity" ? <ActivityFields draft={draft} />
            : <>
              <label>Requirement<input name="name" required maxLength={160} list="requirements" defaultValue={draft.check?.name} /></label>
              <datalist id="requirements">{requirements.map(v => <option key={v} value={v} />)}</datalist>
              <Choice label="Status" name="status" values={checkStates} value={draft.check?.status} />
              <label>Confirmed due date · IST<input type="date" name="due" defaultValue={draft.check?.due ?? ""} /></label>
              <label>Source reference<input name="source" maxLength={500} defaultValue={draft.check?.source ?? ""} /></label>
            </>}
          <p>References only. Keep Aadhaar, PAN, passwords, bank details and documents out of LifeOS.</p>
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
