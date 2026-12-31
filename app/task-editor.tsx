import { useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, Flag, History, LoaderCircle } from "lucide-react";
import { categories, priorities, task, zone, type Activity, type Task } from "../lib/tasks";
import { EditorConnection } from "./pwa";
import { displayDate } from "./display-date";
import type { SyncState } from "../lib/sync";

const fields = {
  title: "Task", planned: "Plan date", time: "Plan time",
  cutoff: "Deadline date", deadline: "Deadline time",
  category: "Category", priority: "Priority", description: "Description",
};
type Field = keyof typeof fields;

export function TaskEditor({ item, state, save, cancel, loadHistory, careerLinked }: {
  careerLinked?: boolean;
  item: Task;
  state: SyncState;
  save: (value: Task) => Promise<void>;
  cancel: () => void;
  loadHistory: (id?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<{ field: Field; message: string } | null>(null);
  const [discard, setDiscard] = useState(false);
  const [history, setHistory] = useState(false);
  const saving = state.save === "saving";
  const conflict = state.save === "conflict";
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    element.querySelector("input")?.focus();
    return () => {
      element.close();
      // Rescheduling may have moved the invoking row out of this view.
      if (document.activeElement === document.body) {
        const capture = document.querySelector<HTMLElement>(matchMedia("(max-width: 767px)").matches ? ".add-task" : ".desktop-capture");
        (capture ?? document.getElementById("tasks"))?.focus();
      }
    };
  }, []);
  useLayoutEffect(() => {
    if (discard) dialog.current?.querySelector<HTMLButtonElement>("footer button")?.focus();
  }, [discard]);

  function requestCancel() {
    if (saving) return;
    if (discard) return setDiscard(false);
    if (history) return showHistory(false);
    const dirty = Array.from(dialog.current!.querySelectorAll("input,textarea,select")).some(
      (input) => input instanceof HTMLSelectElement ? input.value !== (item.priority ?? "none") :
      (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) &&
      (input.value !== input.defaultValue || input.validity.badInput),
    );
    if (dirty) setDiscard(true);
    else cancel();
  }
  function showHistory(visible: boolean) {
    setHistory(visible);
    loadHistory(visible ? item.id : undefined);
    dialog.current?.querySelector(".editor-body")?.scrollTo(0, 0);
  }
  function input(key: Field, type: "text" | "date" | "time") {
    const invalid = error?.field === key;
    return (
      <div>
        <label htmlFor={key}>
          {key === "planned" && <CalendarDays />}{key === "cutoff" && <Flag />}{fields[key]}
        </label>
        <input id={key} type={type} name={key} defaultValue={item[key] || ""}
          readOnly={careerLinked && (key === "cutoff" || key === "deadline")}
          required={key === "title"} maxLength={key === "title" ? 120 : key === "category" ? 40 : undefined}
          list={key === "category" ? "categories" : undefined}
          placeholder={key === "title" ? "What needs to be done?" : undefined}
          aria-invalid={invalid} aria-describedby={invalid ? "validation" : undefined} />
        {invalid && <span role="alert" id="validation">{error.message}</span>}
      </div>
    );
  }
  return (
    <dialog ref={dialog} aria-labelledby="editor-title" onCancel={(e) => {
      e.preventDefault();
      requestCancel();
    }}>
      <form className="editor" noValidate onSubmit={(e) => {
        e.preventDefault();
        if (saving || discard || conflict || history) return;
        const form = new FormData(e.currentTarget);
        const field = (key: Field) => String(form.get(key) || "").trim() || null;
        const planned = field("planned");
        const result = task.safeParse({
          ...item, title: field("title"), planned, time: item.planned && !planned ? null : field("time"),
          cutoff: field("cutoff"), deadline: field("deadline"),
          category: field("category"), description: field("description"), priority: field("priority"),
        });
        // Native inputs serialize incomplete date/time segments as an empty value.
        const incomplete = e.currentTarget.querySelector<HTMLInputElement>("input:invalid");
        if (incomplete || !result.success) {
          const key = incomplete?.name ?? (!result.success ? result.error.issues[0].path[0] : undefined);
          const invalid = (key ?? (field("time") && !field("planned") ? "planned" : "cutoff")) as Field;
          setError({ field: invalid, message: invalid === "title" ? "Enter a task title."
            : `Enter a valid ${fields[invalid].toLowerCase()}.` });
          e.currentTarget.querySelector<HTMLInputElement>(`[name="${invalid}"]`)?.focus();
          return;
        }
        setError(null);
        void save(result.data);
      }}>
        <div className="editor-head">
          <h2 id="editor-title">{history ? "Task history" : item.version ? "Edit task" : "Add task"}</h2>
          {item.version > 0 && <button type="button" disabled={saving || discard}
            onClick={() => showHistory(!history)}><History />{history ? "Back to edit" : "Task history"}</button>}
        </div>
        <div className="editor-body">
          {history && <TaskHistory item={item} state={state} retry={() => loadHistory(item.id)} />}
          <fieldset hidden={history} disabled={saving || discard || history} onInput={() => setError(null)}>
            {input("title", "text")}
            <div className="fields">
              {input("planned", "date")}
              {input("time", "time")}
              {input("cutoff", "date")}
              {input("deadline", "time")}
              <div>
                <label htmlFor="priority">Priority</label>
                <select id="priority" name="priority" defaultValue={item.priority ?? "none"}>
                  {priorities.map(p => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
                </select>
              </div>
              {input("category", "text")}
              <datalist id="categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
            </div>
            <label htmlFor="description">Description</label>
            <textarea id="description" name="description" rows={2} maxLength={2000} defaultValue={item.description ?? ""} />
            <p>{careerLinked ? "Edit the deadline in Career. Task reminder settings apply." : "Optional dates and times in IST. Plans and deadlines are independent."}</p>
          </fieldset>
        </div>
        <footer hidden={history}>
          <EditorConnection />
          {discard ? <>
            <p role="alert">Discard unsaved changes?</p>
            <div className="actions">
              <button type="button" className="secondary" onClick={() => setDiscard(false)}>Keep editing</button>
              <button type="button" className="solid" onClick={cancel}>Discard</button>
            </div>
          </> : <>
            {state.saveError && <p role="alert">{state.saveError}
              {conflict && " Copy your edits, then cancel and reopen the task."}
            </p>}
            {state.error && <p role="alert">{state.error}</p>}
            <div className="actions">
              <button className="secondary" type="button" disabled={saving} onClick={requestCancel}>Cancel</button>
              <button className="solid" disabled={saving || conflict}>
                {saving ? <span role="status"><LoaderCircle className="spin" />Saving…</span>
                  : state.save === "failed" ? "Retry save" : "Save"}
              </button>
            </div>
          </>}
        </footer>
      </form>
    </dialog>
  );
}

function planLabel(day: string | null, time: string | null) {
  return day ? [displayDate(day), time].filter(Boolean).join(" ") : "Inbox";
}

export function eventTime(at: string) {
  return new Date(at).toLocaleString("en-IN", { timeZone: zone, dateStyle: "medium", timeStyle: "short" }) + " IST";
}

function TaskHistory({ item, state, retry }: { item: Task; state: SyncState; retry: () => void }) {
  const history = state.data?.history;
  const events: Activity | undefined = history?.id === item.id ? history.events : undefined;
  return <>
    <strong>{item.title}</strong>
    {state.error ? <div role="alert" className="notice">Unable to refresh history.<button type="button" onClick={retry}>Retry</button></div>
      : state.phase === "refreshing" ? <p role="status">Loading history…</p>
      : !events?.length && <p>No recorded activity yet.</p>}
    <ol className="activity">{events?.map((event, i) => <li key={i}>
      <strong>{event.kind === "completed" ? "Completed" : event.kind === "reopened" ? "Reopened" : "Rescheduled"}</strong>
      {event.kind === "rescheduled" && <div>{planLabel(event.old_plan, event.old_time)} → {planLabel(event.new_plan, event.new_time)}</div>}
      <p>{eventTime(event.occurred_at)}</p>
    </li>)}</ol>
  </>;
}
