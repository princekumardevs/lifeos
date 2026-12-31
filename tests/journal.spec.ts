import { expect, test, type Page } from "@playwright/test";
import { navigate } from "./navigation";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const origin = "http://127.0.0.1:3127";
const clock = new Date("2026-12-27T08:00:00Z");

test.beforeEach(async ({ context, request, page }) => {
  page.setDefaultTimeout(8000);
  const response = await request.post("/api/journal", { headers: { origin } });
  expect(response.status()).toBe(503);
  expect(response.headers()["cache-control"]).toContain("no-store");
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.clock.setFixedTime(clock);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await navigate(page, "Journal");
  await expect(button(page, "Add journal entry")).toBeEnabled();
});

async function save(page: Page) {
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

async function inspect(page: Page, name: string) {
  for (const width of [360, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: width >= 768 ? 950 : 844 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const issues = await page.evaluate(() => [...document.querySelectorAll(
      "html,dialog,.editor-body,.journal,.journal-filters,.journal-list,.journal-row,.journal-entry,.review-controls,.review-evidence,.journal-actions,nav,.module-nav,.toolbar",
    )].filter(node => node.scrollWidth > node.clientWidth + 1 ||
      (innerWidth < 768 && node.matches("button") && node.clientWidth &&
        (node.getBoundingClientRect().width < 47.9 || node.getBoundingClientRect().height < 48)))
      .map(node => node.className || node.textContent?.slice(0, 30)));
    expect(issues, `${name} ${width}`).toEqual([]);
    if (process.env.LIFEOS_SCREENSHOTS) await page.screenshot({
      path: `${process.env.LIFEOS_SCREENSHOTS}/${width}-journal-${name}.png`, animations: "disabled",
    });
  }
}

async function failJournalOpen(page: Page) {
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === "lifeos-journal") {
        indexedDB.open = open;
        throw new Error("Synthetic failure");
      }
      return open(name, version);
    };
  });
}

test("private entries, revisions, search, archive, timeline, export and paging", async ({ page }) => {
  test.setTimeout(120000);
  await expect(page.getByText(/No journal entries yet/)).toBeVisible();
  await inspect(page, "empty");

  await button(page, "Add journal entry").click();
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Entry date")).toBeFocused();
  await dialog.getByLabel("Entry date").fill("2026-12-20");
  await dialog.getByLabel("Entry type").selectOption("Decision");
  await dialog.getByLabel("Title (optional)").fill("Choose a quieter morning");
  await dialog.getByLabel("Mood (optional)").selectOption("Calm");
  await dialog.getByLabel("Entry", { exact: true }).fill("Private alpha thought about the garden.\nSecond line.");
  await dialog.getByLabel("Show on personal timeline").check();
  await inspect(page, "editor");
  await save(page);

  await expect(page.getByRole("heading", { name: "Journal entry" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Choose a quieter morning" })).toBeVisible();
  await expect(page.locator(".journal-entry time")).toHaveText("20 Dec 2026");
  await expect(page.locator(".journal-entry time")).toHaveAttribute("datetime", "2026-12-20");
  await expect(page.locator(".journal-entry")).toContainText("Decision");
  await expect(page.locator(".journal-entry")).toContainText("Calm");
  await expect(page.locator(".journal-entry")).toContainText("On timeline");
  await expect(page.getByText(/Private alpha thought about the garden/)).toBeVisible();

  await button(page, "Edit journal entry").click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Entry date")).not.toBeEditable();
  await dialog.getByLabel("Title (optional)").fill("Choose a slower morning");
  await dialog.getByLabel("Entry", { exact: true }).fill("Revised private reflection mentions the ocean.");
  await save(page);
  await expect(page.getByRole("heading", { name: "Choose a slower morning" })).toBeVisible();
  await expect(page.getByText(/Revised private reflection mentions the ocean/)).toBeVisible();

  await page.getByLabel("Entry version").selectOption("1");
  await expect(page.getByText("Viewing saved revision 1 of 2")).toBeVisible();
  await expect(page.locator(".journal-entry")).toContainText("Private alpha thought");
  await expect(button(page, "Edit journal entry")).toHaveCount(0);
  await page.getByLabel("Entry version").selectOption("2");
  await expect(button(page, "Edit journal entry")).toBeVisible();

  await button(page, "← Back to journal").click();
  await expect(page.locator(".journal-row")).toHaveCount(1);
  await expect(page.locator(".journal-row")).toContainText("Choose a slower morning");
  await expect(page.locator(".journal-row")).not.toContainText("Revised private reflection");

  await page.getByText("Search and filters", { exact: true }).press("Enter");
  await page.getByLabel("Search entries").fill("ocean");
  await button(page, "Apply filters").click();
  await expect(page.locator(".journal-row")).toHaveCount(1);
  await page.getByLabel("Search entries").fill("absent-term");
  await button(page, "Apply filters").click();
  await expect(page.locator(".journal-row")).toHaveCount(0);
  await expect(page.getByText(/No entries match/)).toBeVisible();
  await button(page, "Reset filters").click();
  await expect(page.locator(".journal-row")).toHaveCount(1);

  await page.getByText("Search and filters", { exact: true }).click();
  await page.getByLabel("Entry type").selectOption("Lesson");
  await button(page, "Apply filters").click();
  await expect(page.locator(".journal-row")).toHaveCount(0);
  await button(page, "Reset filters").click();
  await expect(page.locator(".journal-row")).toHaveCount(1);

  await page.locator(".journal-row").click();
  await button(page, "Archive entry").click();
  await expect(button(page, "Restore entry")).toBeVisible();
  await button(page, "← Back to journal").click();
  await expect(page.locator(".journal-row")).toHaveCount(0);
  await page.getByText("Search and filters", { exact: true }).click();
  await page.getByLabel("Archived only").check();
  await button(page, "Apply filters").click();
  await expect(page.locator(".journal-row")).toHaveCount(1);
  await page.locator(".journal-row").click();
  await button(page, "Restore entry").click();
  await button(page, "← Back to journal").click();
  await button(page, "Reset filters").click();
  await expect(page.locator(".journal-row")).toHaveCount(1);

  await button(page, "Timeline").click();
  await expect(page.getByRole("heading", { name: "Personal timeline" })).toBeVisible();
  await expect(page.locator(".journal-row")).toHaveCount(1);
  await page.locator(".journal-row").click();
  await button(page, "Remove from timeline").click();
  await expect(button(page, "Add to timeline")).toBeVisible();
  await button(page, "← Back to timeline").click();
  await expect(page.getByText(/No timeline entries yet/)).toBeVisible();

  await button(page, "Export").click();
  await expect(page.getByRole("heading", { name: "Export journal" })).toBeVisible();
  await expect(page.locator(".journal-export-result")).toHaveCount(0);
  await button(page, "Prepare export").click();
  await expect(page.locator(".journal-export-result")).toContainText("Metadata only");
  let json = page.getByLabel("Export JSON");
  await expect(json).toContainText("Choose a slower morning");
  await expect(json).not.toContainText("Revised private reflection");
  await expect(json).not.toContainText('"body"');

  await page.getByLabel("Include entries").uncheck();
  await page.getByLabel("Include review snapshots").uncheck();
  await expect(page.locator(".journal-export-result")).toHaveCount(0);
  await button(page, "Prepare export").click();
  await expect(page.getByRole("alert").filter({ hasText: "Choose entries" })).toBeVisible();
  await expect(page.locator(".journal-export-result")).toHaveCount(0);
  await page.getByLabel("Include entries").check();
  await page.getByLabel("Include entry text and review evidence").check();
  await button(page, "Prepare export").click();
  await expect(page.locator(".journal-export-result")).toContainText("Includes entry text and review evidence");
  json = page.getByLabel("Export JSON");
  await expect(json).toContainText("Revised private reflection mentions the ocean.");
  await expect(json).toContainText('"body"');
  await button(page, "Switch to light mode").click();
  await inspect(page, "export-light");
  await button(page, "Switch to dark mode").click();
  const downloadPromise = page.waitForEvent("download");
  await button(page, "Download JSON").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("lifeos-journal-export.json");

  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("lifeos-journal", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("entries", "readwrite");
      const store = tx.objectStore("entries");
      const now = new Date().toISOString();
      for (let i = 0; i < 21; i++) {
        const day = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10);
        store.put({
          id: crypto.randomUUID(), day, kind: "Journal", title: `Seeded entry ${i + 1}`, mood: null,
          body: [`Seeded body ${i + 1}`], archived: false, timeline: false,
          created: now, edited: now, version: 1, evidence: null,
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  await navigate(page, "Journal");
  await expect(button(page, "Add journal entry")).toBeEnabled();
  await expect(page.locator(".journal-row")).toHaveCount(20);
  await button(page, "Load older journal entries").click();
  await expect(page.locator(".journal-row")).toHaveCount(2);
  await expect(button(page, "Load older journal entries")).toHaveCount(0);
  await button(page, "Newest journal entries").click();
  await expect(page.locator(".journal-row")).toHaveCount(20);
});

async function addTask(page: Page, title: string, complete = false) {
  await button(page, "Today").click();
  await button(page, "Add task").click();
  await page.getByRole("dialog").getByLabel("Task", { exact: true }).fill(title);
  await save(page);
  if (complete) await page.getByLabel(`Toggle ${title}`).click();
}

test("preview keeps an archived early completion in the review for its IST day", async ({ page }) => {
  await navigate(page, "Goals");
  await button(page, "Add goal").click();
  await page.getByLabel("Goal name").fill("Early start");
  await page.getByLabel("Measure by").selectOption("milestone");
  await page.getByLabel("Start date").fill("2026-12-28");
  await save(page);
  await button(page, "Add milestone").click();
  await page.getByLabel("Milestone name").fill("Draft");
  await save(page);
  await button(page, "Complete Draft").click();
  await expect(button(page, "Reopen Draft")).toBeVisible();
  await button(page, "Archive Draft").click();
  await expect(page.getByText(/Archived milestones \(1\)/)).toBeVisible();
  await navigate(page, "Journal");
  await button(page, "Reviews").click();
  await page.getByLabel("Review period").selectOption("Day");
  await expect(page.getByText("Milestone: Draft", { exact: true })).toBeVisible();
  await button(page, "Previous period").click();
  await expect(page.getByText("No goal evidence for this period.")).toBeVisible();
});

test("morning and evening prompts, live and frozen evidence, refresh and period alignment", async ({ page }) => {
  test.setTimeout(120000);
  await addTask(page, "Finish review", true);
  await navigate(page, "Journal");
  await button(page, "Reviews").click();
  await expect(page.getByRole("heading", { name: "Morning reflection" })).toBeVisible();
  await expect(page.getByText(/stores no task, habit or goal metrics/)).toBeVisible();

  await button(page, "Write morning reflection").click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("What matters today?").fill("Private morning intention");
  await save(page);
  await expect(page.getByText("Private morning intention")).toBeVisible();
  await expect(page.getByRole("region", { name: /Saved evidence/ })).toHaveCount(0);
  await expect(page.getByLabel("Saved version")).toHaveCount(0);

  await button(page, "Edit morning reflection").click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("What matters today?").fill("Updated morning intention");
  await save(page);
  await expect(page.getByText("Updated morning intention")).toBeVisible();
  await page.getByLabel("Saved version").selectOption("1");
  await expect(page.getByText("Viewing saved revision 1 of 2")).toBeVisible();
  await expect(page.getByText("Private morning intention")).toBeVisible();
  await page.getByLabel("Saved version").selectOption("2");
  await expect(page.getByText("Updated morning intention")).toBeVisible();

  await page.getByLabel("Review period").selectOption("Day");
  await expect(page.getByRole("heading", { name: "Evening review" })).toBeVisible();
  let live = page.getByRole("region", { name: "Current evidence · captured when saved" });
  await expect(live).toContainText("Task completions");
  await expect(live.locator(".journal-stats dd").nth(1)).toHaveText("1");
  await expect(live).toContainText("No habit evidence for this period.");
  await expect(live).toContainText("No goal evidence for this period.");

  await button(page, "Write evening review").click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("What went well?")).toBeFocused();
  await dialog.getByLabel("What went well?").fill("Good progress");
  await dialog.getByLabel("What should change tomorrow?").fill("Protect focus");
  await inspect(page, "review-editor");
  await save(page);
  let saved = page.getByRole("region", { name: "Saved evidence · version 1" });
  await expect(saved).toBeVisible();
  await expect(saved.locator(".journal-stats dd").nth(1)).toHaveText("1");
  await expect(page.getByRole("region", { name: "Live evidence now" })).toBeVisible();
  await expect(page.getByText("Good progress")).toBeVisible();
  await inspect(page, "review-saved");

  await addTask(page, "Second win", true);
  await navigate(page, "Journal");
  await button(page, "Reviews").click();
  await page.getByLabel("Review period").selectOption("Day");
  saved = page.getByRole("region", { name: "Saved evidence · version 1" });
  await expect(saved.locator(".journal-stats dd").nth(1)).toHaveText("1");
  live = page.getByRole("region", { name: "Live evidence now" });
  await expect(live.locator(".journal-stats dd").nth(1)).toHaveText("2");
  await button(page, "Refresh evidence").click();
  saved = page.getByRole("region", { name: "Saved evidence · version 2" });
  await expect(saved).toBeVisible();
  await expect(saved.locator(".journal-stats dd").nth(1)).toHaveText("2");
  await page.getByLabel("Saved version").selectOption("1");
  await expect(page.getByText("Viewing saved revision 1 of 2")).toBeVisible();
  await expect(page.getByRole("region", { name: "Saved evidence · version 1" })
    .locator(".journal-stats dd").nth(1)).toHaveText("1");
  await expect(button(page, "Edit evening review")).toHaveCount(0);
  await page.getByLabel("Saved version").selectOption("2");
  await expect(button(page, "Edit evening review")).toBeVisible();

  await page.getByLabel("Review period").selectOption("Week");
  await expect(page.getByRole("heading", { name: "Weekly review" })).toBeVisible();
  await expect(page.getByLabel("Review date")).toHaveValue("2026-12-21");
  await page.getByLabel("Review date").fill("2026-12-16");
  await expect(page.getByLabel("Review date")).toHaveValue("2026-12-14");
  await button(page, "Previous period").click();
  await expect(page.getByLabel("Review date")).toHaveValue("2026-12-07");
  await button(page, "Next period").click();
  await expect(page.getByLabel("Review date")).toHaveValue("2026-12-14");
  await button(page, "Next period").click();
  await expect(page.getByLabel("Review date")).toHaveValue("2026-12-21");
  await expect(button(page, "Next period")).toBeDisabled();

  await button(page, "Today").click();
  await expect(page.getByText("Private morning intention")).toHaveCount(0);
  await expect(page.getByText("Updated morning intention")).toHaveCount(0);
  await expect(page.getByText("Good progress")).toHaveCount(0);
  await expect(page.getByText("Protect focus")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Journal" })).toBeVisible();
  await page.getByRole("button", { name: /Open journal/ }).click();
  await expect(page.getByRole("heading", { name: "Journal", level: 1 })).toBeVisible();
  await button(page, "Today").click();
  await page.getByRole("button", { name: /Morning reflection/ }).click();
  await expect(page.getByRole("heading", { name: "Morning reflection" })).toBeVisible();
  await expect(page.getByText("Updated morning intention")).toBeVisible();
  await button(page, "Today").click();
  await page.getByRole("button", { name: /Evening review/ }).click();
  await expect(page.getByRole("heading", { name: "Evening review" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Saved evidence · version 2" })).toBeVisible();
});

test("keyboard, save failure, stale refresh and competing edits retain the draft", async ({ page, context }) => {
  test.setTimeout(120000);
  await button(page, "Add journal entry").click();
  let dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Entry date")).toBeFocused();
  await dialog.getByLabel("Entry", { exact: true }).fill("Unsaved thought");
  await page.keyboard.press("Escape");
  await expect(button(page, "Keep editing")).toBeFocused();
  await button(page, "Keep editing").click();
  await expect(dialog.getByLabel("Entry", { exact: true })).toHaveValue("Unsaved thought");
  await page.keyboard.press("Escape");
  await expect(button(page, "Keep editing")).toBeFocused();
  await button(page, "Discard").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await button(page, "Add journal entry").click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title (optional)").fill("Resilient entry");
  await dialog.getByLabel("Entry", { exact: true }).fill("Keep this draft safe.");
  await failJournalOpen(page);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Journal save not confirmed");
  await expect(dialog.getByRole("button", { name: "Retry save" })).toBeVisible();
  await inspect(page, "error");
  await dialog.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Resilient entry" })).toBeVisible();

  await button(page, "← Back to journal").click();
  await expect(page.locator(".journal-row")).toHaveCount(1);
  await failJournalOpen(page);
  await navigate(page, "Refresh");
  await expect(page.getByRole("alert").filter({ hasText: "Couldn’t refresh journal" })).toBeVisible();
  await expect(page.getByText(/May be out of date · Last journal sync/)).toBeVisible();
  await button(page, "Retry journal").click();
  await expect(page.getByText(/Couldn’t refresh journal/)).toHaveCount(0);
  await inspect(page, "stale-recovered");

  const other = await context.newPage();
  await other.clock.setFixedTime(clock);
  await other.emulateMedia({ reducedMotion: "reduce" });
  await other.goto("/");
  await navigate(other, "Journal");
  await expect(button(other, "Add journal entry")).toBeEnabled();
  await expect(other.locator(".journal-row")).toHaveCount(1);
  for (const p of [page, other]) {
    await p.locator(".journal-row").click();
    await button(p, "Edit journal entry").click();
  }
  await page.getByRole("dialog").getByLabel("Title (optional)").fill("Winner entry");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Winner entry" })).toBeVisible();
  await other.getByRole("dialog").getByLabel("Title (optional)").fill("Keep me");
  await other.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(other.getByRole("dialog").getByRole("alert")).toContainText("Journal changed");
  await expect(other.getByRole("dialog").getByLabel("Title (optional)")).toHaveValue("Keep me");
  await other.keyboard.press("Escape");
  await expect(button(other, "Keep editing")).toBeFocused();
  await button(other, "Discard").click();
  await expect(other.getByRole("heading", { name: "Winner entry" })).toBeVisible();
});
