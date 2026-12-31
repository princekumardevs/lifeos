import { test, expect, type Page } from "@playwright/test";
import { navigate } from "./navigation";
test.beforeEach(async ({ context, request }) => {
  const response = await request.get("/api/tasks");
  expect(response.status()).toBe(503);
  expect(response.headers()["cache-control"]).toContain("no-store");
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === "http://127.0.0.1:3127"
      ? route.continue() : route.abort(),
  );
});
test("local capture and reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText(/Local preview/).filter({ visible: true })).toBeVisible();
  await page.getByRole("button", { name: /Add task/ }).click();
  await page.getByLabel("Task", { exact: true }).fill("Test planner");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Add task" })).toBeFocused();
  await page.getByLabel("Toggle Test planner").click();
  await expect(page.locator(".completed summary")).toBeVisible();
  await expect(page.getByLabel("Toggle Test planner")).toBeHidden();
  await page.locator(".completed summary").press("Enter");
  await expect(page.getByLabel("Toggle Test planner")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.reload();
  await expect(page.locator(".completed summary")).toBeVisible();
  await expect(page.getByLabel("Toggle Test planner")).toBeHidden();
  await page.locator(".completed summary").click();
  await expect(page.getByLabel("Toggle Test planner")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a failed initial load cannot show a clear day; retry restores the view", async ({ page }) => {
  await page.addInitScript(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (name, version) => {
      if (name === "lifeos-local-v1") {
        indexedDB.open = open;
        throw new Error("Storage temporarily unavailable");
      }
      return open(name, version);
    };
  });
  await page.goto("/");
  await expect(page.getByText(/Unable to refresh/)).toBeVisible();
  await expect(page.getByText(/Your day is clear/)).toHaveCount(0);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText(/Your day is clear/)).toBeVisible();
});

test("failed saves retain every form field and retry successfully", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Add task/ }).click();
  const fields = [
    ["Task", "Keep this draft"], ["Plan date", "2026-01-01"], ["Plan time", "08:30"],
    ["Deadline date", "2026-01-02"], ["Deadline time", "10:00"],
  ];
  for (const [name, value] of fields) await page.getByLabel(name, { exact: true }).fill(value);
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = () => {
      indexedDB.open = open;
      throw new Error("Storage temporarily unavailable");
    };
  });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/Save not confirmed/)).toBeVisible();
  for (const [name, value] of fields) await expect(page.getByLabel(name, { exact: true })).toHaveValue(value);
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByLabel("Toggle Keep this draft")).toBeVisible();
  const row = page.getByRole("article").filter({ hasText: "Keep this draft" });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Missed plan");
  await expect(row).toContainText("Overdue");
});

test("two tabs keep the winning edit and preserve the conflicting draft", async ({ page, context }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Add task/ }).click();
  await page.getByLabel("Task", { exact: true }).fill("Original");
  await page.getByRole("button", { name: "Save" }).click();
  await button(page, "Original").click();
  await page.getByLabel("Task", { exact: true }).fill("My draft");
  const other = await context.newPage();
  await other.goto("/");
  await button(other, "Original").click();
  await other.getByLabel("Task", { exact: true }).fill("Other edit");
  await other.getByRole("button", { name: "Save" }).click();
  await expect(other.getByLabel("Toggle Other edit")).toBeVisible();
  await page.bringToFront();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Another edit was saved/)).toBeVisible();
  await expect(page.getByLabel("Task", { exact: true })).toHaveValue("My draft");
  await expect(page.getByLabel("Toggle Other edit")).toBeVisible();
});

test("previous preview tasks survive upgrade and completed history loads in pages", async ({ page }) => {
  await page.route("**/seed", (route) => route.fulfill({ contentType: "text/html", body: "seed" }));
  await page.goto("/seed");
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const db = indexedDB.open("lifeos-local-v1", 1);
    db.onerror = () => reject(db.error);
    db.onupgradeneeded = () => {
      db.result.createObjectStore("requests");
      const store = db.result.createObjectStore("tasks", { keyPath: "id" });
      for (let i = 0; i < 36; i++) {
        store.put({
          id: crypto.randomUUID(), title: `Record ${i}`, done: i > 0, version: 4,
          planned: null, time: null, cutoff: null, deadline: null,
        });
      }
    };
    db.onsuccess = () => { db.result.close(); resolve(); };
  }));
  await page.goto("/");
  await button(page, "Tasks").click();
  await expect(page.getByLabel("Toggle Record 0", { exact: true })).toBeVisible();
  const history = page.getByRole("region", { name: "Completed" }).getByRole("article");
  await expect(history).toHaveCount(30);
  await page.getByRole("button", { name: "Load older completed tasks" }).click();
  await expect(history).toHaveCount(35);
  await expect(page.getByRole("button", { name: "Load older completed tasks" })).toHaveCount(0);
  const last = await history.last().locator(".task-title").innerText();
  await page.reload();
  await button(page, "Tasks").click();
  await expect(history).toHaveCount(30);
  await page.getByRole("searchbox").fill(last);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByRole("region", { name: "Completed" }).getByText(last, { exact: true })).toHaveCount(1);
});

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function capture(page: Page, title: string, details: Record<string, string> = {}) {
  await button(page, "Add task").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Task", { exact: true }).fill(title);
  for (const [key, value] of Object.entries(details)) {
    const input = dialog.getByLabel(key, { exact: true });
    if (key === "Priority") await input.selectOption(value);
    else await input.fill(value);
  }
  await button(page, "Save").click();
  await expect(dialog).toHaveCount(0);
}

test("enhanced capture, focus, quick actions, history, weekly navigation and review across IST midnight", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T08:00:00Z"));
  await page.goto("/");
  await button(page, "Tasks").click();
  await button(page, "Inbox").click();
  await capture(page, "Book train", { Priority: "urgent", Category: "Travel", Description: "Window seat",
    "Deadline date": "2027-01-01", "Deadline time": "10:00" });
  const menu = button(page, "Actions for Book train");
  await menu.press("Enter");
  await button(page, "Add to today's focus").click();
  await button(page, "Today").click();
  await expect(page.getByText("Focus · 1 of 3 selected")).toBeVisible();
  await expect(page.locator("article")).toContainText("Inbox");
  await page.reload();
  await page.locator(".entry").click();
  await expect(page.getByLabel("Description")).toHaveValue("Window seat");
  await expect(page.getByLabel("Plan date")).toHaveValue("");
  await page.getByLabel("Plan date").fill("2026-12-31");
  await page.getByLabel("Plan time").fill("08:45");
  await page.getByLabel("Priority").selectOption("high");
  await button(page, "Save").click();
  await menu.click();
  await button(page, "Tomorrow").click();
  await expect(page.locator("article")).toContainText("08:45");
  await button(page, "Tasks").click();
  await button(page, "Upcoming").click();
  await expect(page.locator("article")).toHaveCount(1);
  await expect(page.locator("article")).toContainText("Due 1 Jan 2027, 10:00");
  await menu.click();
  await page.getByRole("button", { name: /Next Monday/ }).click();
  await button(page, "Next week").click();
  await expect(page.getByText(/4 Jan – 10 Jan 2027/)).toBeVisible();
  await expect(page.locator("article")).toContainText("08:45");
  await menu.click();
  await page.getByLabel("Another date").fill("2027-01-06");
  await button(page, "Move").click();
  await expect(page.locator("#agenda-2027-01-06 article")).toContainText("08:45");
  await expect(page.locator("#agenda-2027-01-06 h2")).toContainText("6 Jan 2027");
  await menu.click();
  await button(page, "Remove plan · return to Inbox").click();
  await button(page, "Previous week").click();
  await expect(page.locator("article")).toContainText("Inbox");
  await button(page, "Add task for 2 Jan 2027").click();
  await expect(page.getByLabel("Plan date")).toHaveValue("2027-01-02");
  await button(page, "Cancel").click();
  await button(page, "Today").click();
  await button(page, "Toggle Book train").click();
  await expect(page.getByText(/1 of 1 done/)).toBeVisible();
  await page.locator(".completed summary").click();
  await expect(page.locator("article")).toContainText("Focus");
  await button(page, "Toggle Book train").click();
  await expect(page.getByText(/0 of 1 done/)).toBeVisible();
  await page.locator(".entry").click();
  await expect(page.getByLabel("Plan time")).toHaveValue("");
  await expect(page.getByLabel("Deadline date")).toHaveValue("2027-01-01");
  await button(page, "Task history").click();
  await expect(page.locator(".activity li")).toHaveCount(7);
  await expect(page.locator(".activity li").first()).toContainText("Reopened");
  await page.keyboard.press("Escape");
  await button(page, "Cancel").click();
  await page.clock.setFixedTime(new Date("2026-12-31T18:30:01Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByText("Focus · 0 of 3 selected")).toBeVisible();
  await button(page, "Daily review").click();
  await page.getByLabel("Review date").fill("2026-12-31");
  await expect(page.locator(".evidence")).toContainText("Reopened");
  await expect(page.locator(".evidence")).toContainText("Focus");
});

test("focus removal and combined text and metadata filters with reset", async ({ page }) => {
  await page.goto("/");
  await navigate(page, "Inbox");
  await capture(page, "Outline", { Priority: "high", Category: "Custom", Description: "Research notes" });
  await capture(page, "Other");
  await button(page, "Actions for Outline").click();
  await button(page, "Add to today's focus").click();
  await button(page, "Actions for Outline").click();
  await button(page, "Remove from focus").click();
  await page.getByRole("searchbox").fill("NOTES");
  await button(page, "Filters").click();
  await page.getByLabel("Priority").selectOption("high");
  await page.getByLabel("Category").fill("custom");
  await button(page, "Apply filters").click();
  await expect(page.locator("article")).toHaveCount(1);
  await expect(page.locator("article")).toContainText("Outline");
  await page.getByRole("combobox", { name: "Status" }).selectOption("completed");
  await button(page, "Apply filters").click();
  await expect(page.getByText(/No matching tasks/)).toBeVisible();
  await button(page, "Reset").click();
  await expect(page.locator("article")).toHaveCount(2);
  await button(page, "Today").click();
  await expect(page.getByText(/Your day is clear/)).toBeVisible();
});

test("two tabs cannot take the last focus slot together", async ({ page, context }) => {
  await page.goto("/");
  for (const title of ["One", "Two", "Three", "Four"]) await capture(page, title);
  for (const title of ["One", "Two"]) {
    await button(page, `Actions for ${title}`).click();
    await button(page, "Add to today's focus").click();
  }
  await expect(page.getByText("Focus · 2 of 3 selected")).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await expect(other.getByText("Focus · 2 of 3 selected")).toBeVisible();
  await button(page, "Actions for Three").click();
  await button(other, "Actions for Four").click();
  await Promise.all([page, other].map(tab => button(tab, "Add to today's focus").click()));
  for (const tab of [page, other]) {
    await expect(tab.getByText("Focus · 3 of 3 selected")).toBeVisible();
    await expect(tab.getByRole("region", { name: "Today's focus" }).getByRole("article")).toHaveCount(3);
  }
  const conflicts = await Promise.all([page, other].map(tab => tab.getByText(/Focus has changed/).count()));
  expect(conflicts[0] + conflicts[1]).toBe(1);
});

test("resuming across IST midnight updates missed plans and date-only deadlines", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T18:29:59Z"));
  await page.goto("/");
  await page.getByRole("button", { name: /Add task/ }).click();
  await page.getByLabel("Task", { exact: true }).fill("Year end");
  await page.getByLabel("Deadline date").fill("2026-12-31");
  await page.getByRole("button", { name: "Save" }).click();
  const entry = page.getByRole("button", { name: /^Year end/ });
  await expect(entry).toBeVisible();
  await expect(entry).not.toContainText("Overdue");
  await page.clock.setFixedTime(new Date("2026-12-31T18:30:00Z"));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(entry).toContainText("Missed plan");
  await expect(entry).toContainText("Overdue");
});

test("theme persists and collapsed navigation stays usable across screen sizes", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: /switch to light mode/i }).click();
  await page.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  const inbox = page.getByRole("button", { name: "Inbox", exact: true });
  await inbox.press("Enter");
  await expect(inbox).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/No unplanned tasks/)).toBeVisible();
  await page.setViewportSize({ width: 768, height: 844 });
  await html.evaluate(el => { el.style.fontSize = "200%"; });
  const upcoming = button(page, "Upcoming").getByText("Upcoming");
  await expect(upcoming).toBeVisible();
  expect(await upcoming.evaluate(el => el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true);
  expect(await html.evaluate(el => el.scrollWidth)).toBe(768);
  await html.evaluate(el => { el.style.fontSize = ""; });
  await page.setViewportSize({ width: 320, height: 640 });
  await expect(inbox.getByText("Inbox")).toBeVisible();
  await button(page, "More").press("Enter");
  await page.getByRole("button", { name: /switch to dark mode/i }).click();
  await page.keyboard.press("Escape");
  await expect(button(page, "More")).toBeFocused();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Add task" }).click();
  await expect(page.getByLabel("Plan date")).toHaveValue("");
  const title = "x".repeat(120);
  await page.getByLabel("Task", { exact: true }).fill(title);
  await page.getByRole("button", { name: "Save" }).click();
  const toggle = page.getByRole("button", { name: `Toggle ${title}` });
  await expect(toggle).toBeVisible();
  await expect(page.getByRole("button", { name: title, exact: true })).toBeVisible();
  expect(await html.evaluate((el) => el.scrollWidth)).toBe(320);
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
});

test("keyboard capture validates in the sheet, protects edits and restores focus", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const add = page.getByRole("button", { name: "Add task" });
  await add.press("Enter");
  const editor = page.getByRole("dialog", { name: "Add task" });
  const title = editor.getByLabel("Task", { exact: true });
  await expect(title).toBeFocused();
  await title.fill("Draft");
  await editor.getByLabel("Deadline time").fill("12:00");
  await page.setViewportSize({ width: 360, height: 340 });
  const head = editor.locator(".editor-head");
  expect(await head.evaluate(el => el.clientHeight >= el.scrollHeight)).toBe(true);
  const save = editor.getByRole("button", { name: "Save" });
  await expect(save).toBeInViewport({ ratio: 1 });
  await save.click();
  await expect(editor.getByRole("alert")).toContainText("deadline date");
  await expect(editor.getByLabel("Deadline date", { exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(editor.getByRole("button", { name: "Keep editing" })).toBeFocused();
  await editor.getByRole("button", { name: "Keep editing" }).click();
  await expect(title).toHaveValue("Draft");
  await editor.getByRole("button", { name: "Cancel" }).click();
  await editor.getByRole("button", { name: "Discard", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(add).toBeFocused();
});

test("a failed refresh keeps the previous task and announces stale data until retry", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Add task" }).click();
  await page.getByLabel("Task", { exact: true }).fill("Still here");
  await page.getByRole("button", { name: "Save" }).click();
  const task = page.getByLabel("Toggle Still here");
  await expect(task).toBeVisible();
  await page.evaluate(() => {
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = () => {
      indexedDB.open = open;
      throw new Error("Storage temporarily unavailable");
    };
  });
  await navigate(page, "Refresh");
  await expect(page.getByRole("status")).toContainText("May be out of date");
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toContainText("Unable to refresh");
  await expect(task).toBeVisible();
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(alert).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Last sync");
});

test("planning screens reflow across phone, tablet and desktop widths", async ({ page }) => {
  test.setTimeout(90000);
  const directory = process.env.LIFEOS_SCREENSHOTS;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2026-12-30T05:00:00Z"));
  await page.goto("/");
  async function inspect(name: string) {
    for (const width of [360, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: width >= 768 ? 950 : 844 });
      await expect(page.getByText("Refreshing…", { exact: true })).toHaveCount(0);
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll("html, dialog, .editor-body, .entry, nav, .toolbar, .filters")]
          .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.nodeName));
      expect(overflow, `${name} at ${width}px`).toEqual([]);
      if (name === "all" || name === "inbox")
        expect((await button(page, "Filters").boundingBox())?.height).toBeLessThanOrEqual(48);
      if (width < 768) {
        await expect(page.locator(".dock button")).toHaveCount(5);
        const completed = page.locator("details.completed summary");
        if (name === "today") await completed.click();
        const controls = page.locator(".dock button,.task-tabs button,section article button,details[open] article button");
        for (const target of await controls.all()) {
          const box = await target.boundingBox();
          expect(box?.width).toBeGreaterThanOrEqual(48);
          expect(box?.height).toBeGreaterThanOrEqual(48);
        }
        if (name === "today") {
          await completed.click();
          await page.evaluate(() => window.scrollTo(0, 0));
        }
      }
      if (directory) await page.screenshot({ path: `${directory}/${width}-${name}.png`, animations: "disabled" });
    }
  }
  await expect(page.getByText(/Your day is clear/)).toBeVisible();
  await inspect("empty");
  await capture(page, "Send revised estimate", { "Plan date": "2026-12-29", "Deadline date": "2026-12-30",
    "Deadline time": "10:00", Priority: "urgent", Category: "Projects" });
  await capture(page, "Review interview notes", { "Plan time": "11:30", Priority: "high", Category: "Career",
    Description: "Revisit the two open questions before the call." });
  await button(page, "Actions for Review interview notes").click();
  await button(page, "Add to today's focus").click();
  await capture(page, "Walk by the lake", { "Plan time": "17:30", Category: "Health" });
  await capture(page, "Sort receipts", { "Plan date": "2026-12-28" });
  await capture(page, "Confirm room booking");
  await button(page, "Toggle Confirm room booking").click();
  await button(page, "Inbox").click();
  await capture(page, "Send project brief", { "Deadline date": "2026-12-31", Priority: "high", Category: "Projects" });
  await capture(page, "Pick up library books", { Category: "Personal" });
  await capture(page, "Compare return tickets");
  await expect(page.locator("article .plan")).toHaveCount(0);
  await inspect("inbox");
  await button(page, "Today").click();
  const focused = page.locator(".entry").filter({ hasText: "Review interview notes" });
  await expect(focused).toContainText("high priority");
  await expect(focused).not.toContainText("Focus");
  await expect(page.locator(".entry").filter({ hasText: "Walk by the lake" }).locator(".plan")).toHaveText("17:30");
  const missed = page.locator(".entry").filter({ hasText: "Send revised estimate" });
  await expect(missed).toContainText("Missed plan · 29 Dec");
  await expect(missed).toContainText("Overdue · today, 10:00");
  await inspect("today");
  await button(page, "Daily review").click();
  await inspect("review");
  await button(page, "Back to Today").click();
  await page.locator(".entry").filter({ hasText: "Review interview notes" }).click();
  await inspect("editor");
  await button(page, "Cancel").click();
  await button(page, "Actions for Sort receipts").click();
  await button(page, "Tomorrow").click();
  await button(page, "Upcoming").click();
  await inspect("upcoming");
  await page.locator(".entry").filter({ hasText: "Sort receipts" }).click();
  await button(page, "Task history").click();
  await expect(page.locator(".activity")).toContainText("Rescheduled");
  await inspect("history");
  await button(page, "Back to edit").click();
  await button(page, "Cancel").click();
  await button(page, "All tasks").click();
  await page.getByRole("button", { name: /switch to light mode/i }).click();
  await button(page, "Filters").click();
  await page.getByLabel("Priority").selectOption("high");
  await button(page, "Apply filters").click();
  await expect(page.locator("article")).toHaveCount(2);
  await inspect("all");
  await page.evaluate(() => {
    indexedDB.open = () => { throw new Error("Synthetic storage failure"); };
  });
  await button(page, "Refresh").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Unable to refresh");
  await inspect("error");
});
