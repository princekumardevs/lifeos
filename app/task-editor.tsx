import { useState } from "react";
import { task, type Task } from "../lib/tasks";

export function TaskEditor({ item, saving, failed, save, cancel }: {
  item: Task;
  saving: boolean;
  failed: boolean;
  save: (value: Task) => Promise<void>;
  cancel: () => void;
}) {
  const [error, setError] = useState("");
  return (
    <form className="editor" onSubmit={(e) => {
      e.preventDefault();
      if (saving) return;
      const form = new FormData(e.currentTarget);
      const field = (key: string) => String(form.get(key) || "").trim() || null;
      const result = task.safeParse({
        ...item, title: field("title"), planned: field("planned"), time: field("time"),
        cutoff: field("cutoff"), deadline: field("deadline"),
      });
      if (!result.success) {
        setError("Check the title and include a valid date for each time.");
        return;
      }
      setError("");
      void save(result.data);
    }}>
      <fieldset disabled={saving}>
        <label>
          Task
          <input autoFocus required maxLength={120} name="title" defaultValue={item.title} />
        </label>
        <div className="fields">
          {(["planned", "time", "cutoff", "deadline"] as const).map((key, i) => (
            <label key={key}>
              {["Plan date", "Plan time", "Deadline date", "Deadline time"][i]}
              <input name={key} type={i % 2 ? "time" : "date"} defaultValue={item[key] || ""} />
            </label>
          ))}
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="solid">{failed ? "Retry save" : "Save"}</button>
        <button type="button" onClick={cancel}>Cancel</button>
      </fieldset>
    </form>
  );
}
