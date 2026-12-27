import { useLayoutEffect, useRef, useState } from "react";
import { CalendarDays, Flag, LoaderCircle } from "lucide-react";
import { task, type Task } from "../lib/tasks";
import type { SyncState } from "../lib/sync";

const fields = {
  title: "Task", planned: "Plan date", time: "Plan time",
  cutoff: "Deadline date", deadline: "Deadline time",
};
type Field = keyof typeof fields;

export function TaskEditor({ item, state, save, cancel }: {
  item: Task;
  state: SyncState;
  save: (value: Task) => Promise<void>;
  cancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState<{ field: Field; message: string } | null>(null);
  const [discard, setDiscard] = useState(false);
  const saving = state.save === "saving";
  const conflict = state.save === "conflict";
  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => {
      element.close();
      // Rescheduling may have moved the invoking row out of this view.
      if (document.activeElement === document.body) document.querySelector<HTMLButtonElement>(".add-task")?.focus();
    };
  }, []);
  useLayoutEffect(() => {
    if (discard) dialog.current?.querySelector("button")?.focus();
  }, [discard]);

  function requestCancel() {
    if (saving) return;
    if (discard) return setDiscard(false);
    const dirty = Array.from(dialog.current!.querySelectorAll("input")).some(
      (input) => input.value !== input.defaultValue || input.validity.badInput,
    );
    if (dirty) setDiscard(true);
    else cancel();
  }
  function input(key: Field, type: "text" | "date" | "time") {
    const invalid = error?.field === key;
    return (
      <div>
        <label htmlFor={key}>
          {key === "planned" && <CalendarDays />}{key === "cutoff" && <Flag />}{fields[key]}
        </label>
        <input id={key} type={type} name={key} defaultValue={item[key] || ""}
          required={key === "title"} maxLength={key === "title" ? 120 : undefined}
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
        if (saving || discard || conflict) return;
        const form = new FormData(e.currentTarget);
        const field = (key: Field) => String(form.get(key) || "").trim() || null;
        const result = task.safeParse({
          ...item, title: field("title"), planned: field("planned"), time: field("time"),
          cutoff: field("cutoff"), deadline: field("deadline"),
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
        <h2 id="editor-title">{item.version ? "Edit task" : "Add task"}</h2>
        <div className="editor-body">
          <fieldset disabled={saving || discard} onInput={() => setError(null)}>
            {input("title", "text")}
            <div className="fields">
              {input("planned", "date")}
              {input("time", "time")}
              {input("cutoff", "date")}
              {input("deadline", "time")}
            </div>
            <p>Optional dates and times in IST. No deadline alerts.</p>
          </fieldset>
        </div>
        <footer>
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
