import { useState, type FormEvent } from "react";
import {
  BookOpen, CalendarDays, ChevronLeft, ChevronRight, Clock, Download, FileText,
  List, Plus, Search,
} from "lucide-react";
import {
  pageSize, types, type JournalResult, type ListResult, type ReviewResult, type ExportResult,
} from "../lib/journal";
import {
  combined, labels, periods, prompts, range, ratio, type Period, type Summary,
} from "../lib/reviews";
import { date, shift } from "../lib/tasks";
import { JournalEditor, savedItem, type JournalDraft } from "./journal-editor";
import { JournalFeedback } from "./journal-feedback";
import { formatStamp, type JournalState } from "./use-journal";
import { displayDate, displayRange } from "./display-date";
import {
  anyDayFrom, anyDayTo, type EntryFilter, type ExportOptions, type JournalWorkspace,
} from "./use-journal-workspace";

function nextPeriod(day: string, period: Period) {
  if (period === "Morning" || period === "Day") return shift(day, 1);
  return range(shift(range(day, period)[1], 1), period)[0];
}

function PageHead({ title, subtitle, action }: {
  title: string; subtitle: string; action?: React.ReactNode;
}) {
  return <div className="page-head">
    <div>
      <h1>{title}</h1>
      <p className="overview"><span><BookOpen />{subtitle}</span></p>
    </div>
    {action}
  </div>;
}

function SaveError({ state }: { state: JournalState }) {
  if (!state.saveError) return null;
  return <div role="alert" className="notice journal-failure">
    <span>{state.saveError}</span>
    {!state.conflict && <button disabled={state.saving} onClick={state.retry}>Retry journal save</button>}
    <button disabled={state.saving} onClick={state.dismiss}>Dismiss</button>
  </div>;
}

function EntryList({ data, before, timeline, open, onMore, onNewest, empty }: {
  data: ListResult; before: boolean; timeline: boolean; open: (id: string) => void;
  onMore: (cursor: { day: string; id: string }) => void; onNewest: () => void; empty?: string;
}) {
  const rows = data.rows.slice(0, pageSize);
  const more = data.rows.length > pageSize;
  return <>
    {!data.rows.length && <div className="empty">
      {timeline ? <CalendarDays /> : <BookOpen />}
      <p>{empty ?? (timeline
        ? "No timeline entries yet. Add a journal entry and mark it for your timeline."
        : "No entries match these filters. Try a wider date range or another search.")}</p>
    </div>}
    {!!rows.length && <div className={timeline ? "journal-list timeline-list" : "journal-list"}>
      {rows.map(row => <button key={row.id} className="journal-row" onClick={() => open(row.id)}>
        <time dateTime={row.day} aria-label={displayDate(row.day)}>
          <b>{Number(row.day.slice(-2))}</b>
          {new Date(row.day).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })}
        </time>
        <span className="journal-meta">
          <span>{row.kind}</span>
          {row.mood && <span>{row.mood}</span>}
          {row.archived && <span>Archived</span>}
          {timeline && row.timeline && <span>Timeline</span>}
        </span>
        <strong>{row.title ?? "Untitled entry"}<ChevronRight /></strong>
      </button>)}
    </div>}
    {(before || more) && <div className="journal-paging actions">
      {before && <button className="secondary" onClick={onNewest}>
        {timeline ? "Newest timeline entries" : "Newest journal entries"}
      </button>}
      {more && <button className="secondary" onClick={() => {
        const last = rows.at(-1)!;
        onMore({ day: last.day, id: last.id });
      }}>{timeline ? "Load older timeline entries" : "Load older journal entries"}</button>}
    </div>}
  </>;
}

function EntriesPanel({ data, state, control, openEntry, openDraft }: {
  data: ListResult; state: JournalState; control: JournalWorkspace;
  openEntry: (id: string) => void; openDraft: (draft: JournalDraft) => void;
}) {
  const applied = control.filters;
  const [from, setFrom] = useState(applied.from === anyDayFrom ? "" : applied.from);
  const [to, setTo] = useState(applied.to === anyDayTo ? "" : applied.to);
  const [term, setTerm] = useState(applied.term);
  const [type, setType] = useState(applied.type ?? "");
  const [archived, setArchived] = useState(applied.archived);
  const [error, setError] = useState("");
  const filtered = applied.from !== anyDayFrom || applied.to !== anyDayTo || applied.term !== "" ||
    applied.type !== null || applied.archived;

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const start = from || anyDayFrom;
    const end = to || anyDayTo;
    if (start > end) return setError("Choose an end date on or after the start.");
    setError("");
    const next: EntryFilter = {
      from: start, to: end, archived, term: term.trim(), type: type ? type as EntryFilter["type"] : null,
    };
    control.applyFilters(next);
  }
  function reset() {
    setFrom(""); setTo(""); setTerm(""); setType(""); setArchived(false); setError("");
    control.resetFilters();
  }
  return <>
    <details className="journal-tools" open={filtered}>
      <summary>Search and filters{filtered && " · Applied"}</summary>
      <form className="journal-filters" role="search" onSubmit={submit} onReset={e => { e.preventDefault(); reset(); }}>
      <fieldset disabled={state.saving}>
        <label className="journal-search"><span>Search entries</span>
          <span className="journal-search-field"><Search />
            <input type="search" value={term} maxLength={120} placeholder="Title or entry text"
              onChange={e => setTerm(e.target.value)} />
          </span>
        </label>
        <div className="fields">
          <label>Entry type<select value={type} onChange={e => setType(e.target.value)}>
            <option value="">All entry types</option>
            {types.map(t => <option key={t}>{t}</option>)}
          </select></label>
          <label>From date<input type="date" value={from} max={to || undefined}
            onChange={e => setFrom(e.target.value)} /></label>
          <label>Through date<input type="date" value={to} min={from || undefined}
            onChange={e => setTo(e.target.value)} /></label>
        </div>
        <label className="journal-check"><input type="checkbox" checked={archived}
          onChange={e => setArchived(e.target.checked)} /><span>Archived only</span></label>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button type="reset">Reset filters</button>
          <button className="secondary">Apply filters</button>
        </div>
      </fieldset>
      </form>
    </details>
    <EntryList data={data} before={!!control.entryBefore} timeline={false}
      empty={filtered ? "No entries match these filters. Try a wider date range or another search."
        : "No journal entries yet. Write a private entry when you are ready; a blank page needs no mood."}
      open={openEntry} onMore={control.setEntryBefore} onNewest={() => control.setEntryBefore(null)} />
    <div className="journal-new">
      <button className="secondary" disabled={state.saving} onClick={() => openDraft({ mode: "entry" })}>
        <Plus />Write a private entry
      </button>
      <button disabled={state.saving} onClick={() => {
        reset();
        control.openTab("timeline");
      }}><CalendarDays />Personal timeline</button>
    </div>
  </>;
}

function EntryDetail({ data, state, control, openDraft }: {
  data: Extract<JournalResult, { view: "entry" }>; state: JournalState;
  control: JournalWorkspace; openDraft: (draft: JournalDraft) => void;
}) {
  const back = () => control.clearEntry();
  const backLabel = control.tab === "timeline" ? "← Back to timeline" : "← Back to journal";
  if (!data.row) return <section className="journal-detail">
    <button className="secondary" onClick={back}>{backLabel}</button>
    <div className="empty"><BookOpen /><p>That journal entry is not available. It may belong to another account or device.</p></div>
  </section>;
  const row = data.row;
  const latest = data.latest!;
  const old = row.version !== latest;
  const save = (changes: Partial<Parameters<typeof savedItem>[1]>) => void state.save(savedItem(row, changes));
  return <section className="journal-detail">
    <button className="secondary" onClick={back}>{backLabel}</button>
    <article className="journal-entry">
      <div className="journal-meta">
        <time dateTime={row.day}>{displayDate(row.day)}</time><span>{row.kind}</span>
        {row.mood && <span>{row.mood}</span>}
        {row.archived && <span>Archived</span>}
        {row.timeline && <span>On timeline</span>}
      </div>
      <h2>{row.title ?? "Untitled entry"}</h2>
      <p className="journal-body">{row.body[0]}</p>
    </article>
    <dl className="journal-stamps">
      <div><dt>Created</dt><dd>{formatStamp(row.created)} IST</dd></div>
      <div><dt>Edited</dt><dd>{formatStamp(row.edited)} IST</dd></div>
    </dl>
    {old && <p role="status" className="notice">
      Viewing saved revision {row.version} of {latest}. Earlier versions are read-only.
    </p>}
    <div className="toolbar">
      <label>Entry version<select value={row.version} onChange={e => {
        const version = Number(e.target.value);
        control.setEntryRevision(version === latest ? null : version);
      }}>
        {Array.from({ length: latest }, (_, index) => latest - index).map(version =>
          <option key={version} value={version}>{version}{version === latest ? " (latest)" : ""}</option>)}
      </select></label>
      {old && <button className="secondary" onClick={() => control.setEntryRevision(null)}>Latest version</button>}
    </div>
    {!old && <div className="journal-actions">
      <button className="solid" disabled={state.saving} onClick={() => openDraft({ mode: "entry", row })}>
        Edit journal entry
      </button>
      <button className="secondary" disabled={state.saving} onClick={() => save({ archived: !row.archived })}>
        {row.archived ? "Restore entry" : "Archive entry"}
      </button>
      <button className="secondary" disabled={state.saving} onClick={() => save({ timeline: !row.timeline })}>
        {row.timeline ? "Remove from timeline" : "Add to timeline"}
      </button>
    </div>}
  </section>;
}

function EvidenceView({ title, snapshot }: { title: string; snapshot: Summary }) {
  const total = combined(snapshot.habits);
  return <section className="review-evidence" aria-label={title}>
    <div className="evidence-head">
      <h2>{title}</h2>
      <p><Clock />{formatStamp(snapshot.captured)} IST</p>
    </div>
    <p className="evidence-range">Period {displayRange(snapshot.start, snapshot.end)} · IST</p>
    <dl className="journal-stats">
      <div><dt>Distinct completed tasks</dt><dd>{snapshot.tasks.distinct}</dd></div>
      <div><dt>Task completions</dt><dd>{snapshot.tasks.completions}</dd></div>
      <div><dt>Tasks reopened</dt><dd>{snapshot.tasks.reopened}</dd></div>
      <div><dt>Tasks rescheduled</dt><dd>{snapshot.tasks.rescheduled}</dd></div>
    </dl>
    <h3>Habits</h3>
    {!snapshot.habits.length ? <p>No habit evidence for this period.</p> : <>
      <p className="evidence-total">Combined consistency: {ratio(total)}</p>
      <ul className="evidence-list">
        {snapshot.habits.map(h => <li key={h.id}>
          <div><strong>{h.name}</strong><span>{ratio(h)}</span></div>
          <small>{h.done} done · {h.missing} missing · {h.failed} failed · {h.partial} partial of {h.eligible} eligible</small>
        </li>)}
      </ul>
    </>}
    <h3>Goals</h3>
    {!snapshot.goals.length ? <p>No goal evidence for this period.</p> :
      <ul className="evidence-list evidence-goals">
        {snapshot.goals.map(g => <li key={g.id}>
          <div><strong>{g.name}</strong>{g.next && <span>Next milestone: {g.next}</span>}</div>
          {g.unit && <small>Measured in {g.unit}</small>}
          {!!g.points.length && <ul>{g.points.map((p, index) => <li key={`${p.day}-${index}`}>
            <time dateTime={p.day}>{displayDate(p.day)}</time><span>{p.value} {g.unit}</span>
          </li>)}</ul>}
          {!!g.milestones.length && <ul>{g.milestones.map((m, index) => <li key={`${m.day}-${m.name}-${index}`}>
            <time dateTime={m.day}>{displayDate(m.day)}</time><span>Milestone: {m.name}</span>
          </li>)}</ul>}
          {!g.points.length && !g.milestones.length && <small>No recorded points or completed milestones in this period.</small>}
        </li>)}
      </ul>}
  </section>;
}

function ReviewPanel({ data, state, control, openDraft }: {
  data: ReviewResult; state: JournalState; control: JournalWorkspace;
  openDraft: (draft: JournalDraft) => void;
}) {
  const { period, reviewDay, today } = control;
  const [start, end] = range(reviewDay, period);
  const row = data.row;
  const latest = data.latest;
  const old = !!row && latest !== null && row.version !== latest;
  const morning = period === "Morning";
  const writing = labels[period].toLowerCase();
  const canMoveNext = nextPeriod(reviewDay, period) <= today;
  function chooseDay(value: string) {
    if (date.safeParse(value).success && value <= today) control.chooseReviewDay(value);
  }
  function refresh(row: ReviewResult["row"]) {
    if (!row) return;
    void state.save(savedItem(row, { capture: true }));
  }
  return <>
    <div className="toolbar review-controls">
      <label>Review period<select value={period} onChange={e => control.choosePeriod(e.target.value as Period)}>
        {periods.map(p => <option key={p} value={p}>{labels[p]}</option>)}
      </select></label>
      <label>Review date<input type="date" min="0001-01-01" max={today} value={reviewDay}
        onChange={e => chooseDay(e.target.value)} /></label>
      <div className="review-nav">
        <button aria-label="Previous period" title="Previous period" onClick={() => control.moveReview(-1)}>
          <ChevronLeft />
        </button>
        <button className="secondary" disabled={!canMoveNext} onClick={() => control.moveReview(1)}>Next period</button>
      </div>
    </div>
    <p className="review-range">{displayRange(start, end)} · IST</p>
    {old && <p role="status" className="notice">
      Viewing saved revision {row.version} of {latest}. Earlier revisions are read-only.
    </p>}
    <div className="journal-actions review-actions">
      {!old && <button className="solid" disabled={state.saving} onClick={() => openDraft({
        mode: "review", period, day: reviewDay, row: row ?? undefined,
      })}>{row ? "Edit" : "Write"} {writing}</button>}
      {!morning && row && !old && <button className="secondary" disabled={state.saving}
        onClick={() => refresh(row)}>Refresh evidence</button>}
      {old && latest !== null && <button className="secondary"
        onClick={() => control.chooseRevision(latest, latest)}>Latest revision</button>}
    </div>
    {row && latest !== null && latest > 1 && <div className="toolbar">
      <label>Saved version<select value={row.version} onChange={e => control.chooseRevision(Number(e.target.value), latest)}>
        {Array.from({ length: latest }, (_, index) => latest - index).map(version =>
          <option key={version} value={version}>{version}{version === latest ? " (latest)" : ""}</option>)}
      </select></label>
    </div>}
    <p className="review-note">{morning
      ? "Morning reflection has three private prompts and stores no task, habit or goal metrics."
      : row
        ? "The saved evidence snapshot stays frozen when you edit writing. Refresh evidence to capture current metrics and keep the prior version."
        : "Saving captures the current task, habit and goal evidence as a frozen snapshot."}</p>
    {morning && row === null && <p>This morning has no entry yet. A blank page is ready when you are; no mood is assumed.</p>}
    {row && <section className="review-writing">
      <div className="evidence-head">
        <h2>Saved reflection</h2>
        <p>Version {row.version} · Edited {formatStamp(row.edited)} IST</p>
      </div>
      <div className="review-answers">
        {prompts(period).map((prompt, index) => <div key={prompt} className="prompt-answer">
          <h3>{prompt}</h3><p>{row.body[index]}</p>
        </div>)}
      </div>
    </section>}
    {!row && <section className="review-writing">
      <h2>Private prompts</h2>
      <ol className="prompt-list">{prompts(period).map(prompt => <li key={prompt}>{prompt}</li>)}</ol>
    </section>}
    {!morning && row?.evidence && <EvidenceView
      title={`Saved evidence · version ${row.version}`} snapshot={row.evidence} />}
    {!morning && data.live && <EvidenceView
      title={row ? "Live evidence now" : "Current evidence · captured when saved"} snapshot={data.live} />}
  </>;
}

function ExportPanel({ data, state, control }: {
  data?: ExportResult; state: JournalState; control: JournalWorkspace;
}) {
  const applied = control.exportOptions;
  const [from, setFrom] = useState(applied.from === anyDayFrom ? "" : applied.from);
  const [to, setTo] = useState(applied.to === anyDayTo ? "" : applied.to);
  const [entries, setEntries] = useState(applied.entries);
  const [reviews, setReviews] = useState(applied.reviews);
  const [content, setContent] = useState(applied.content);
  const [error, setError] = useState("");
  const matchesApplied = (from || anyDayFrom) === applied.from && (to || anyDayTo) === applied.to &&
    entries === applied.entries && reviews === applied.reviews && content === applied.content;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const start = from || anyDayFrom;
    const end = to || anyDayTo;
    if (start > end) return setError("Choose an end date on or after the start.");
    if (!entries && !reviews) return setError("Choose entries, review snapshots, or both.");
    setError("");
    const next: ExportOptions = { from: start, to: end, entries, reviews, content };
    control.applyExport(next);
  }
  function download() {
    if (!data) return;
    const blob = new Blob([JSON.stringify(data.records, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "lifeos-journal-export.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return <>
    <p className="review-note">Metadata exports include dates, types, moods, versions and capture times, but never entry text, reflection writing or evidence. Include content only when you deliberately select it. Exports include archived entries in the chosen date range.</p>
    <form className="journal-export-form" onSubmit={submit} onChange={() => setError("")}>
      <fieldset disabled={state.saving}>
        <div className="fields">
          <label>From date<input type="date" value={from} max={to || undefined}
            onChange={e => setFrom(e.target.value)} /></label>
          <label>Through date<input type="date" value={to} min={from || undefined}
            onChange={e => setTo(e.target.value)} /></label>
        </div>
        <div className="journal-checks">
          <label className="journal-check"><input type="checkbox" checked={entries}
            onChange={e => setEntries(e.target.checked)} /><span>Include entries</span></label>
          <label className="journal-check"><input type="checkbox" checked={reviews}
            onChange={e => setReviews(e.target.checked)} /><span>Include review snapshots</span></label>
          <label className="journal-check"><input type="checkbox" checked={content}
            onChange={e => setContent(e.target.checked)} /><span>Include entry text and review evidence</span></label>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          <button className="secondary"><FileText />Prepare export</button>
        </div>
      </fieldset>
    </form>
    {!data && control.hasQuery && <p aria-live="polite">Preparing export…</p>}
    {data && matchesApplied && (data.records.length === 0
      ? <p className="journal-export-empty">No records in that date range.</p>
      : <section className="journal-export-result">
        <div className="evidence-head">
          <h2>Prepared export</h2>
          <p>{data.records.length} {data.records.length === 1 ? "record" : "records"} · {applied.content
            ? "Includes entry text and review evidence" : "Metadata only — no entry text, writing or evidence"}</p>
        </div>
        <button className="secondary" onClick={download}><Download />Download JSON</button>
        <pre className="journal-export-json" tabIndex={0} aria-label="Export JSON">{JSON.stringify(data.records, null, 2)}</pre>
      </section>)}
  </>;
}

export function Journal({ state, control, today }: {
  state: JournalState; control: JournalWorkspace; today: string;
}) {
  const [draft, openDraftState] = useState<JournalDraft>();
  const data = state.data;
  const heading = control.entryId ? "Journal entry"
    : control.tab === "entries" ? "Journal"
    : control.tab === "timeline" ? "Personal timeline"
    : control.tab === "review" ? labels[control.period]
    : "Export journal";
  const subtitle = control.entryId ? "Private entry · IST dates"
    : control.tab === "entries" ? "Private entries and reflections · IST dates"
    : control.tab === "timeline" ? "Selected personal milestones, newest first"
    : control.tab === "review" ? `${displayRange(...range(control.reviewDay, control.period))} · IST`
    : "Choose exactly what leaves your journal";
  function openDraft(draft?: JournalDraft) {
    state.dismiss();
    openDraftState(draft);
  }
  const add = control.tab === "entries" && !control.entryId
    ? <button className="solid" disabled={!data || state.saving} onClick={() => openDraft({ mode: "entry" })}>
      <Plus />Add journal entry
    </button> : undefined;
  const tab = (key: JournalWorkspace["tab"], label: string, Icon: typeof List) =>
    <button key={key} aria-pressed={!control.entryId && control.tab === key}
      onClick={() => { openDraft(); control.openTab(key); }}><Icon />{label}</button>;
  return <div className="journal">
    <PageHead title={heading} subtitle={subtitle} action={add} />
    <div className="toolbar goal-tabs journal-tabs" role="group" aria-label="Journal sections">
      {tab("entries", "Entries", List)}
      {tab("timeline", "Timeline", CalendarDays)}
      {tab("review", "Reviews", FileText)}
      {tab("export", "Export", Download)}
    </div>
    {control.hasQuery && <JournalFeedback state={state} />}
    {!draft && <SaveError state={state} />}
    {data?.view === "list" && control.tab === "entries" && !control.entryId && <EntriesPanel
      data={data} state={state} control={control} openEntry={control.openEntry} openDraft={openDraft} />}
    {data?.view === "list" && control.tab === "timeline" && !control.entryId && <EntryList
      data={data} before={!!control.timelineBefore} timeline
      open={control.openEntry} onMore={control.setTimelineBefore} onNewest={() => control.setTimelineBefore(null)} />}
    {data?.view === "entry" && <EntryDetail data={data} state={state} control={control} openDraft={openDraft} />}
    {data?.view === "review" && <ReviewPanel data={data} state={state} control={control} openDraft={openDraft} />}
    {control.tab === "export" && <ExportPanel data={data?.view === "export" ? data : undefined}
      state={state} control={control} />}
    {draft && <JournalEditor key={draft.mode === "entry"
      ? draft.row?.id ?? "new-entry" : `${draft.period}-${draft.day}-${draft.row?.id ?? "new"}`}
      draft={draft} today={today} state={state} close={created => { openDraft(); if (created) control.openEntry(created); }} />}
  </div>;
}

export function TodayJournal({ open, disabled }: { open: (period?: Period) => void; disabled: boolean }) {
  return <section className="journal-links">
    <h2><BookOpen />Journal</h2>
    <button className="evidence" disabled={disabled} onClick={() => open()}>
      <span>Open journal<small>Private entries and personal timeline</small></span><ChevronRight />
    </button>
    <button className="evidence" disabled={disabled} onClick={() => open("Morning")}>
      <span>Morning reflection<small>Three private prompts, no metrics</small></span><ChevronRight />
    </button>
    <button className="evidence" disabled={disabled} onClick={() => open("Day")}>
      <span>Evening review<small>Four prompts and an evidence snapshot</small></span><ChevronRight />
    </button>
  </section>;
}
