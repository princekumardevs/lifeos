import { useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import {
  journalItem, moods, types, type EntryRow, type JournalItem, type ReviewRow, type Writing,
} from "../lib/journal";
import { labels, prompts, range, type Period } from "../lib/reviews";
import type { JournalState } from "./use-journal";
import { EditorConnection } from "./pwa";
import { displayRange } from "./display-date";

export type JournalDraft =
  | { mode: "entry"; row?: EntryRow }
  | { mode: "review"; period: Period; day: string; row?: ReviewRow };

export function savedItem(
  row: Writing,
  changes: Partial<Pick<JournalItem, "archived" | "timeline" | "capture">> = {},
): JournalItem {
  return journalItem.parse({
    id: row.id,
    day: row.day,
    kind: row.kind,
    title: row.title,
    mood: row.mood,
    body: row.body,
    archived: row.archived,
    timeline: row.timeline,
    version: row.version,
    capture: false,
    ...changes,
  });
}

function entryTitle(row?: EntryRow) {
  return row ? "Edit journal entry" : "Add journal entry";
}

export function JournalEditor({ draft, today, state, close }: {
  draft: JournalDraft;
  today: string;
  state: JournalState;
  close: (createdEntry?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const fieldId = (name: string) => `${uid}-${name}`;
  const [newId] = useState(() => draft.row?.id ?? crypto.randomUUID());
  const [dirty, setDirty] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const { saving, conflict } = state;
  const row = draft.row;
  const title = draft.mode === "entry"
    ? entryTitle(row as EntryRow | undefined)
    : `${row ? "Edit" : "Write"} ${labels[draft.period].toLowerCase()}`;
  const disabled = saving || discard || conflict;

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useLayoutEffect(() => {
    if (discard) dialog.current?.querySelector<HTMLButtonElement>("footer button")?.focus();
    else dialog.current?.querySelector<HTMLElement>(
      "input:not([type=checkbox]):not([disabled]),textarea,select:not([disabled])",
    )?.focus();
  }, [discard]);

  function cancel() {
    if (saving) return;
    if (discard) setDiscard(false);
    else if (dirty) setDiscard(true);
    else close();
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (disabled) return;
    const form = new FormData(e.currentTarget);
    const field = (key: string) => String(form.get(key) ?? "");
    let item: unknown;
    if (draft.mode === "entry") {
      const entry = row as EntryRow | undefined;
      const entryTitle = field("title").trim();
      item = {
        id: entry?.id ?? newId,
        version: entry?.version ?? 0,
        day: entry?.day ?? field("day"),
        kind: entry?.kind ?? field("kind"),
        title: entryTitle || null,
        mood: field("mood") || null,
        body: [field("body")],
        archived: entry?.archived ?? false,
        timeline: form.get("timeline") === "on",
        capture: false,
      };
    } else {
      item = {
        id: row?.id ?? newId,
        version: row?.version ?? 0,
        day: draft.day,
        kind: draft.period,
        title: null,
        mood: null,
        body: prompts(draft.period).map((_, index) => field(`prompt-${index}`)),
        archived: false,
        timeline: false,
        capture: false,
      };
    }
    const parsed = journalItem.safeParse(item);
    if (!parsed.success) {
      setError(draft.mode === "entry"
        ? "Check the date, title and entry text. Add some text within 20,000 characters."
        : "Write at least one reflection within the combined limit of 20,000 characters.");
      return;
    }
    setError("");
    if (await state.save(parsed.data)) {
      const created = !row && draft.mode === "entry" ? parsed.data.id : undefined;
      close(created);
    }
  }

  return <dialog ref={dialog} aria-labelledby="journal-dialog-title"
    onCancel={e => { e.preventDefault(); cancel(); }}>
    <form className="editor journal-editor" onSubmit={submit}
      onChange={() => { setDirty(true); setError(""); }}>
      <h2 id="journal-dialog-title">{title}</h2>
      <div className="editor-body">
        <fieldset disabled={saving || discard}>
          {draft.mode === "entry" ? <>
            <div className="fields">
              <div className="journal-field">
                <label htmlFor={fieldId("day")}>Entry date</label>
                <input id={fieldId("day")} name="day" type="date" required min="0001-01-01" max={today}
                  disabled={!!row} defaultValue={row?.day ?? today} />
              </div>
              <div className="journal-field">
                <label htmlFor={fieldId("kind")}>Entry type</label>
                <select id={fieldId("kind")} name="kind" required disabled={!!row}
                  defaultValue={row?.kind ?? "Journal"}>
                  {types.map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
            </div>
            <div className="journal-field">
              <label htmlFor={fieldId("title")}>Title (optional)</label>
              <input id={fieldId("title")} name="title" maxLength={160} defaultValue={row?.title ?? ""} />
            </div>
            <div className="journal-field">
              <label htmlFor={fieldId("mood")}>Mood (optional)</label>
              <select id={fieldId("mood")} name="mood" defaultValue={row?.mood ?? ""}>
                <option value="">No mood</option>
                {moods.map(m => <option key={m}>{m}</option>)}
              </select>
            </div>
            <div className="journal-field">
              <label htmlFor={fieldId("body")}>Entry</label>
              <textarea id={fieldId("body")} name="body" rows={8} required maxLength={20000}
                defaultValue={row?.body[0] ?? ""} />
            </div>
            <label className="journal-check"><input type="checkbox" name="timeline"
              defaultChecked={row?.timeline ?? false} /><span>Show on personal timeline</span></label>
            {row && <p>Date and type stay fixed after saving. Each edit keeps the previous version.</p>}
          </> : <>
            <p>{displayRange(...range(draft.day, draft.period))} · IST</p>
            {draft.period === "Morning"
              ? <p>Morning reflection keeps three private prompts and does not capture metrics.</p>
              : <p>{row ? "Saving keeps the stored evidence snapshot. Use Refresh evidence from the review to capture fresh metrics."
                : "Saving captures the current task, habit and goal evidence snapshot."}</p>}
            {prompts(draft.period).map((prompt, index) => <div className="journal-field" key={prompt}>
              <label htmlFor={fieldId(`prompt-${index}`)}>{prompt}</label>
              <textarea id={fieldId(`prompt-${index}`)} name={`prompt-${index}`} rows={draft.period === "Day" ? 3 : 4}
                maxLength={20000} defaultValue={row?.body[index] ?? ""} />
            </div>)}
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
          <div className="actions"><button type="button" disabled={saving} onClick={cancel}>Cancel</button>
            <button className="solid" disabled={saving || conflict}>
              {saving ? "Saving…" : state.saveError && !conflict ? "Retry save" : "Save"}
            </button></div>
        </>}
      </footer>
    </form>
  </dialog>;
}
