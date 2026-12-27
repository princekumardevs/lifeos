import { useState } from "react";
import { Search, SlidersHorizontal } from "lucide-react";
import { categories, clearFilters, filters, priorities, type Filters } from "../lib/tasks";

export function TaskFilters({ inbox, apply, disabled }: {
  inbox: boolean; apply: (filters?: Filters) => void; disabled: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState(false);
  const [summary, setSummary] = useState("");
  return <form className="filters" role="search" onSubmit={e => {
    e.preventDefault();
    const parsed = filters.safeParse({ ...clearFilters, ...Object.fromEntries(new FormData(e.currentTarget)) });
    setError(!parsed.success);
    if (!parsed.success) return;
    setSummary(Object.values(parsed.data).filter(Boolean).join(" · "));
    apply(parsed.data);
  }} onReset={() => {
    setSummary("");
    setError(false);
    apply();
  }}>
    <fieldset disabled={disabled}>
      <div className="search-line">
        <input type="search" name="term" maxLength={120} placeholder="Search tasks" aria-label="Search title and description" />
        <button type="submit" className="secondary" aria-label="Search tasks"><Search /></button>
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><SlidersHorizontal />Filters</button>
      </div>
      <div hidden={!expanded}>
        <div className="fields">
          <label>Status<select name="status">
            <option value="">All tasks</option><option value="active">Active</option><option value="completed">Completed</option>
          </select></label>
          <label>Priority<select name="priority">
            <option value="">Any priority</option>
            {priorities.map(p => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
          </select></label>
          <label>Category<input name="category" placeholder="Any category" maxLength={40} list="filter-categories" /></label>
          <datalist id="filter-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
          {!inbox && <label>Plan<select name="plan">
            <option value="">Any plan</option><option value="planned">Planned</option><option value="unplanned">Unplanned</option>
          </select></label>}
          <label>Timing<select name="schedule">
            <option value="">Any time</option><option value="overdue">Overdue deadlines</option>
            {!inbox && <option value="missed">Missed plans</option>}<option value="upcoming">Upcoming</option>
          </select></label>
        </div>
      </div>
      {(expanded || summary) && <div className="actions">
        <p>{summary && `Applied: ${summary}`}</p>
        <button type="reset">Reset</button>
        {expanded && <button className="secondary">Apply filters</button>}
      </div>}
      {error && <p role="alert">Check the search and category fields.</p>}
    </fieldset>
  </form>;
}
